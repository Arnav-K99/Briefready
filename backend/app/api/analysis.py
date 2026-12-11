from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Header, HTTPException, Path, Request
from pydantic import BaseModel, Field, field_validator

from app.ai.models import Analysis, Stage
from app.api.projects import IdPattern, Repository, User
from app.repositories.analysis_runs import AnalysisRateLimited, RunConflict, RunNotFound
from app.schemas import RequestModel, validate_text

router = APIRouter(prefix="/api/v1", tags=["analysis"])
Key = Annotated[str | None, Header(pattern=IdPattern)]
RunId = Annotated[str, Path(pattern=IdPattern)]

MESSAGES = {
    "invalid_agent_output": "The analysis could not be validated. Try again.",
    "model_unavailable": "NVIDIA inference is temporarily unavailable. Try again later.",
    "analysis_failed": "The analysis could not be completed. Try again.",
}


class Consent(RequestModel):
    allow_external_processing: bool

    @field_validator("allow_external_processing")
    @classmethod
    def requires_consent(cls, value: bool) -> bool:
        if not value:
            raise ValueError("External processing consent is required.")
        return value


class StartAnalysis(Consent):
    project_id: Annotated[str, Field(pattern=IdPattern)]


class Clarification(StartAnalysis):
    run_id: Annotated[str, Field(pattern=IdPattern)]
    conflict_id: Annotated[str, Field(pattern=r"^CON-[a-f0-9]{16}$")]
    answer: Annotated[str, Field(min_length=1, max_length=4000)]

    @field_validator("answer")
    @classmethod
    def plain_answer(cls, answer: str) -> str:
        return validate_text(answer)


class AnalysisRun(BaseModel):
    id: str
    project_id: str
    parent_run_id: str | None
    clarification_count: int
    status: Literal["queued", "analysis_running", "contradiction_detected", "analysis_completed",
                    "invalid_agent_output", "model_unavailable", "analysis_failed"]
    stage: Stage | None
    created_at: datetime
    result: Analysis | None = None
    message: str | None = None


def view(run_id: str, data: dict) -> AnalysisRun:
    return AnalysisRun(
        id=run_id, project_id=data["project_id"], status=data["status"], stage=data["stage"],
        created_at=data["created_at"], message=MESSAGES.get(data["status"]),
        parent_run_id=data.get("parent_run_id"), clarification_count=len(data.get("clarifications", [])),
        result=Analysis.model_validate_json(data["result_json"]) if "result_json" in data else None,
    )


def missing_project():
    return HTTPException(404, detail={"code": "project_not_found", "message": "This project could not be found."})


def missing_run():
    return HTTPException(404, detail={"code": "run_not_found", "message": "This analysis could not be found."})


def enqueue(request: Request, uid: str, project_id: str, key: str | None, **previous_run) -> AnalysisRun:
    worker = request.app.state.analysis_worker
    if worker is None:
        raise HTTPException(503, detail={"code": "model_unavailable", "message": MESSAGES["model_unavailable"]})
    try:
        run_id, data = worker.store.create(uid, project_id, key, **previous_run)
    except AnalysisRateLimited:
        raise HTTPException(
            429, detail={"code": "analysis_rate_limited", "message": "Wait 10 seconds before submitting again."},
            headers={"Retry-After": "10"},
        ) from None
    except RunConflict as error:
        raise HTTPException(409, detail={"code": "analysis_conflict", "message": str(error)}) from None
    except RunNotFound:
        raise missing_run() from None
    return view(run_id, data)


@router.post("/analyze", status_code=202, response_model=AnalysisRun)
def start(payload: StartAnalysis, request: Request, user: User, projects: Repository, idempotency_key: Key = None):
    if projects.get(user.uid, payload.project_id) is None:
        raise missing_project()
    return enqueue(request, user.uid, payload.project_id, idempotency_key)


@router.post("/contradictions/resolve", status_code=202, response_model=AnalysisRun)
def clarify(payload: Clarification, request: Request, user: User, projects: Repository, idempotency_key: Key = None):
    if projects.get(user.uid, payload.project_id) is None:
        raise missing_project()
    return enqueue(request, user.uid, payload.project_id, idempotency_key,
                   parent_id=payload.run_id, conflict_id=payload.conflict_id, answer=payload.answer)


@router.get("/analysis-runs/latest/{project_id}", response_model=AnalysisRun | None)
def latest(project_id: RunId, request: Request, user: User, projects: Repository):
    if projects.get(user.uid, project_id) is None:
        raise missing_project()
    current = request.app.state.analysis_runs.latest(user.uid, project_id)
    return view(*current) if current else None


@router.post("/analysis-runs/{run_id}/retry", status_code=202, response_model=AnalysisRun)
def retry(run_id: RunId, payload: Consent, request: Request, user: User, idempotency_key: Key = None):
    data = request.app.state.analysis_runs.get(user.uid, run_id)
    if data is None:
        raise missing_run()
    return enqueue(request, user.uid, data["project_id"], idempotency_key, parent_id=run_id)


@router.get("/analysis-runs/{run_id}", response_model=AnalysisRun)
def get_run(run_id: RunId, request: Request, user: User):
    data = request.app.state.analysis_runs.get(user.uid, run_id)
    if data is None:
        raise missing_run()
    return view(run_id, data)
