from datetime import timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
import httpx

from app.main import create_app
from brief_model import BriefModel, UPDATE
from clarification_model import ORIGINAL
from specification_model import PROJECT_REQUEST
from test_analysis_api import post_project, wait_for_run
from test_emulator import authorization, register, store_url


def test_version_history_approval_and_client_update(monkeypatch):
    monkeypatch.setattr("app.repositories.analysis_runs.MIN_INTERVAL", timedelta(0))
    with TestClient(create_app(BriefModel())) as client:
        owner, other = authorization(register()), authorization(register())
        project_id = post_project(client, owner, PROJECT_REQUEST)
        path = f"/api/v1/brief/{project_id}"

        def generate(headers=owner):
            return client.post("/api/v1/brief/generate", headers=headers, json={"project_id": project_id})

        def action(route, expected_version, **data):
            return client.post(path + route, headers=owner, json={"expected_version": expected_version, **data})

        assert client.get(path, headers=owner).json() is None
        assert generate(other).status_code == 404
        assert generate().status_code == 409
        start = client.post("/api/v1/analyze", headers=owner, json={
            "project_id": project_id, "allow_external_processing": True,
        })
        run = wait_for_run(client, owner, start.json()["id"])
        response = generate()
        assert response.status_code == 200, response.text
        original = response.json()
        assert original["run_id"] == run["id"]
        assert original["version"] == 1
        headings = [node["content"][0]["text"] for node in original["content"]["content"] if node["type"] == "heading"]
        assert "Deliverables Checklist" in headings
        assert "Required Pages and Features" not in headings
        assert "Functional Expectations" not in headings
        assert "Review the listing using only the keyboard" not in response.text
        assert generate().json() == original
        assert client.get(path + "/versions", headers=other).status_code == 404
        assert httpx.get(f"{store_url()}/project_briefs/{project_id}", headers=owner).status_code == 403

        approved = action("/approve", 1).json()
        assert approved["status"] == "approved"
        assert action("/approve", 1).json()["approved_at"] == approved["approved_at"]

        content = original["content"]
        content["content"][1]["content"][0]["text"] = "Manual briefing note."
        edited = client.patch(path, headers=owner, json={"expected_version": 1, "content": content})
        assert edited.status_code == 200, edited.text
        assert edited.json()["version"] == 2 and edited.json()["status"] == "draft"
        assert action("/approve", 1).status_code == 409
        assert "Manual briefing note." not in client.get(f"/api/v1/specification/{project_id}", headers=owner).text
        previous = client.get(path + "/versions/1", headers=owner)
        assert "Manual briefing note." not in previous.text
        assert "Manual briefing note." in client.get(path + "/versions/2", headers=owner).text

        restored = action("/versions/restore", 2, version=1)
        assert restored.status_code == 200, restored.text
        assert restored.json()["version"] == 3 and restored.json()["restored_from"] == 1
        assert "Manual briefing note." not in restored.text
        assert [item["version"] for item in client.get(path + "/versions", headers=owner).json()["items"]] == [3, 2, 1]
        assert action("/return", 3).json()["status"] == "returned"
        assert action("/approve", 3).status_code == 409

        payload = {"expected_version": 3, "run_id": run["id"], "update": UPDATE, "allow_external_processing": True}
        headers = {**owner, "Idempotency-Key": uuid4().hex}
        job = client.post(path + "/refine", headers=headers, json=payload)
        assert job.status_code == 202, job.text
        assert action("/approve", 3).status_code == 409
        finished = wait_for_run(client, owner, job.json()["id"])
        assert finished["status"] == "analysis_completed"
        retry = client.post(path + "/refine", headers=headers, json=payload)
        assert retry.status_code == 202 and retry.json()["id"] == job.json()["id"]
        latest = client.get(path, headers=owner)
        assert latest.json()["version"] == 4 and latest.json()["status"] == "draft"
        assert latest.json()["run_id"] == finished["id"]
        assert UPDATE not in latest.text
        assert any(item["description"] == UPDATE for item in finished["result"]["requirements"])
        assert UPDATE not in client.get(path + "/versions/3", headers=owner).text
        assert action("/approve", 4).json()["status"] == "approved"


def test_blocked_project_cannot_generate_brief(monkeypatch):
    monkeypatch.setattr("app.repositories.analysis_runs.MIN_INTERVAL", timedelta(0))
    with TestClient(create_app(BriefModel())) as client:
        owner = authorization(register())
        project = post_project(client, owner, ORIGINAL)
        queued = client.post("/api/v1/analyze", headers=owner, json={
            "project_id": project, "allow_external_processing": True,
        }).json()
        assert wait_for_run(client, owner, queued["id"])["status"] == "contradiction_detected"
        assert client.post("/api/v1/brief/generate", headers=owner, json={"project_id": project}).status_code == 409
