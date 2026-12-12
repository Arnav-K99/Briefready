from datetime import timedelta
from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import create_app
from clarification_model import ClarificationModel, DECISION, ORIGINAL
from test_analysis_api import post_project, wait_for_run
from test_emulator import authorization, register, store_url
import httpx


def test_owner_clarification_history_stale_run_replay_and_resolution(monkeypatch):
    monkeypatch.setattr("app.repositories.analysis_runs.MIN_INTERVAL", timedelta(0))
    model = ClarificationModel()
    with TestClient(create_app(model)) as client:
        owner, other = authorization(register()), authorization(register())
        project_id = post_project(client, owner, ORIGINAL)
        other_project = post_project(client, other, ORIGINAL)
        assert client.get(f"/api/v1/analysis-runs/latest/{project_id}", headers=owner).json() is None
        initial = client.post("/api/v1/analyze", headers=owner, json={
            "project_id": project_id, "allow_external_processing": True,
        }).json()
        blocked = wait_for_run(client, owner, initial["id"])
        conflict = blocked["result"]["contradictions"][0]
        assert blocked["status"] == "contradiction_detected"
        assert blocked["result"]["requirements"] == []
        assert conflict["affected_requirements"][0]["title"]
        assert httpx.get(f"{store_url()}/analysis_runs/{blocked['id']}", headers=owner).status_code == 403

        endpoint = "/api/v1/contradictions/resolve"
        payload = {
            "project_id": project_id, "run_id": blocked["id"], "conflict_id": conflict["id"],
            "answer": "We’re not sure yet.", "allow_external_processing": True,
        }
        assert client.post(endpoint, json=payload).status_code == 401
        assert client.post(endpoint, json=payload, headers=other).status_code == 404
        assert client.post(endpoint, json={**payload, "project_id": other_project}, headers=other).status_code == 404
        assert client.post(endpoint, json={**payload, "answer": "  "}, headers=owner).status_code == 422
        assert client.post(endpoint, json={**payload, "conflict_id": "CON-" + "0" * 16},
                           headers=owner).status_code == 409
        headers = {**owner, "Idempotency-Key": uuid4().hex}
        submitted = client.post(endpoint, json=payload, headers=headers)
        assert submitted.status_code == 202, submitted.text
        active = wait_for_run(client, owner, submitted.json()["id"])
        assert active["parent_run_id"] == blocked["id"]
        assert active["clarification_count"] == 1
        assert active["status"] == "contradiction_detected"
        assert active["result"]["contradictions"][0]["id"] == conflict["id"]
        assert client.post(endpoint, json=payload, headers=headers).json()["id"] == active["id"]
        assert client.post(endpoint, json={**payload, "answer": DECISION}, headers=headers).status_code == 409
        assert client.post(endpoint, json=payload, headers=owner).status_code == 409

        recheck = client.post(f"/api/v1/analysis-runs/{active['id']}/retry", headers=owner,
                              json={"allow_external_processing": True})
        assert recheck.status_code == 202, recheck.text
        rechecked = wait_for_run(client, owner, recheck.json()["id"])
        assert rechecked["clarification_count"] == 1
        assert rechecked["status"] == "contradiction_detected"
        decisive = client.post(endpoint, json={**payload, "run_id": rechecked["id"], "answer": DECISION}, headers=owner)
        assert decisive.status_code == 202, decisive.text
        finished = wait_for_run(client, owner, decisive.json()["id"])
        assert finished["status"] == "analysis_completed"
        assert finished["clarification_count"] == 2
        assert finished["result"]["resolutions"][0]["evidence"]["source_id"] == "clarification-2"
        assert model.calls[-4:] == ["extractor", "skeptic", "gap_finder", "recommendation"]
        assert client.get(f"/api/v1/analysis-runs/latest/{project_id}", headers=owner).json() == finished
        assert client.get(f"/api/v1/analysis-runs/latest/{project_id}", headers=other).status_code == 404
        assert client.get(f"/api/v1/projects/{project_id}", headers=owner).json()["request"] == ORIGINAL


def test_batch_recheck_saves_two_answers_in_one_run(monkeypatch):
    monkeypatch.setattr("app.repositories.analysis_runs.MIN_INTERVAL", timedelta(0))
    request = ORIGINAL + "\nLaunch deadline is 2027-05-01.\nLaunch deadline is 2027-06-01."
    with TestClient(create_app(ClarificationModel())) as client:
        owner = authorization(register())
        project_id = post_project(client, owner, request)
        common = {"project_id": project_id, "allow_external_processing": True}
        initial = client.post("/api/v1/analyze", headers=owner, json=common).json()
        blocked = wait_for_run(client, owner, initial["id"])
        conflicts = blocked["result"]["contradictions"]
        assert len(conflicts) == 2
        answers = {item["id"]: f"We’re not sure yet about {item['category']}." for item in conflicts}
        batch = [{"conflict_id": key, "answer": answer} for key, answer in answers.items()]
        payload = {**common, "run_id": initial["id"], "clarifications": batch}
        endpoint = "/api/v1/contradictions/recheck"
        invalid = client.post(endpoint, headers=owner, json={
            **payload, "clarifications": [batch[0], {**batch[1], "conflict_id": "CON-" + "0" * 16}],
        })
        assert invalid.status_code == 409
        headers = {**owner, "Idempotency-Key": uuid4().hex}
        submitted = client.post(endpoint, headers=headers, json=payload)
        assert submitted.status_code == 202, submitted.text
        run_id = submitted.json()["id"]
        assert client.post(endpoint, headers=headers, json=payload).json()["id"] == run_id
        result = wait_for_run(client, owner, run_id)
        assert result["parent_run_id"] == initial["id"]
        assert result["clarification_count"] == 2
        assert result["saved_clarifications"] == answers
        assert client.get(f"/api/v1/analysis-runs/latest/{project_id}", headers=owner).json() == result
