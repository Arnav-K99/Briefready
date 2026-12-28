from fastapi import APIRouter, Request

from app.api.analysis import RunId
from app.api.briefs import Generate, read
from app.api.projects import User, collaboration_owner
from app.dependencies.graph import DependencyGraph
from app.repositories.dependency_graphs import DependencyGraphStore

router = APIRouter(prefix="/api/v1/dependency-graph", tags=["dependency graph"])


@router.post("/generate", response_model=DependencyGraph)
def generate(payload: Generate, request: Request, user: User):
    owner_uid = collaboration_owner(request, user, payload.project_id)
    store = DependencyGraphStore(request.app.state.db)
    return read(store.access, owner_uid, payload.project_id, generate=True)


@router.get("/{project_id}", response_model=DependencyGraph | None)
def get(project_id: RunId, request: Request, user: User):
    owner_uid = collaboration_owner(request, user, project_id)
    store = DependencyGraphStore(request.app.state.db)
    return read(store.access, owner_uid, project_id, generate=False)
