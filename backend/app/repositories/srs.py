from datetime import datetime, timezone

from google.cloud import firestore

from app.repositories.briefs import BriefConflict, BriefStore
from app.srs.document import SRS, build_srs


class SRSStore:
    def __init__(self, db):
        self.db = db
        self.briefs = BriefStore(db)

    def access(self, uid: str, project_id: str, *, generate: bool) -> SRS | None:
        @firestore.transactional
        def current(transaction):
            project, head, _, brief = self.briefs.read_context(transaction, uid, project_id)
            if not brief or not brief["approved_at"] or not head or head["run_id"] != brief["run_id"]:
                raise BriefConflict("Approve the current Project Brief before opening the SRS.")
            run = self.briefs.clean_run(transaction, head, uid, project_id)
            ref = (self.db.collection("srs_documents").document(project_id)
                   .collection("versions").document(f'{brief["version"]:08}'))
            saved = ref.get(transaction=transaction).to_dict()
            if saved and saved.get("format_version") == 2:
                return SRS.model_validate_json(saved["document_json"])
            if not generate:
                return None
            document = build_srs(
                self.briefs.specification(transaction, head["run_id"], run), project_id=project_id, title=project["title"],
                version=brief["version"], run_id=brief["run_id"], generated_at=datetime.now(timezone.utc),
            )
            transaction.set(ref, {"format_version": 2, "document_json": document.model_dump_json()})
            return document

        return current(self.db.transaction(read_only=not generate))
