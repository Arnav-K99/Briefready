from datetime import timedelta
from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import create_app
from specification_model import ANSWER, CONFLICTING, PROJECT_REQUEST, SpecificationModel
from test_analysis_api import post_project, wait_for_run
from test_emulator import authorization, register


def test_specification_revisions_persistence_and_conflicting_responses(monkeypatch):
    monkeypatch.setattr("app.repositories.analysis_runs.MIN_INTERVAL", timedelta(0))
    with TestClient(create_app(SpecificationModel())) as client:
        owner, other = authorization(register()), authorization(register())
        project = post_project(client, owner, PROJECT_REQUEST)
        get_spec = f"/api/v1/specification/{project}"
        consent = {"project_id": project, "allow_external_processing": True}
        assert client.get(get_spec, headers=owner).status_code == 409
        assert client.get(get_spec, headers=other).status_code == 404
        run = client.post("/api/v1/analyze", headers=owner, json=consent).json()
        wait_for_run(client, owner, run["id"])

        def get():
            response = client.get(get_spec, headers=owner)
            assert response.status_code == 200, response.text
            return response.json()

        def edit(spec, route, data, method="POST", headers=owner):
            return client.request(method, f"/api/v1/{route}", headers=headers, json={
                "project_id": project, "revision": spec["revision"], "run_id": spec["run_id"], **data,
            })

        spec = get()
        qid = spec["questions"][0]["question"]["id"]
        tip = spec["analysis"]["recommendations"][0]["id"]
        deliverable = spec["analysis"]["deliverables"][0]["requirement_id"]
        saved = edit(spec, "specification/deliverables", {"deliverable_id": deliverable, "completed": True}, "PATCH")
        assert saved.json()["completed"][deliverable] is True
        assert saved.json()["analysis"]["deliverables"][0]["status"] == "to_be_confirmed"
        assert edit(spec, "specification/deliverables", {"deliverable_id": deliverable, "completed": False}, "PATCH").status_code == 409
        reviewed = edit(saved.json(), "specification/recommendations", {
            "recommendation_id": tip, "state": "modified", "modification": "Review on checkout too.",
        }, "PATCH")
        assert reviewed.json()["reviews"][tip]["state"] == "modified"
        assert reviewed.json()["analysis"]["recommendations"][0]["approval_state"] == "proposed"

        def answer(text, spec):
            saved = edit(spec, "client-responses", {"responses": [{"question_id": qid, "answer": text}]})
            assert saved.status_code == 200, saved.text
            return saved.json()

        def rerun(spec):
            headers = {**owner, "Idempotency-Key": uuid4().hex}
            queued = edit(spec, "client-responses/reanalyze", consent, headers=headers)
            assert queued.status_code == 202, queued.text
            replay = edit(spec, "client-responses/reanalyze", consent, headers=headers)
            assert replay.json()["id"] == queued.json()["id"]
            return wait_for_run(client, owner, queued.json()["id"])

        vague = answer("We still need to decide.", get())
        assert vague["questions"][0]["answer"] == "We still need to decide."
        assert vague["analysis"]["requirements"][0]["status"] == "unclear"
        assert rerun(vague)["status"] == "analysis_completed"
        vague_result = get()
        current_questions = [item for item in vague_result["questions"]
                             if item["current"] and item["question"]["kind"] == "acceptance"]
        assert len(current_questions) == 1
        followup = current_questions[0]
        assert followup["question"]["id"] != qid
        assert followup["question"]["status"] == "unclear"
        assert followup["question"]["follow_up"]["answer"]["quote"] == "We still need to decide."
        assert vague_result["completed"][deliverable] is True
        assert vague_result["reviews"][tip]["state"] == "modified"
        assert edit(vague, "client-responses", {"responses": [{"question_id": qid, "answer": "Stale"}]}).status_code == 409

        followup_id = followup["question"]["id"]
        resolved_answer = edit(vague_result, "client-responses", {
            "responses": [{"question_id": followup_id, "answer": ANSWER}],
        })
        assert resolved_answer.status_code == 200
        confirmed = rerun(resolved_answer.json())
        assert confirmed["status"] == "analysis_completed"
        assert any(item["evidence"]["quote"] == ANSWER and item["status"] == "confirmed"
                   for item in confirmed["result"]["requirements"])
        archived = get()
        assert all(not item["current"] for item in archived["questions"] if item["question"]["kind"] == "acceptance")
        assert any(item["answer"] == ANSWER for item in archived["questions"])

        removed = edit(archived, "client-responses", {
            "responses": [{"question_id": key, "answer": None} for key in (qid, followup_id)],
        }).json()
        assert not any(item["question"]["kind"] == "acceptance" for item in removed["questions"])
        assert rerun(removed)["status"] == "analysis_completed"
        assert get()["questions"][0]["answer"] is None
        blocked = rerun(answer(CONFLICTING, get()))
        assert blocked["status"] == "contradiction_detected"
        assert blocked["result"]["requirements"] == []
        assert blocked["result"]["contradictions"][0]["second"]["quote"] == CONFLICTING
        assert client.get(get_spec, headers=owner).status_code == 409


def test_accepting_functional_recommendation_confirms_it_in_save_response():
    with TestClient(create_app(SpecificationModel(functional_listing=True))) as client:
        owner = authorization(register())
        project = post_project(client, owner, PROJECT_REQUEST)
        consent = {"project_id": project, "allow_external_processing": True}
        run = client.post("/api/v1/analyze", headers=owner, json=consent).json()
        wait_for_run(client, owner, run["id"])
        spec = client.get(f"/api/v1/specification/{project}", headers=owner).json()
        feature = next(item for item in spec["analysis"]["requirements"] if item["kind"] == "functional")
        assert feature["status"] == "unclear"
        tip = next(item for item in spec["analysis"]["recommendations"] if item["requirement_id"] == feature["id"])
        response = client.patch("/api/v1/specification/recommendations", headers=owner, json={
            "project_id": project,
            "run_id": spec["run_id"],
            "revision": spec["revision"],
            "recommendation_id": tip["id"],
            "state": "considered",
            "modification": None,
        })
        assert response.status_code == 200, response.text
        saved = response.json()
        assert saved["run_id"] == spec["run_id"]
        assert any(item["id"] == feature["id"] and item["kind"] == "functional" and item["status"] == "confirmed"
                   for item in saved["analysis"]["requirements"])
