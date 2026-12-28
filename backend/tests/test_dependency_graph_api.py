import json
from datetime import timedelta

from fastapi.testclient import TestClient
import httpx

from app.main import create_app
from dependency_model import DEPENDENCY_REQUEST, DependencyModel
from test_analysis_api import post_project, wait_for_run
from test_emulator import authorization, register, store_url


def test_graph_is_private_idempotent_and_bound_to_current_approval(monkeypatch):
    monkeypatch.setattr("app.repositories.analysis_runs.MIN_INTERVAL", timedelta(0))
    with TestClient(create_app(DependencyModel())) as client:
        owner, other = authorization(register()), authorization(register())
        project_id = post_project(client, owner, DEPENDENCY_REQUEST)
        path = f"/api/v1/dependency-graph/{project_id}"
        brief = f"/api/v1/brief/{project_id}"
        payload = {"project_id": project_id}

        def generate(headers=owner):
            return client.post("/api/v1/dependency-graph/generate", headers=headers, json=payload)

        assert client.get(path, headers=owner).status_code == 409
        assert client.get(path, headers=other).status_code == 404
        assert client.get(path).status_code == 401
        assert generate(other).status_code == 404
        assert generate().status_code == 409
        queued = client.post("/api/v1/analyze", headers=owner,
                             json={**payload, "allow_external_processing": True}).json()
        run = wait_for_run(client, owner, queued["id"])
        assert run["status"] == "analysis_completed"
        draft = client.post("/api/v1/brief/generate", headers=owner, json=payload).json()
        assert client.get(path, headers=owner).status_code == 409
        assert client.post(brief + "/approve", headers=owner, json={"expected_version": 1}).status_code == 200
        assert client.get(path, headers=owner).json() is None
        generated = generate()
        assert generated.status_code == 200, generated.text
        graph = generated.json()
        assert generate().json() == graph
        assert client.get(path, headers=owner).json() == graph
        legacy = {**graph, "nodes": [], "edges": []}
        legacy.pop("format_version")
        store = (client.app.state.db.collection("dependency_graphs").document(project_id)
                 .collection("versions").document("00000001"))
        store.set({"graph_json": json.dumps(legacy)})
        assert client.get(path, headers=owner).json()["format_version"] == 1
        graph = generate().json()
        assert graph["format_version"] == 2
        assert graph["brief_version"] == 1 and graph["run_id"] == run["id"]
        assert {edge["kind"] for edge in graph["edges"]} == {"contains", "prerequisite"}
        assert set(node["title"] for node in graph["nodes"]) == {"Contact page", "Vendor directory", "Vendor profile", "Photo gallery"}
        assert httpx.get(f"{store_url()}/dependency_graphs/{project_id}/versions/00000001", headers=owner).status_code == 403

        content = draft["content"]
        content["content"][1]["content"][0]["text"] = "An editorial addition cannot become a graph node."
        assert client.patch(brief, headers=owner, json={"expected_version": 1, "content": content}).json()["version"] == 2
        assert client.get(path, headers=owner).status_code == 409
        assert generate().status_code == 409
        assert client.post(brief + "/approve", headers=owner, json={"expected_version": 2}).status_code == 200
        assert client.get(path, headers=owner).json() is None
        second = generate().json()
        assert second["brief_version"] == 2 and second["nodes"] == graph["nodes"] and second["edges"] == graph["edges"]
