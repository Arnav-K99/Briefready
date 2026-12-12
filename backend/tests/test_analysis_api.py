import time
from uuid import uuid4

from fastapi.testclient import TestClient

from app.ai.provider import ModelUnavailable
from app.main import create_app
from test_ai import REQUEST, ScriptedModel
from test_emulator import authorization, register


def post_project(client, headers, request=REQUEST):
    saved = client.post("/api/v1/projects", headers=headers, json={"title": "Market", "request": request})
    assert saved.status_code == 201
    return saved.json()["id"]


def wait_for_run(client, headers, run_id):
    until = time.monotonic() + 10
    while time.monotonic() < until:
        status = client.get(f"/api/v1/analysis-runs/{run_id}", headers=headers)
        assert status.status_code == 200
        if status.json()["status"] not in {"queued", "analysis_running"}:
            return status.json()
        time.sleep(0.05)
    raise AssertionError("Analysis did not finish")


def test_analysis_is_protected_persisted_and_idempotent():
    model = ScriptedModel()
    with TestClient(create_app(model)) as client:
        owner, other = authorization(register()), authorization(register())
        project_id = post_project(client, owner)
        payload = {"project_id": project_id, "allow_external_processing": True}
        assert client.post("/api/v1/analyze", json=payload).status_code == 401
        assert client.post("/api/v1/analyze", json=payload, headers=other).status_code == 404
        for consent in (None, False, 1):
            assert client.post("/api/v1/analyze", json={**payload, "allow_external_processing": consent},
                               headers=owner).status_code == 422

        headers = {**owner, "Idempotency-Key": uuid4().hex}
        response = client.post("/api/v1/analyze", json=payload, headers=headers)
        assert response.status_code == 202, response.text
        run_id = response.json()["id"]
        replay = client.post("/api/v1/analyze", json=payload, headers=headers)
        assert replay.json()["id"] == run_id
        assert client.post("/api/v1/analyze", json=payload, headers=owner).status_code == 429
        assert client.get(f"/api/v1/analysis-runs/{run_id}", headers=other).status_code == 404
        result = wait_for_run(client, owner, run_id)
        assert result["status"] == "analysis_completed"
        assert result["stage"] == "recommendation"
        assert len(model.calls) == 4

    # The run is stored independently of the original process or model instance.
    with TestClient(create_app(ScriptedModel())) as restarted:
        assert restarted.get(f"/api/v1/analysis-runs/{run_id}", headers=owner).json() == result


def test_invalid_model_output_has_a_safe_terminal_error():
    with TestClient(create_app(ScriptedModel(fault="quote"))) as client:
        owner = authorization(register())
        project_id = post_project(client, owner)
        run = client.post("/api/v1/analyze", headers=owner, json={
            "project_id": project_id, "allow_external_processing": True,
        }).json()
        result = wait_for_run(client, owner, run["id"])
        assert result["status"] == "invalid_agent_output"
        assert result["stage"] == "extractor"
        assert result["result"] is None
        assert "invented quote" not in result["message"]


def test_rate_limited_analysis_preserves_project_and_explains_recovery():
    class RateLimitedModel:
        async def complete(self, system, payload):
            raise ModelUnavailable("private provider detail", reason="rate_limited")

    with TestClient(create_app(RateLimitedModel())) as client:
        owner = authorization(register())
        project_id = post_project(client, owner)
        run = client.post("/api/v1/analyze", headers=owner, json={
            "project_id": project_id, "allow_external_processing": True,
        }).json()
        result = wait_for_run(client, owner, run["id"])
        assert result["status"] == "model_unavailable"
        assert result["stage"] == "extractor"
        assert "rate-limiting" in result["message"]
        assert "private provider detail" not in result["message"]
        assert client.get(f"/api/v1/projects/{project_id}", headers=owner).status_code == 200


def test_without_nvidia_credentials_projects_remain_available(monkeypatch):
    monkeypatch.delenv("NVIDIA_API_KEY", raising=False)
    with TestClient(create_app()) as client:
        owner = authorization(register())
        project_id = post_project(client, owner)
        response = client.post("/api/v1/analyze", headers=owner, json={
            "project_id": project_id, "allow_external_processing": True,
        })
        assert response.status_code == 503
        assert response.json()["detail"]["code"] == "model_unavailable"
        assert client.get(f"/api/v1/projects/{project_id}", headers=owner).status_code == 200


def test_expired_worker_lease_is_recovered_and_cannot_overwrite_result(monkeypatch):
    from datetime import datetime, timedelta, timezone

    monkeypatch.delenv("NVIDIA_API_KEY", raising=False)
    with TestClient(create_app()) as client:
        owner = register()
        uid = owner["localId"]
        project_id = post_project(client, authorization(owner))
        store = client.app.state.analysis_runs
        run_id, data = store.create(uid, project_id, uuid4().hex)
        assert data["status"] == "queued"
        claimed_id, first = store.claim_next()
        assert claimed_id == run_id
        assert first["attempt"] == 1
        assert store.claim_next() is None

        ref = store.runs.document(run_id)
        expired = datetime.now(timezone.utc) - timedelta(seconds=1)
        ref.update({"due_at": expired})
        claimed_id, second = store.claim_next()
        assert claimed_id == run_id
        assert second["attempt"] == 2
        assert not store.update(run_id, first["attempt"], {"status": "analysis_completed"}, done=True)
        ref.update({"due_at": expired})
        assert store.claim_next() is None
        assert store.get(uid, run_id)["status"] == "analysis_failed"
