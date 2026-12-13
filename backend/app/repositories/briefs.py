from datetime import datetime, timezone

from google.cloud import firestore

from app.brief.document import Node, generate_document
from app.repositories.specifications import restore_review_links, snapshot, specification_analysis


class BriefConflict(Exception):
    pass


class BriefNotFound(Exception):
    pass


def now():
    return datetime.now(timezone.utc)


def snapshot_ref(ref, version: int):
    return ref.collection("versions").document(f"{version:08}")


def approval_ref(ref, version: int):
    return ref.collection("version_approvals").document(f"{version:08}")


def remember_approval(transaction, ref, brief):
    if brief and brief.get("approved_at"):
        transaction.set(approval_ref(ref, brief["version"]), {"last_approved_at": brief["approved_at"]})


def approval_date(brief, version, saved):
    return (saved or {}).get("last_approved_at") or (
        brief.get("approved_at") if version == brief["version"] else None
    )


def append_version(transaction, ref, prior, *, run_id, title, content, summary, restored_from=None):
    version = (prior["version"] if prior else 0) + 1
    stamp = now()
    remember_approval(transaction, ref, prior)
    transaction.create(snapshot_ref(ref, version), {
        "version": version, "run_id": run_id, "title": title, "content_json": content.model_dump_json(exclude_none=True),
        "summary": summary, "created_at": stamp, "restored_from": restored_from,
    })
    transaction.set(ref, {
        "version": version, "run_id": run_id, "approved_at": None,
        "returned": False, "updated_at": stamp,
    })


class BriefStore:
    def __init__(self, db):
        self.db = db
        self.projects = db.collection("projects")
        self.heads = db.collection("analysis_heads")
        self.runs = db.collection("analysis_runs")
        self.briefs = db.collection("project_briefs")

    def read_context(self, transaction, uid, project_id):
        project = self.projects.document(project_id).get(transaction=transaction).to_dict()
        if not project or project["owner_uid"] != uid or project.get("deleted_at"):
            raise BriefNotFound
        head = self.heads.document(project_id).get(transaction=transaction).to_dict()
        ref = self.briefs.document(project_id)
        brief = ref.get(transaction=transaction).to_dict()
        return project, head, ref, brief

    def clean_run(self, transaction, head, uid, project_id):
        run = self.runs.document(head["run_id"]).get(transaction=transaction).to_dict() if head else None
        if not run or run["owner_uid"] != uid or run["project_id"] != project_id or run["status"] != "analysis_completed":
            raise BriefConflict("Resolve any contradictions and complete analysis before updating the Brief.")
        return run

    def specification(self, transaction, run_id, run):
        draft = self.db.collection("specification_drafts").document(run_id).get(transaction=transaction).to_dict()
        draft = restore_review_links(
            run, snapshot(run, draft),
            lambda parent_id: self.runs.document(parent_id).get(transaction=transaction).to_dict(),
        )
        return specification_analysis(run, draft)

    def generate(self, uid: str, project_id: str):
        @firestore.transactional
        def generate_current(transaction):
            project, head, ref, brief = self.read_context(transaction, uid, project_id)
            run = self.clean_run(transaction, head, uid, project_id)
            if not brief or brief["run_id"] != head["run_id"]:
                append_version(transaction, ref, brief, run_id=head["run_id"], title=project["title"],
                               content=generate_document(self.specification(transaction, head["run_id"], run)),
                               summary="Generated from confirmed analysis")

        generate_current(self.db.transaction())
        return self.get(uid, project_id)

    def get(self, uid: str, project_id: str):
        @firestore.transactional
        def read(transaction):
            _, head, ref, brief = self.read_context(transaction, uid, project_id)
            if not brief:
                return None
            version = snapshot_ref(ref, brief["version"]).get(transaction=transaction).to_dict()
            approval = approval_ref(ref, brief["version"]).get(transaction=transaction).to_dict()
            current = bool(head and head["run_id"] == brief["run_id"])
            status = ("outdated" if not current else "approved" if brief["approved_at"] else
                      "returned" if brief["returned"] else "draft")
            return {
                **version, "id": project_id, "status": status,
                "active_run_id": head["run_id"] if head else None,
                "approved_at": brief["approved_at"] if current else None,
                "last_approved_at": approval_date(brief, brief["version"], approval),
            }

        return read(self.db.transaction(read_only=True))

    def change(self, uid, project_id, expected_version, action, *, content: Node | None = None, restore=None):
        @firestore.transactional
        def apply(transaction):
            _, head, ref, brief = self.read_context(transaction, uid, project_id)
            if not brief:
                raise BriefNotFound
            if brief["version"] != expected_version:
                if action == "restore" and brief["version"] == expected_version + 1:
                    latest = snapshot_ref(ref, brief["version"]).get(transaction=transaction).to_dict()
                    if latest and latest.get("restored_from") == restore:
                        return
                raise BriefConflict("This brief has changed. Reload the latest version before saving.")
            if action == "restore":
                version = snapshot_ref(ref, restore).get(transaction=transaction).to_dict()
                if not version or restore == expected_version:
                    raise BriefConflict("Choose an earlier version from this brief.")
                append_version(transaction, ref, brief, run_id=version["run_id"], title=version["title"],
                               content=Node.model_validate_json(version["content_json"]),
                               summary=f"Restored from version {restore}", restored_from=restore)
                return
            self.clean_run(transaction, head, uid, project_id)
            if head["run_id"] != brief["run_id"]:
                raise BriefConflict("Generate a brief from the current analysis before editing or approving.")
            if action == "edit":
                previous = snapshot_ref(ref, brief["version"]).get(transaction=transaction).to_dict()
                if content.model_dump_json(exclude_none=True) != previous["content_json"]:
                    append_version(transaction, ref, brief, run_id=brief["run_id"], title=previous["title"],
                                   content=content, summary="Edited project brief")
            elif action == "return":
                remember_approval(transaction, ref, brief)
                transaction.update(ref, {"returned": True, "approved_at": None})
            elif not brief["approved_at"]:
                if brief["returned"]:
                    raise BriefConflict("Save a new draft or re-analyse the client’s updates before approving.")
                stamp = now()
                remember_approval(transaction, ref, {**brief, "approved_at": stamp})
                transaction.update(ref, {"approved_at": stamp})

        apply(self.db.transaction())
        return self.get(uid, project_id)

    def version(self, uid, project_id, number):
        @firestore.transactional
        def read(transaction):
            _, _, ref, brief = self.read_context(transaction, uid, project_id)
            version = snapshot_ref(ref, number).get(transaction=transaction).to_dict() if brief else None
            if not version:
                raise BriefNotFound
            saved = approval_ref(ref, number).get(transaction=transaction).to_dict()
            return {**version, "last_approved_at": approval_date(brief, number, saved)}

        return read(self.db.transaction(read_only=True))

    def versions(self, uid, project_id, before, limit):
        @firestore.transactional
        def history(transaction):
            _, _, ref, brief = self.read_context(transaction, uid, project_id)
            if not brief:
                raise BriefNotFound
            query = ref.collection("versions").order_by("version", direction=firestore.Query.DESCENDING)
            if before is not None:
                query = query.start_after({"version": before})
            rows = query.select(["version", "run_id", "title", "created_at", "summary", "restored_from"]).limit(limit + 1).get(transaction=transaction)
            versions = [row.to_dict() for row in rows[:limit]]
            if versions:
                approvals = {
                    document.id: document.to_dict() for document in self.db.get_all(
                        [approval_ref(ref, item["version"]) for item in versions], transaction=transaction,
                    )
                }
                for item in versions:
                    item["last_approved_at"] = approval_date(brief, item["version"], approvals.get(f'{item["version"]:08}'))
            return versions, versions[-1]["version"] if len(rows) > limit else None

        return history(self.db.transaction(read_only=True))
