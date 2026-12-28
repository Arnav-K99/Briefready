from datetime import datetime, timedelta, timezone
from hashlib import sha256
from secrets import token_urlsafe
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, Request, Response
from pydantic import AwareDatetime, Field

from app.api.analysis import ClarificationAnswer, ClarificationBatch, RunId, recheck, view
from app.api.projects import Repository, User
from app.api.specification import AnswerEdit, Reanalysis, ResponseEdits, get_spec, reanalyze, save_answers
from app.schemas import Identity, RequestModel

router = APIRouter(prefix="/api/v1/client-links", tags=["client links"])
LinkToken = Annotated[str, Header(alias="Authorization", pattern=r"^Bearer [\w-]{43}$")]


class LinkOptions(RequestModel):
    expires_at: AwareDatetime | None = Field(default=None, strict=False)
    days: Annotated[int, Field(ge=3, le=5)] = 3


class ClientAnswers(RequestModel):
    run_id: RunId
    revision: Annotated[int, Field(ge=0)] = 0
    responses: Annotated[list[AnswerEdit], Field(max_length=40)] = Field(default_factory=list)
    clarifications: Annotated[list[ClarificationAnswer], Field(max_length=16)] = Field(default_factory=list)
    allow_external_processing: bool = False


def link_id(token: str) -> str:
    return sha256(token.encode()).hexdigest()


@router.post("/project/{project_id}", status_code=201)
def create_link(
    project_id: RunId, options: LinkOptions, request: Request, user: User, projects: Repository,
):
    owner_uid = projects.collaboration_owner(user.uid, project_id)
    if projects.get(owner_uid, project_id) is None:
        raise HTTPException(404, detail={"message": "Project not found."})
    token = token_urlsafe(32)
    now = datetime.now(timezone.utc)
    expiry = options.expires_at or now + timedelta(days=options.days)
    if expiry <= now:
        raise HTTPException(422, detail={"message": "Choose an end date in the future."})
    request.app.state.db.collection("client_links").document(link_id(token)).create({
        "project_id": project_id, "owner_uid": owner_uid, "expires_at": expiry,
    })
    return {"token": token, "expires_at": expiry}


def context(auth: str, request: Request, projects: Repository):
    data = request.app.state.db.collection("client_links").document(link_id(auth[7:])).get().to_dict()
    if data is None or data["expires_at"] <= datetime.now(timezone.utc):
        raise HTTPException(404, detail={"message": "This client link is invalid or has expired."})
    user = Identity(uid=data["owner_uid"])
    project = projects.get(user.uid, data["project_id"])
    if project is None:
        raise HTTPException(404, detail={"message": "This project is unavailable."})
    latest = request.app.state.analysis_runs.latest(user.uid, project.id)
    if latest is None:
        raise HTTPException(409, detail={"message": "The project has no analysis yet."})
    return user, project, view(*latest)


@router.get("/answers")
def read_link(response: Response, request: Request, projects: Repository, auth: LinkToken):
    response.headers["Cache-Control"] = "no-store"
    user, project, run = context(auth, request, projects)
    link = request.app.state.db.collection("client_links").document(link_id(auth[7:])).get().to_dict() or {}
    receipt = link.get("receipt")
    if receipt:
        return {"title": project.title, "run_id": run.id, "revision": 0,
                "questions": [], "conflicts": [], "receipt": receipt}
    questions, conflicts, revision = [], [], 0
    if run.status == "analysis_completed":
        spec = get_spec(project.id, request, user, projects)
        revision = spec.revision
        suggestions = {tip.requirement_id: tip.model_dump(include={"title", "explanation", "reason", "benefit", "trade_offs"}) for tip in spec.analysis.recommendations}
        questions = [{"id": item.question.id, "prompt": item.question.question,
                      "answer": item.answer or "", "suggestion": suggestions.get(item.question.id)}
                     for item in spec.questions if item.current]
    elif run.status == "contradiction_detected" and run.result:
        conflicts = [{"id": item.id, "prompt": item.question,
                      "answer": run.saved_clarifications.get(item.id, ""),
                      "statements": [item.first.quote, item.second.quote]}
                     for item in run.result.contradictions]
    return {"title": project.title, "run_id": run.id, "revision": revision,
            "questions": questions, "conflicts": conflicts}


@router.post("/answers")
def write_link(payload: ClientAnswers, request: Request, projects: Repository, auth: LinkToken):
    user, project, run = context(auth, request, projects)
    if run.id != payload.run_id:
        raise HTTPException(409, detail={"message": "The project changed. Reopen the link to load the current questions."})
    link = request.app.state.db.collection("client_links").document(link_id(auth[7:]))
    queued = True
    if run.status == "analysis_completed" and payload.responses and not payload.clarifications:
        spec = get_spec(project.id, request, user, projects)
        if any(item.question_id not in {entry.question.id for entry in spec.questions if entry.current}
               for item in payload.responses):
            raise HTTPException(422, detail={"message": "Answer only current questions."})
        if not payload.allow_external_processing:
            raise HTTPException(422, detail={"message": "Confirm external processing to submit answers."})
        saved = save_answers(ResponseEdits(project_id=project.id, run_id=run.id, revision=payload.revision,
                                          responses=payload.responses), request, user, projects)
        submitted_ids = {item.question_id for item in payload.responses}
        answers = [{"id": item.question.id, "prompt": item.question.question, "answer": item.answer}
                   for item in saved.questions if item.question.id in submitted_ids and item.answer]
        try:
            reanalyze(Reanalysis(project_id=project.id, run_id=run.id, revision=saved.revision,
                                 allow_external_processing=True), request, user, projects,
                      idempotency_key=None)
        except HTTPException as error:
            if error.status_code not in {409, 429, 503}:
                raise
            queued = False
    elif run.status == "contradiction_detected" and payload.clarifications and not payload.responses:
        if not payload.allow_external_processing:
            raise HTTPException(422, detail={"message": "Confirm external processing to submit clarifications."})
        prompts = {item.id: item.question for item in run.result.contradictions} if run.result else {}
        answers = [{"id": item.conflict_id, "prompt": prompts[item.conflict_id], "answer": item.answer}
                   for item in payload.clarifications if item.conflict_id in prompts]
        recheck(ClarificationBatch(project_id=project.id, run_id=run.id, allow_external_processing=True,
                                   clarifications=payload.clarifications), request, user, projects)
    else:
        raise HTTPException(422, detail={"message": "Enter an answer to a current question."})
    receipt = {"answers": answers, "analysis_queued": queued}
    link.update({"receipt": receipt})
    return receipt
