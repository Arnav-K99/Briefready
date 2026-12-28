from datetime import datetime, timezone

from google.cloud import firestore

from app.dependencies.graph import GRAPH_FORMAT, DependencyGraph, build_graph
from app.repositories.briefs import BriefConflict, BriefStore


class DependencyGraphStore:
    def __init__(self, db):
        self.db = db
        self.briefs = BriefStore(db)

    def access(self, uid: str, project_id: str, *, generate: bool) -> DependencyGraph | None:
        @firestore.transactional
        def current(transaction):
            project, _, _, brief = self.briefs.read_context(transaction, uid, project_id)
            if not brief or not brief["approved_at"]:
                raise BriefConflict("Approve the current Project Brief before opening its Dependency Graph.")
            ref = (self.db.collection("dependency_graphs").document(project_id)
                   .collection("versions").document(f'{brief["version"]:08}'))
            saved = ref.get(transaction=transaction).to_dict()
            if saved:
                graph = DependencyGraph.model_validate_json(saved["graph_json"])
                if graph.run_id == brief["run_id"] and (graph.format_version == GRAPH_FORMAT or not generate):
                    return graph
            if not generate:
                return None
            run = self.briefs.clean_run(transaction, {"run_id": brief["run_id"]}, uid, project_id)

            graph = build_graph(
                self.briefs.specification(transaction, brief["run_id"], run), project_id=project_id, title=project["title"],
                version=brief["version"], run_id=brief["run_id"], generated_at=datetime.now(timezone.utc),
            )
            transaction.set(ref, {"graph_json": graph.model_dump_json()})
            return graph

        return current(self.db.transaction(read_only=not generate))
