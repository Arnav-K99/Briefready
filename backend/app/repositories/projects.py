from hashlib import sha256
from itertools import islice
from uuid import uuid4

from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter, Or

from app.schemas import Identity, Project, ProjectCreate, ProjectPage, ProjectSummary


class SaveConflict(Exception):
    pass


class ProjectNameTaken(Exception):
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
        profile = self.db.collection("users").document(user.uid)

        @firestore.transactional
        def save(transaction):
            profile.get(transaction=transaction)
            if ref.get(transaction=transaction).exists:
                return True
            self._check_title(user.uid, payload.title, transaction)
            transaction.create(ref, {**data, "owner_uid": user.uid, "created_at": firestore.SERVER_TIMESTAMP})
            transaction.set(profile, {**user.model_dump(), "project_names_updated_at": firestore.SERVER_TIMESTAMP}, merge=True)
            return False

        replay = save(self.db.transaction())

        # Read the server timestamp from the stored document, including on replay.
        saved = self.get(user.uid, ref.id)
        saved_payload = saved.model_dump(include=set(data)) if saved else None
        if replay and saved_payload is not None:
            stored = ref.get(timeout=10).to_dict() or {}
            saved_payload["title"] = stored.get("original_title", saved_payload["title"])
            saved_payload["shared"] = stored.get("original_shared", saved_payload["shared"])
        if saved_payload != data:
            raise SaveConflict
        return saved

    def _check_title(self, uid: str, title: str, transaction, exclude_id: str | None = None):
        normalized = title.strip().casefold()
        projects = self.collection.where(filter=FieldFilter("owner_uid", "==", uid)).select(["title", "deleted_at"])
        for snapshot in projects.stream(transaction=transaction, timeout=10):
            if snapshot.id == exclude_id:
                continue
            project = snapshot.to_dict()
            if not project.get("deleted_at") and project["title"].strip().casefold() == normalized:
                raise ProjectNameTaken

    def get(self, uid: str, project_id: str) -> Project | None:
        snapshot = self.collection.document(project_id).get(timeout=10)
        data = snapshot.to_dict()
        if data is None or data["owner_uid"] != uid or data.get("deleted_at"):
            return None
        return Project(id=snapshot.id, **data)

    def collaboration_owner(self, uid: str, project_id: str) -> str:
        data = self.collection.document(project_id).get(timeout=10).to_dict()
        if data and data.get("shared") and not data.get("deleted_at"):
            return data["owner_uid"]
        return uid

    def get_visible(self, uid: str, project_id: str, shared: bool) -> Project | None:
        if not shared:
            return self.get(uid, project_id)
        snapshot = self.collection.document(project_id).get(timeout=10)
        data = snapshot.to_dict()
        if not data or data.get("deleted_at"):
            return None
        owner = data["owner_uid"] == uid
        if not owner and not data.get("shared"):
            return None
        return Project(id=snapshot.id, **data)

    def publish(self, uid: str, project_id: str) -> ProjectSummary | None:
        ref = self.collection.document(project_id)

        @firestore.transactional
        def apply(transaction):
            data = ref.get(transaction=transaction).to_dict()
            if not data or data["owner_uid"] != uid or data.get("deleted_at"):
                return None
            transaction.update(ref, {"shared": True, "original_shared": data.get("original_shared", data.get("shared", False))})
            return ProjectSummary(id=ref.id, title=data["title"], created_at=data["created_at"], shared=True)

        return apply(self.db.transaction())

    def update(self, uid: str, project_id: str, *, title: str | None = None) -> ProjectSummary | None:
        ref = self.collection.document(project_id)

        @firestore.transactional
        def apply(transaction):
            data = ref.get(transaction=transaction).to_dict()
            if not data or data.get("deleted_at") or (data["owner_uid"] != uid and not data.get("shared")):
                return None
            if title is None:
                transaction.update(ref, {"deleted_at": firestore.SERVER_TIMESTAMP})
            else:
                owner_uid = data["owner_uid"]
                profile = self.db.collection("users").document(owner_uid)
                profile.get(transaction=transaction)
                if title.strip().casefold() != data["title"].strip().casefold():
                    self._check_title(owner_uid, title, transaction, exclude_id=ref.id)
                transaction.set(profile, {"project_names_updated_at": firestore.SERVER_TIMESTAMP}, merge=True)
                transaction.update(ref, {"title": title, "original_title": data.get("original_title", data["title"])})
            return ProjectSummary(id=ref.id, title=title or data["title"], created_at=data["created_at"], shared=data.get("shared", False))

        return apply(self.db.transaction())

    def list(self, uid: str, limit: int, after: str | None, shared: bool = False) -> ProjectPage:
        owner = FieldFilter("owner_uid", "==", uid)
        visibility = Or([owner, FieldFilter("shared", "==", True)]) if shared else owner
        query = (
            self.collection.where(filter=visibility)
            .order_by("__name__")
            .select(["title", "created_at", "deleted_at", "shared", "owner_uid"])
        )
        if after:
            query = query.start_after({"__name__": self.collection.document(after)})
        active = (item for item in query.stream(timeout=10) if not item.to_dict().get("deleted_at"))
        snapshots = list(islice(active, limit + 1))
        items = [ProjectSummary(id=item.id, **item.to_dict()) for item in snapshots[:limit]]
        return ProjectPage(items=items, next_cursor=items[-1].id if len(snapshots) > limit else None)
