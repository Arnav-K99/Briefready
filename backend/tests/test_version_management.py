from datetime import timedelta

from fastapi.testclient import TestClient
import httpx

from app.main import create_app
from brief_model import BriefModel
from specification_model import PROJECT_REQUEST
from test_analysis_api import post_project, wait_for_run
from test_emulator import authorization, register, store_url


def test_version_history_keeps_provenance_paginates_and_retries_restore_safely(monkeypatch):
    monkeypatch.setattr("app.repositories.analysis_runs.MIN_INTERVAL", timedelta(0))
    with TestClient(create_app(BriefModel())) as client:
        owner, outsider = authorization(register()), authorization(register())
        project_id = post_project(client, owner, PROJECT_REQUEST)
        path = f"/api/v1/brief/{project_id}"
        started = client.post("/api/v1/analyze", headers=owner, json={
            "project_id": project_id, "allow_external_processing": True,
        })
        assert wait_for_run(client, owner, started.json()["id"])["status"] == "analysis_completed"
        generated = client.post("/api/v1/brief/generate", headers=owner, json={"project_id": project_id})
        original = generated.json()
        assert original["version"] == 1
        approved = client.post(path + "/approve", headers=owner, json={"expected_version": 1}).json()
        stamp = approved["approved_at"]
        assert stamp == approved["last_approved_at"]
        assert client.post(path + "/return", headers=owner, json={"expected_version": 1}).json()["last_approved_at"] == stamp

        for version in range(1, 14):
            content = {"type": "doc", "content": [{"type": "paragraph", "content": [
                {"type": "text", "text": f"Version {version + 1} authored content."},
            ]}]}
            edited = client.patch(path, headers=owner, json={"expected_version": version, "content": content})
            assert edited.status_code == 200, edited.text
        start = client.get(path + "/versions", headers=owner).json()
        tail = client.get(path + "/versions", headers=owner, params={"before": start["next_before"]}).json()
        assert [item["version"] for item in start["items"] + tail["items"]] == list(range(14, 0, -1))
        assert tail["next_before"] is None
        assert tail["items"][-1]["last_approved_at"] == stamp
        assert "content" not in start["items"][0]

        restore_payload = {"expected_version": 14, "version": 1}
        assert client.post(path + "/versions/restore", headers=outsider, json=restore_payload).status_code == 404
        assert client.get(path + "/versions/1", headers=outsider).status_code == 404
        assert httpx.get(f"{store_url()}/project_briefs/{project_id}/version_approvals/00000001",
                         headers=owner).status_code == 403
        new = client.post(path + "/versions/restore", headers=owner, json=restore_payload).json()
        assert new["version"] == 15 and new["status"] == "draft" and new["restored_from"] == 1
        assert "last_approved_at" not in new
        assert new["content"] == original["content"]
        assert client.post(path + "/versions/restore", headers=owner, json=restore_payload).json() == new
        assert client.post(path + "/versions/restore", headers=owner,
                           json={**restore_payload, "version": 2}).status_code == 409
        assert client.get(path + "/versions/14", headers=owner).json()["content"] == content
        assert client.get(path + "/versions/1", headers=owner).json()["last_approved_at"] == stamp
