from app.repositories.projects import Projects
from datetime import datetime, timezone
from math import ceil
from typing import Annotated, Literal

from fastapi import APIRouter, Header, HTTPException, Path, Request
from pydantic import BaseModel, Field, field_validator

from app.ai.clarifications import current_conflicts
from app.ai.models import Analysis, Stage
from app.api.projects import IdPattern, Repository, User
from app.repositories.analysis_runs import AnalysisRateLimited, RunConflict, RunNotFound
from app.schemas import RequestModel, validate_text

router = APIRouter(prefix="/api/v1", tags=["analysis"])
Key = Annotated[str | None, Header(pattern=IdPattern)]
RunId = Annotated[str, Path(pattern=IdPattern)]

MESSAGES = {
    "invalid_agent_output": "The AI provider returned a result that BriefReady could not validate. Your project and client responses are saved. You can retry this analysis.",
    "model_unavailable": "The AI provider inference is temporarily unavailable. Try again later.",
    "analysis_failed": "The analysis could not be completed. Try again.",
}


MODEL_FAILURE_MESSAGES = {
    "rate_limited": "The AI provider is rate-limiting analysis. Your project and client answers are saved. If the limit persists after a minute, the provider may have reached a longer quota.",
    "timeout": "The AI provider did not finish in time. Your project is saved. You can retry the analysis.",
    "connection": "The server could not connect to the AI provider. Your project is saved. Try again in a moment.",
    "configuration": "The AI provider rejected the configured credentials or model. Your project is saved. The server configuration needs attention.",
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


class ClarificationAnswer(RequestModel):
    conflict_id: Annotated[str, Field(pattern=r"^CON-[a-f0-9]{16}$")]
    answer: Annotated[str, Field(min_length=1, max_length=4000)]

    @field_validator("answer")
    @classmethod
    def plain_answer(cls, answer: str) -> str:
        return validate_text(answer)


class Clarification(StartAnalysis, ClarificationAnswer):
    run_id: Annotated[str, Field(pattern=IdPattern)]


class ClarificationBatch(StartAnalysis):
    run_id: Annotated[str, Field(pattern=IdPattern)]
    clarifications: Annotated[list[ClarificationAnswer], Field(max_length=16)]


class AnalysisRun(BaseModel):
    id: str
    project_id: str
    parent_run_id: str | None
    clarification_count: int
    saved_clarifications: dict[str, str] = Field(default_factory=dict)
    status: Literal["queued", "analysis_running", "contradiction_detected", "analysis_completed",
                    "invalid_agent_output", "model_unavailable", "analysis_failed"]
    stage: Stage | None
    created_at: datetime
    result: Analysis | None = None
    message: str | None = None


def view(run_id: str, data: dict) -> AnalysisRun:
    message = MESSAGES.get(data["status"])
    if data["status"] == "model_unavailable":
        message = MODEL_FAILURE_MESSAGES.get(data.get("failure_reason"), message)
        if data.get("failure_reason") == "rate_limited" and data.get("provider_retry_at"):
            minutes = ceil((data["provider_retry_at"] - datetime.now(timezone.utc)).total_seconds() / 60)
            message = "The AI provider rate-limited this run. Your project and client answers are saved."
            if minutes > 0:
                unit = "minute" if minutes == 1 else "minutes"
                message += f" The provider requested about {minutes} more {unit} before retrying."
            else:
                message += " The provider’s suggested wait has passed. You can retry."
    result = Analysis.model_validate_json(data["result_json"]) if "result_json" in data else None
    if result and result.contradictions:
        result = result.model_copy(update={
            "contradictions": current_conflicts(
                result.contradictions, data.get("clarifications", []), data.get("known_conflicts"),
            ),
        })
    active = {item.id for item in result.contradictions} if result else set()
    return AnalysisRun(
        id=run_id, project_id=data["project_id"], status=data["status"], stage=data["stage"],
        created_at=data["created_at"], message=message,
        parent_run_id=data.get("parent_run_id"), clarification_count=len(data.get("clarifications", [])),
        saved_clarifications={
            item["conflict_id"]: item["text"] for item in data.get("clarifications", [])
            if item["conflict_id"] in active
        },
        result=result,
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
    owner_uid = projects.collaboration_owner(user.uid, payload.project_id)
    if projects.get(owner_uid, payload.project_id) is None:
        raise missing_project()
    return enqueue(request, owner_uid, payload.project_id, idempotency_key)


@router.post("/contradictions/resolve", status_code=202, response_model=AnalysisRun)
def clarify(payload: Clarification, request: Request, user: User, projects: Repository, idempotency_key: Key = None):
    owner_uid = projects.collaboration_owner(user.uid, payload.project_id)
    if projects.get(owner_uid, payload.project_id) is None:
        raise missing_project()
    return enqueue(request, owner_uid, payload.project_id, idempotency_key,
                   parent_id=payload.run_id, conflict_id=payload.conflict_id, answer=payload.answer)


@router.post("/contradictions/recheck", status_code=202, response_model=AnalysisRun)
def recheck(payload: ClarificationBatch, request: Request, user: User, projects: Repository, idempotency_key: Key = None):
    owner_uid = projects.collaboration_owner(user.uid, payload.project_id)
    if projects.get(owner_uid, payload.project_id) is None:
        raise missing_project()
    return enqueue(
        request, owner_uid, payload.project_id, idempotency_key, parent_id=payload.run_id,
        clarification_batch=[
            {"conflict_id": item.conflict_id, "text": item.answer} for item in payload.clarifications
        ],
    )


@router.get("/analysis-runs/latest/{project_id}", response_model=AnalysisRun | None)
def latest(project_id: RunId, request: Request, user: User, projects: Repository):
    owner_uid = projects.collaboration_owner(user.uid, project_id)
    if projects.get(owner_uid, project_id) is None:
        raise missing_project()
    current = request.app.state.analysis_runs.latest(owner_uid, project_id)
    return view(*current) if current else None


def accessible_run(request: Request, user, run_id: str):
    store = request.app.state.analysis_runs
    data = store.get(user.uid, run_id)
    if data is not None:
        return data
    record = store.runs.document(run_id).get(timeout=10).to_dict()
    if record is None:
        return None
    owner_uid = Projects(request.app.state.db).collaboration_owner(user.uid, record["project_id"])
    return record if record["owner_uid"] == owner_uid else None


@router.post("/analysis-runs/{run_id}/retry", status_code=202, response_model=AnalysisRun)
def retry(run_id: RunId, payload: Consent, request: Request, user: User, idempotency_key: Key = None):
    data = accessible_run(request, user, run_id)
    if data is None:
        raise missing_run()
    return enqueue(request, data["owner_uid"], data["project_id"], idempotency_key, parent_id=run_id)


@router.get("/analysis-runs/{run_id}", response_model=AnalysisRun)
def get_run(run_id: RunId, request: Request, user: User):
    data = accessible_run(request, user, run_id)
    if data is None:
        raise missing_run()
    return view(run_id, data)
