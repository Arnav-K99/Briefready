from datetime import datetime, timezone

from google.cloud import firestore

from app.repositories.briefs import BriefConflict, BriefStore
from app.srs.document import CURRENT_FORMAT, SRS, build_srs


class SRSStore:
    def __init__(self, db):
        self.db = db
        self.briefs = BriefStore(db)

    def access(self, uid: str, project_id: str, *, generate: bool) -> SRS | None:
        @firestore.transactional
        def current(transaction):
            project, _, _, brief = self.briefs.read_context(transaction, uid, project_id)
            if not brief or not brief["approved_at"]:
                raise BriefConflict("Approve the current Project Brief before opening the SRS.")
            ref = (self.db.collection("srs_documents").document(project_id)
                   .collection("versions").document(f'{brief["version"]:08}'))
            saved = ref.get(transaction=transaction).to_dict()
            if saved and (saved.get("format_version") == CURRENT_FORMAT or (saved.get("format_version") in (2, 3, 4) and not generate)):
                return SRS.model_validate_json(saved["document_json"])
            if not generate:
                return None
            run = self.briefs.clean_run(transaction, {"run_id": brief["run_id"]}, uid, project_id)
            document = build_srs(
                self.briefs.specification(transaction, brief["run_id"], run), project_id=project_id, title=project["title"],
                version=brief["version"], run_id=brief["run_id"], generated_at=datetime.now(timezone.utc),
            )
            transaction.set(ref, {"format_version": document.format_version, "document_json": document.model_dump_json()})
            return document

        return current(self.db.transaction(read_only=not generate))
