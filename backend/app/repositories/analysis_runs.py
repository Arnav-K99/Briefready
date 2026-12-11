from datetime import datetime, timedelta, timezone
from hashlib import sha256
from uuid import uuid4

from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter


LEASE = timedelta(minutes=3)
MAX_ATTEMPTS = 2
MIN_INTERVAL = timedelta(seconds=10)


class AnalysisRateLimited(Exception):
    pass


class RunStore:
    def __init__(self, db: firestore.Client):
        self.db = db
        self.runs = db.collection("analysis_runs")
        self.limits = db.collection("analysis_limits")

    def create(self, uid: str, project_id: str, key: str | None):
        run_id = sha256(f"{uid}:{project_id}:{key}".encode()).hexdigest()[:32] if key else uuid4().hex
        ref = self.runs.document(run_id)
        limit_ref = self.limits.document(uid)
        now = datetime.now(timezone.utc)

        @firestore.transactional
        def enqueue(transaction):
            existing = ref.get(transaction=transaction).to_dict()
            if existing and existing["owner_uid"] == uid and existing["project_id"] == project_id:
                return existing
            limit = limit_ref.get(transaction=transaction).to_dict()
            if limit and limit["next_at"] > now:
                raise AnalysisRateLimited
            saved = {
                "owner_uid": uid, "project_id": project_id, "status": "queued", "stage": None,
                "created_at": now, "due_at": now, "attempt": 0,
            }
            transaction.create(ref, saved)
            transaction.set(limit_ref, {"next_at": now + MIN_INTERVAL})
            return saved

        return run_id, enqueue(self.db.transaction())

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
                transaction.update(ref, {**updates, "due_at": firestore.DELETE_FIELD})
            else:
                transaction.update(ref, updates)
            return True

        return update_active(self.db.transaction())
