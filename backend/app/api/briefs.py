from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Path, Query, Request
from pydantic import BaseModel, Field, field_validator

from app.api.analysis import AnalysisRun, Consent, Key, RunId, enqueue
from app.api.projects import IdPattern, User, collaboration_owner
from app.brief.document import Node, validate_document
from app.repositories.briefs import BriefConflict, BriefNotFound, BriefStore
from app.schemas import RequestModel, validate_text

router = APIRouter(prefix="/api/v1/brief", tags=["project brief"])
Number = Annotated[int, Field(ge=1, le=99_999_999)]


class Generate(RequestModel):
    project_id: Annotated[str, Field(pattern=IdPattern)]


class EditVersion(RequestModel):
    expected_version: Number


class Edit(EditVersion):
    content: Node

    @field_validator("content")
    @classmethod
    def supported_document(cls, value: Node) -> Node:
        return validate_document(value)


class Restore(EditVersion):
    version: Number


class Refine(EditVersion, Consent):
    run_id: Annotated[str, Field(pattern=IdPattern)]
    update: Annotated[str, Field(min_length=1, max_length=8000)]

    @field_validator("update")
    @classmethod
    def validate_update(cls, value: str) -> str:
        return validate_text(value)


class VersionSummary(BaseModel):
    version: int
    run_id: str
    title: str
    summary: str
    created_at: datetime
    restored_from: int | None = None
    last_approved_at: datetime | None = None


class Version(VersionSummary):
    content: Node


class Brief(Version):
    id: str
    status: Literal["draft", "approved", "returned", "outdated"]
    active_run_id: str | None
    approved_at: datetime | None


class VersionPage(BaseModel):
    items: list[VersionSummary]
    next_before: int | None


def read(operation, *args, **kwargs):
    try:
        return operation(*args, **kwargs)
    except BriefNotFound:
        raise HTTPException(404, detail={"code": "brief_not_found", "message": "This brief or project could not be found."}) from None
    except BriefConflict as error:
        raise HTTPException(409, detail={"code": "brief_conflict", "message": str(error)}) from None


def view(result):
    return {**result, "content": Node.model_validate_json(result["content_json"])} if result else None


def store(request: Request) -> BriefStore:
    return BriefStore(request.app.state.db)


@router.post("/generate", response_model=Brief, response_model_exclude_none=True)
def generate(payload: Generate, request: Request, user: User):
    owner_uid = collaboration_owner(request, user, payload.project_id)
    return view(read(store(request).generate, owner_uid, payload.project_id))


@router.get("/{brief_id}", response_model=Brief | None, response_model_exclude_none=True)
def get(brief_id: RunId, request: Request, user: User):
    owner_uid = collaboration_owner(request, user, brief_id)
    return view(read(store(request).get, owner_uid, brief_id))


@router.patch("/{brief_id}", response_model=Brief, response_model_exclude_none=True)
def edit(brief_id: RunId, payload: Edit, request: Request, user: User):
    owner_uid = collaboration_owner(request, user, brief_id)
    return view(read(store(request).change, owner_uid, brief_id, payload.expected_version, "edit", content=payload.content))


@router.post("/{brief_id}/approve", response_model=Brief, response_model_exclude_none=True)
def approve(brief_id: RunId, payload: EditVersion, request: Request, user: User):
    owner_uid = collaboration_owner(request, user, brief_id)
    return view(read(store(request).change, owner_uid, brief_id, payload.expected_version, "approve"))


@router.post("/{brief_id}/return", response_model=Brief, response_model_exclude_none=True)
def return_for_clarification(brief_id: RunId, payload: EditVersion, request: Request, user: User):
    owner_uid = collaboration_owner(request, user, brief_id)
    return view(read(store(request).change, owner_uid, brief_id, payload.expected_version, "return"))


@router.get("/{brief_id}/versions", response_model=VersionPage)
def history(brief_id: RunId, request: Request, user: User, before: Annotated[int | None, Query(ge=1)] = None):
    owner_uid = collaboration_owner(request, user, brief_id)
    items, next_before = read(store(request).versions, owner_uid, brief_id, before, 12)
    return VersionPage(items=items, next_before=next_before)


@router.get("/{brief_id}/versions/{version}", response_model=Version, response_model_exclude_none=True)
def get_version(brief_id: RunId, version: Annotated[int, Path(ge=1, le=99_999_999)], request: Request, user: User):
    owner_uid = collaboration_owner(request, user, brief_id)
    return view(read(store(request).version, owner_uid, brief_id, version))


@router.post("/{brief_id}/versions/restore", response_model=Brief, response_model_exclude_none=True)
def restore(brief_id: RunId, payload: Restore, request: Request, user: User):
    owner_uid = collaboration_owner(request, user, brief_id)
    return view(read(store(request).change, owner_uid, brief_id, payload.expected_version, "restore", restore=payload.version))


@router.post("/{brief_id}/refine", status_code=202, response_model=AnalysisRun)
def refine(brief_id: RunId, payload: Refine, request: Request, user: User, idempotency_key: Key = None):
    owner_uid = collaboration_owner(request, user, brief_id)
    brief = read(store(request).get, owner_uid, brief_id)
    if not brief:
        raise HTTPException(404, detail={"code": "brief_not_found", "message": "Create the project brief before refining it."})
    return enqueue(request, owner_uid, brief_id, idempotency_key, parent_id=payload.run_id,
                   brief_update=payload.update, brief_version=payload.expected_version)
