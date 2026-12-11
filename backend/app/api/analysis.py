from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Header, HTTPException, Path, Request
from pydantic import BaseModel, Field, field_validator

from app.ai.models import Analysis, Stage
from app.api.projects import IdPattern, Repository, User
from app.repositories.analysis_runs import AnalysisRateLimited
from app.schemas import RequestModel

router = APIRouter(prefix="/api/v1", tags=["analysis"])

MESSAGES = {
    "invalid_agent_output": "The analysis could not be validated. Try again.",
    "model_unavailable": "NVIDIA inference is temporarily unavailable. Try again later.",
    "analysis_failed": "The analysis could not be completed. Try again.",
}


class StartAnalysis(RequestModel):
    project_id: Annotated[str, Field(pattern=IdPattern)]
    allow_external_processing: bool

    @field_validator("allow_external_processing")
    @classmethod
    def requires_consent(cls, value: bool) -> bool:
        if not value:
            raise ValueError("External processing consent is required.")
        return value


class AnalysisRun(BaseModel):
    id: str
    project_id: str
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
        result=Analysis.model_validate_json(data["result_json"]) if "result_json" in data else None,
    )


@router.post("/analyze", status_code=202, response_model=AnalysisRun)
def start(
    payload: StartAnalysis, request: Request, user: User, projects: Repository,
    idempotency_key: Annotated[str | None, Header(pattern=IdPattern)] = None,
):
    if projects.get(user.uid, payload.project_id) is None:
        raise HTTPException(404, detail={"code": "project_not_found", "message": "This project could not be found."})
    worker = request.app.state.analysis_worker
    if worker is None:
        raise HTTPException(503, detail={"code": "model_unavailable", "message": MESSAGES["model_unavailable"]})
    try:
        run_id, data = worker.store.create(user.uid, payload.project_id, idempotency_key)
    except AnalysisRateLimited:
        raise HTTPException(
            429, detail={"code": "analysis_rate_limited", "message": "Wait 10 seconds before starting another analysis."},
            headers={"Retry-After": "10"},
        ) from None
    return view(run_id, data)


@router.get("/analysis-runs/{run_id}", response_model=AnalysisRun)
def get_run(run_id: Annotated[str, Path(pattern=IdPattern)], request: Request, user: User):
    data = request.app.state.analysis_runs.get(user.uid, run_id)
    if data is None:
        raise HTTPException(404, detail={"code": "run_not_found", "message": "This analysis could not be found."})
    return view(run_id, data)
