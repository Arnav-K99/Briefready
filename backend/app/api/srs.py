from fastapi import APIRouter, Request

from app.api.analysis import RunId
from app.api.briefs import Generate, read
from app.api.projects import User, collaboration_owner
from app.repositories.srs import SRSStore
from app.srs.document import SRS

router = APIRouter(prefix="/api/v1/srs", tags=["srs"])


@router.post("/generate", response_model=SRS)
def generate(payload: Generate, request: Request, user: User):
    owner_uid = collaboration_owner(request, user, payload.project_id)
    return read(SRSStore(request.app.state.db).access, owner_uid, payload.project_id, generate=True)


@router.get("/{project_id}", response_model=SRS | None)
def get(project_id: RunId, request: Request, user: User):
    owner_uid = collaboration_owner(request, user, project_id)
    return read(SRSStore(request.app.state.db).access, owner_uid, project_id, generate=False)
