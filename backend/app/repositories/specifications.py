from google.cloud import firestore

from app.ai.models import Analysis


class SpecificationNotReady(Exception):
    pass


class SpecificationChanged(Exception):
    pass


def snapshot(run: dict, draft: dict | None) -> dict:
    return {
        "revision": 0,
        "answers": {item["question"]["id"]: item for item in run.get("client_responses", [])},
        "completed": run.get("workspace_preferences", {}).get("completed", {}),
        "reviews": run.get("workspace_preferences", {}).get("reviews", {}),
        **(draft or {}),
        "applied_response_count": len(run.get("client_responses", [])),
    }


def questions_by_id(analysis: Analysis, draft: dict) -> dict:
    questions = {item.id: item.model_dump() for item in analysis.gaps}
    # Previously answered questions remain editable if incorporated into the specification.
    for key, answer in draft["answers"].items():
        questions.setdefault(key, answer["question"])
    return questions


class SpecificationStore:
    def __init__(self, db: firestore.Client):
        self.db = db

    def access(self, uid: str, project_id: str, *, run_id=None, revision=None, mutate=None):
        head_ref = self.db.collection("analysis_heads").document(project_id)

        @firestore.transactional
        def current(transaction):
            head = head_ref.get(transaction=transaction).to_dict()
            if not head or head["owner_uid"] != uid:
                raise SpecificationNotReady
            current_id = head["run_id"]
            if run_id is not None and current_id != run_id:
                raise SpecificationChanged
            run = self.db.collection("analysis_runs").document(current_id).get(transaction=transaction).to_dict()
            if (not run or run["owner_uid"] != uid or run["project_id"] != project_id
                    or run["status"] != "analysis_completed"):
                raise SpecificationNotReady
            ref = self.db.collection("specification_drafts").document(current_id)
            draft = snapshot(run, ref.get(transaction=transaction).to_dict())
            analysis = Analysis.model_validate_json(run["result_json"])
            if revision is not None and draft["revision"] != revision:
                raise SpecificationChanged
            if mutate:
                mutate(analysis, draft)
                draft["revision"] += 1
                transaction.set(ref, draft)
            return current_id, analysis, draft

        return current(self.db.transaction(read_only=mutate is None))
