from datetime import datetime, timezone

from google.cloud import firestore

from app.ai.models import Analysis
from app.dependencies.graph import DependencyGraph, build_graph
from app.repositories.briefs import BriefConflict, BriefStore


class DependencyGraphStore:
    def __init__(self, db):
        self.db = db
        self.briefs = BriefStore(db)

    def access(self, uid: str, project_id: str, *, generate: bool) -> DependencyGraph | None:
        @firestore.transactional
        def current(transaction):
            project, head, _, brief = self.briefs.read_context(transaction, uid, project_id)
            if not brief or not brief["approved_at"] or not head or head["run_id"] != brief["run_id"]:
                raise BriefConflict("Approve the current Project Brief before opening its Dependency Graph.")
            run = self.briefs.clean_run(transaction, head, uid, project_id)
            ref = (self.db.collection("dependency_graphs").document(project_id)
                   .collection("versions").document(f'{brief["version"]:08}'))
            saved = ref.get(transaction=transaction).to_dict()
            if saved:
                graph = DependencyGraph.model_validate_json(saved["graph_json"])
                if graph.run_id == brief["run_id"]:
                    return graph
            if not generate:
                return None

            graph = build_graph(
                Analysis.model_validate_json(run["result_json"]), project_id=project_id, title=project["title"],
                version=brief["version"], run_id=brief["run_id"], generated_at=datetime.now(timezone.utc),
            )
            transaction.set(ref, {"graph_json": graph.model_dump_json()})
            return graph

        return current(self.db.transaction(read_only=not generate))
