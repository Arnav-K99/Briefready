from hashlib import sha256
from itertools import islice
from uuid import uuid4

from google.api_core.exceptions import AlreadyExists
from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter

from app.schemas import Identity, Project, ProjectCreate, ProjectPage, ProjectSummary


class SaveConflict(Exception):
    pass


class Projects:
    def __init__(self, db: firestore.Client):
        self.db = db
        self.collection = db.collection("projects")

    def create(self, user: Identity, payload: ProjectCreate, key: str | None) -> Project:
        project_id = sha256(f"{user.uid}:{key}".encode()).hexdigest()[:32] if key else uuid4().hex
        ref = self.collection.document(project_id)
        data = payload.model_dump()
        # Persist actual UTF-8 size. Browsers may strip a BOM on import.
        for document in data["documents"]:
            document["size"] = len(document["text"].encode("utf-8"))
        batch = self.db.batch()
        batch.create(ref, {**data, "owner_uid": user.uid, "created_at": firestore.SERVER_TIMESTAMP})
        profile = self.db.collection("users").document(user.uid)
        batch.set(profile, user.model_dump(), merge=True)
        replay = False
        try:
            batch.commit(timeout=10)
        except AlreadyExists:
            if not key:
                raise
            replay = True

        # Read the server timestamp from the stored document, including on replay.
        saved = self.get(user.uid, ref.id)
        saved_payload = saved.model_dump(include=set(data)) if saved else None
        if replay and saved_payload is not None:
            stored = ref.get(timeout=10).to_dict() or {}
            saved_payload["title"] = stored.get("original_title", saved_payload["title"])
        if saved_payload != data:
            raise SaveConflict
        return saved

    def get(self, uid: str, project_id: str) -> Project | None:
        snapshot = self.collection.document(project_id).get(timeout=10)
        data = snapshot.to_dict()
        if data is None or data["owner_uid"] != uid or data.get("deleted_at"):
            return None
        return Project(id=snapshot.id, **data)

    def update(self, uid: str, project_id: str, *, title: str | None = None) -> ProjectSummary | None:
        ref = self.collection.document(project_id)

        @firestore.transactional
        def apply(transaction):
            data = ref.get(transaction=transaction).to_dict()
            if not data or data["owner_uid"] != uid or data.get("deleted_at"):
                return None
            if title is None:
                transaction.update(ref, {"deleted_at": firestore.SERVER_TIMESTAMP})
            else:
                transaction.update(ref, {"title": title, "original_title": data.get("original_title", data["title"])})
            return ProjectSummary(id=ref.id, title=title or data["title"], created_at=data["created_at"])

        return apply(self.db.transaction())

    def list(self, uid: str, limit: int, after: str | None) -> ProjectPage:
        query = (
            self.collection.where(filter=FieldFilter("owner_uid", "==", uid))
            .order_by("__name__")
            .select(["title", "created_at", "deleted_at"])
        )
        if after:
            query = query.start_after({"__name__": self.collection.document(after)})
        active = (item for item in query.stream(timeout=10) if not item.to_dict().get("deleted_at"))
        snapshots = list(islice(active, limit + 1))
        items = [ProjectSummary(id=item.id, **item.to_dict()) for item in snapshots[:limit]]
        return ProjectPage(items=items, next_cursor=items[-1].id if len(snapshots) > limit else None)
