from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Query, Request

from pydantic import StringConstraints

from app.api.auth import current_user
from app.repositories.projects import ProjectNameTaken, Projects, SaveConflict
from app.schemas import Identity, Project, ProjectCreate, ProjectPage, ProjectSummary, RequestModel

router = APIRouter(prefix="/api/v1")
User = Annotated[Identity, Depends(current_user)]
IdPattern = "^[0-9a-f]{32}$"


def repository(request: Request) -> Projects:
    return Projects(request.app.state.db)


Repository = Annotated[Projects, Depends(repository)]


def collaboration_owner(request: Request, user: Identity, project_id: str) -> str:
    return Projects(request.app.state.db).collaboration_owner(user.uid, project_id)


def name_taken() -> HTTPException:
    return HTTPException(409, detail={
        "code": "project_name_taken", "message": "That project name is already taken. Try another name.",
    })


@router.get("/me", tags=["identity"])
def profile(user: User) -> Identity:
    return user


@router.post("/projects", status_code=201, tags=["projects"])
def create_project(
    payload: ProjectCreate,
    user: User,
    projects: Repository,
    idempotency_key: Annotated[str | None, Header(pattern=IdPattern)] = None,
) -> Project:
    try:
        return projects.create(user, payload, idempotency_key)
    except ProjectNameTaken:
        raise name_taken() from None
    except SaveConflict:
        raise HTTPException(409, detail={
            "code": "save_conflict", "message": "This save key already belongs to a different request.",
        }) from None


@router.get("/projects", tags=["projects"])
def list_projects(
    user: User,
    projects: Repository,
    limit: Annotated[int, Query(ge=1, le=50)] = 25,
    after: Annotated[str | None, Query(pattern=IdPattern)] = None,
    shared: bool = False,
) -> ProjectPage:
    return projects.list(user.uid, limit, after, shared)


@router.get("/projects/{project_id}", tags=["projects"])
def get_project(project_id: Annotated[str, Path(pattern=IdPattern)], user: User, projects: Repository, shared: bool = False) -> Project:
    project = projects.get_visible(user.uid, project_id, shared)
    if project is None:
        raise HTTPException(404, detail={"code": "project_not_found", "message": "This project could not be found."})
    return project

class RenameProject(RequestModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


@router.patch("/projects/{project_id}", tags=["projects"])
def rename_project(project_id: Annotated[str, Path(pattern=IdPattern)], payload: RenameProject,
                   user: User, projects: Repository) -> ProjectSummary:
    try:
        owner_uid = projects.collaboration_owner(user.uid, project_id)
        updated = projects.update(owner_uid, project_id, title=payload.title)
    except ProjectNameTaken:
        raise name_taken() from None
    if updated is None:
        raise HTTPException(404, detail={"code": "project_not_found", "message": "This project could not be found."})
    return updated


@router.delete("/projects/{project_id}", tags=["projects"])
def delete_project(project_id: Annotated[str, Path(pattern=IdPattern)], user: User,
                   projects: Repository) -> ProjectSummary:
    deleted = projects.update(user.uid, project_id)
    if deleted is None:
        raise HTTPException(404, detail={"code": "project_not_found", "message": "This project could not be found."})
    return deleted


@router.post("/projects/{project_id}/publish", tags=["projects"])
def publish_project(project_id: Annotated[str, Path(pattern=IdPattern)], user: User,
                    projects: Repository) -> ProjectSummary:
    project = projects.publish(user.uid, project_id)
    if project is None:
        raise HTTPException(404, detail={"code": "project_not_found", "message": "This project could not be found."})
    return project
