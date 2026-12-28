from datetime import timedelta
import json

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
        assert first["brief_version"] == 1 and first["format_version"] == 5 and len(first["sections"]) == 12
        assert first == generate().json() == client.get(url, headers=owner).json()
        saved = (client.app.state.db.collection("srs_documents").document(project_id)
                 .collection("versions").document("00000001"))
        legacy = {key: value for key, value in first.items() if key not in ("format_version", "sections")}
        legacy["sections"] = [{"id": "introduction", "title": "Introduction", "entries": []}]
        saved.set({"format_version": 2, "document_json": json.dumps(legacy)})
        assert client.get(url, headers=owner).json()["format_version"] == 2
        for format_version in (3, 4):
            legacy["format_version"] = format_version
            saved.set({"format_version": format_version, "document_json": json.dumps(legacy)})
            assert client.get(url, headers=owner).json()["format_version"] == format_version
        first = generate().json()
        assert first["format_version"] == 5
        assert first == client.get(url, headers=owner).json()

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
        assert second["sections"][1:] == first["sections"][1:]
        assert "version 2" in second["sections"][0]["entries"][-1]["text"]
        assert "100 milliseconds" not in str(second)

        graph_url = f"/api/v1/dependency-graph/{project_id}"
        graph = client.post("/api/v1/dependency-graph/generate", headers=owner, json=payload)
        assert graph.status_code == 200
        spec = client.get(f"/api/v1/specification/{project_id}", headers=owner).json()
        rerun = client.post("/api/v1/client-responses/reanalyze", headers=owner, json={
            **payload, "run_id": spec["run_id"], "revision": spec["revision"],
            "allow_external_processing": True,
        })
        assert rerun.status_code == 202
        assert wait_for_run(client, owner, rerun.json()["id"])["status"] == "analysis_completed"
        reopened = client.get(brief_url, headers=owner).json()
        assert reopened["status"] == "outdated"
        assert reopened["approved_at"] and reopened["run_id"] == second["run_id"]
        assert client.get(url, headers=owner).json() == generate().json() == second
        assert client.get(graph_url, headers=owner).json() == graph.json()
