from datetime import timedelta

from fastapi.testclient import TestClient
import httpx

from app.main import create_app
from dependency_model import DEPENDENCY_REQUEST, DependencyModel
from test_analysis_api import post_project, wait_for_run
from test_emulator import authorization, register, store_url


def test_srs_is_versioned_private_and_bound_to_the_current_approval(monkeypatch):
    monkeypatch.setattr("app.repositories.analysis_runs.MIN_INTERVAL", timedelta(0))
    with TestClient(create_app(DependencyModel())) as client:
        owner, other = authorization(register()), authorization(register())
        project_id = post_project(client, owner, DEPENDENCY_REQUEST)
        url = f"/api/v1/srs/{project_id}"
        brief_url = f"/api/v1/brief/{project_id}"
        payload = {"project_id": project_id}

        def generate(headers=owner):
            return client.post("/api/v1/srs/generate", headers=headers, json=payload)

        assert client.get(url, headers=owner).status_code == 409
        assert generate(other).status_code == 404
        started = client.post("/api/v1/analyze", headers=owner, json={**payload, "allow_external_processing": True})
        assert wait_for_run(client, owner, started.json()["id"])["status"] == "analysis_completed"
        brief = client.post("/api/v1/brief/generate", headers=owner, json=payload).json()
        assert generate().status_code == 409
        assert client.post(brief_url + "/approve", headers=owner, json={"expected_version": 1}).status_code == 200
        assert client.get(url, headers=owner).json() is None
        first = generate().json()
        assert first["brief_version"] == 1 and len(first["sections"]) == 9
        assert first == generate().json() == client.get(url, headers=owner).json()
        assert client.get(url, headers=other).status_code == 404
        assert httpx.get(f"{store_url()}/srs_documents/{project_id}/versions/00000001", headers=owner).status_code == 403

        brief["content"]["content"][1]["content"][0]["text"] = "Add unsupported launch target of 100 milliseconds."
        edited = client.patch(brief_url, headers=owner, json={"content": brief["content"], "expected_version": 1})
        assert edited.status_code == 200
        assert client.get(url, headers=owner).status_code == 409
        assert client.post(brief_url + "/approve", headers=owner, json={"expected_version": 2}).status_code == 200
        assert client.get(url, headers=owner).json() is None
        second = generate().json()
        assert second["brief_version"] == 2
        assert second["sections"] == first["sections"]
        assert "100 milliseconds" not in str(second)
