from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
from uuid import uuid4

from app.ai.clarifications import current_conflicts
from app.ai.models import Analysis
from app.ai.timing import ANALYSIS_TIMEOUT
from app.brief.document import generate_document
from app.repositories.briefs import append_version
from app.repositories.specifications import restore_review_links, snapshot, specification_analysis

from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter


LEASE = timedelta(seconds=ANALYSIS_TIMEOUT + 60)
MAX_ATTEMPTS = 2
MIN_INTERVAL = timedelta(seconds=10)


class AnalysisRateLimited(Exception):
    pass


class RunConflict(Exception):
    pass


class RunNotFound(Exception):
    pass


FAILURES = {"invalid_agent_output", "model_unavailable", "analysis_failed"}
MAX_CLARIFICATIONS = 16


class RunStore:
    def __init__(self, db: firestore.Client):
        self.db = db
        self.runs = db.collection("analysis_runs")
        self.limits = db.collection("analysis_limits")
        self.heads = db.collection("analysis_heads")

    def create(
        self, uid: str, project_id: str, key: str | None, *,
        parent_id: str | None = None, conflict_id: str | None = None, answer: str | None = None,
        clarification_batch: list[dict[str, str]] | None = None,
        response_revision: int | None = None,
        brief_update: str | None = None, brief_version: int | None = None,
    ):
        run_id = sha256(f"{uid}:{project_id}:{key}".encode()).hexdigest()[:32] if key else uuid4().hex
        submission = [parent_id, conflict_id, answer]
        if clarification_batch is not None:
            submission.append(clarification_batch)
        new_answers = clarification_batch if clarification_batch is not None else (
            [{"conflict_id": conflict_id, "text": answer}] if conflict_id else []
        )
        if response_revision is not None:
            submission.append(response_revision)
        if brief_update is not None:
            submission.extend([brief_version, brief_update])
        fingerprint = sha256(json.dumps(submission).encode()).hexdigest()
        ref = self.runs.document(run_id)
        limit_ref = self.limits.document(uid)
        head_ref = self.heads.document(project_id)
        now = datetime.now(timezone.utc)

        @firestore.transactional
        def enqueue(transaction):
            existing = ref.get(transaction=transaction).to_dict()
            if existing and existing["owner_uid"] == uid and existing["project_id"] == project_id:
                if existing.get("submission") not in ({None, fingerprint} if parent_id is None else {fingerprint}):
                    raise RunConflict("This request key already belongs to a different submission.")
                return existing
            head = head_ref.get(transaction=transaction).to_dict()
            parent = None
            if parent_id:
                parent = self.runs.document(parent_id).get(transaction=transaction).to_dict()
                if not parent or parent["owner_uid"] != uid or parent["project_id"] != project_id:
                    raise RunNotFound
                if head and head["run_id"] != parent_id:
                    raise RunConflict("This analysis has changed. Open the latest result and try again.")
            limit = limit_ref.get(transaction=transaction).to_dict()
            if limit and limit["next_at"] > now:
                raise AnalysisRateLimited
            if head and not parent:
                raise RunConflict("Open the latest analysis for this project.")

            known = list(parent.get("known_conflicts", [])) if parent else []
            clarifications = list(parent.get("clarifications", [])) if parent else []
            responses = parent.get("client_responses", []) if parent else []
            preferences = parent.get("workspace_preferences", {}) if parent else {}
            updates = list(parent.get("client_updates", [])) if parent else []
            refine_brief = bool(parent and parent["status"] != "analysis_completed" and parent.get("brief_refinement"))
            if parent is not None:
                if brief_update is not None:
                    brief = self.db.collection("project_briefs").document(project_id).get(transaction=transaction).to_dict()
                    if not brief or brief["version"] != brief_version or parent["status"] != "analysis_completed":
                        raise RunConflict("Reload the latest brief and analysis before sending an update.")
                    if len(updates) >= 16:
                        raise RunConflict("This analysis has reached its client update limit.")
                    updates.append(brief_update)
                    refine_brief = True
                    draft_ref = self.db.collection("specification_drafts").document(parent_id)
                    draft = restore_review_links(
                        parent, snapshot(parent, draft_ref.get(transaction=transaction).to_dict()),
                        lambda ancestor: self.runs.document(ancestor).get(transaction=transaction).to_dict(),
                    )
                    preferences = {"completed": draft["completed"], "reviews": draft["reviews"]}
                elif response_revision is not None:
                    if parent["status"] != "analysis_completed":
                        raise RunConflict("Wait for the current specification before re-analysing responses.")
                    draft_ref = self.db.collection("specification_drafts").document(parent_id)
                    draft = restore_review_links(
                        parent, snapshot(parent, draft_ref.get(transaction=transaction).to_dict()),
                        lambda ancestor: self.runs.document(ancestor).get(transaction=transaction).to_dict(),
                    )
                    if draft["revision"] != response_revision:
                        raise RunConflict("Responses changed. Refresh the specification and try again.")
                    responses = list(draft["answers"].values())
                    preferences = {"completed": draft["completed"], "reviews": draft["reviews"]}
                elif conflict_id or clarification_batch is not None:
                    if parent["status"] != "contradiction_detected":
                        raise RunConflict("Only an open contradiction can receive a client answer.")
                    active = Analysis.model_validate_json(parent["result_json"]).contradictions
                    visible = {item.id: item for item in current_conflicts(active, clarifications, known)}
                    ids = {item["conflict_id"] for item in new_answers}
                    if len(ids) != len(new_answers):
                        raise RunConflict("Send one answer per contradiction.")
                    if ids - visible.keys():
                        raise RunConflict("This contradiction is no longer open.")
                    if not new_answers and not clarifications:
                        raise RunConflict("Enter a clarification before rechecking.")
                    if len(clarifications) + len(new_answers) > MAX_CLARIFICATIONS:
                        raise RunConflict("This analysis has reached its clarification limit.")
                    # The active result can add previously unseen conflicts.
                    by_id = {item["id"]: item for item in known}
                    by_id.update((item.id, item.model_dump()) for item in active)
                    known = list(by_id.values())
                    for item in new_answers:
                        follow_up = visible[item["conflict_id"]].follow_up
                        clarifications.append(item | {"question": follow_up.question} if follow_up else item)
                elif parent["status"] not in FAILURES and not (
                    parent["status"] == "contradiction_detected" and clarifications
                ):
                    raise RunConflict("Only a failed analysis can be retried.")

            saved = {
                "owner_uid": uid, "project_id": project_id, "status": "queued", "stage": None,
                "created_at": now, "due_at": now, "attempt": 0, "submission": fingerprint,
                "parent_run_id": parent_id, "clarifications": clarifications, "known_conflicts": known,
                "client_responses": responses, "workspace_preferences": preferences,
                "client_updates": updates, "brief_refinement": refine_brief,
            }
            transaction.create(ref, saved)
            transaction.set(limit_ref, {"next_at": now + MIN_INTERVAL})
            transaction.set(head_ref, {"owner_uid": uid, "run_id": run_id})
            return saved

        return run_id, enqueue(self.db.transaction())

    def latest(self, uid: str, project_id: str):
        head = self.heads.document(project_id).get(timeout=10).to_dict()
        if not head or head["owner_uid"] != uid:
            return None
        run_id = head["run_id"]
        data = self.get(uid, run_id)
        return (run_id, data) if data else None

    def get(self, uid: str, run_id: str):
        record = self.runs.document(run_id).get(timeout=10).to_dict()
        return record if record and record["owner_uid"] == uid else None

    def claim_next(self):
        now = datetime.now(timezone.utc)
        query = self.runs.where(filter=FieldFilter("due_at", "<=", now)).order_by("due_at").limit(1)
        for snapshot in query.get(timeout=10):
            ref = snapshot.reference

            @firestore.transactional
            def claim(transaction):
                data = ref.get(transaction=transaction).to_dict()
                if not data or "due_at" not in data or data["due_at"] > now:
                    return None
                if data["attempt"] >= MAX_ATTEMPTS:
                    transaction.update(ref, {"status": "analysis_failed", "due_at": firestore.DELETE_FIELD})
                    return None
                update = {"status": "analysis_running", "stage": None, "due_at": now + LEASE,
                          "attempt": data["attempt"] + 1}
                transaction.update(ref, update)
                return ref.id, {**data, **update}

            return claim(self.db.transaction())
        return None

    def update(self, run_id: str, attempt: int, updates: dict, *, done: bool = False) -> bool:
        ref = self.runs.document(run_id)

        @firestore.transactional
        def update_active(transaction):
            data = ref.get(transaction=transaction).to_dict()
            if (not data or data["status"] != "analysis_running" or data["attempt"] != attempt
                    or data["due_at"] <= datetime.now(timezone.utc)):
                return False
            if done:
                if updates["status"] == "analysis_completed" and data.get("brief_refinement"):
                    project_id = data["project_id"]
                    head = self.heads.document(project_id).get(transaction=transaction).to_dict()
                    if head and head["run_id"] == run_id:
                        project = self.db.collection("projects").document(project_id).get(transaction=transaction).to_dict()
                        brief_ref = self.db.collection("project_briefs").document(project_id)
                        brief = brief_ref.get(transaction=transaction).to_dict()
                        if project and project["owner_uid"] == data["owner_uid"]:
                            result = specification_analysis(data | updates)
                            append_version(transaction, brief_ref, brief, run_id=run_id, title=project["title"],
                                           content=generate_document(result), summary="Generated from client updates")
                transaction.update(ref, {**updates, "due_at": firestore.DELETE_FIELD})
            else:
                transaction.update(ref, updates)
            return True

        return update_active(self.db.transaction())
