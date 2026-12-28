from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from app.ai.models import Analysis, Gap
from app.api.analysis import AnalysisRun, Consent, Key, RunId, enqueue, missing_project
from app.api.projects import IdPattern, Repository, User
from app.repositories.specifications import (
    SpecificationChanged, SpecificationNotReady, SpecificationStore, questions_by_id, reviewed_analysis,
)
from app.schemas import RequestModel, validate_text

router = APIRouter(prefix="/api/v1", tags=["specification"])
ItemId = Annotated[str, Field(min_length=1, max_length=160)]


class Revision(RequestModel):
    project_id: Annotated[str, Field(pattern=IdPattern)]
    run_id: Annotated[str, Field(pattern=IdPattern)]
    revision: Annotated[int, Field(ge=0)]


class Reanalysis(Revision, Consent):
    pass


class AnswerEdit(RequestModel):
    question_id: ItemId
    answer: Annotated[str | None, Field(max_length=4000)]

    @field_validator("answer")
    @classmethod
    def plain_answer(cls, value: str | None) -> str | None:
        return validate_text(value) if value is not None else None


class ResponseEdits(Revision):
    responses: Annotated[list[AnswerEdit], Field(min_length=1, max_length=40)]


class ChecklistEdit(Revision):
    deliverable_id: ItemId
    completed: bool


class ReviewEdit(Revision):
    recommendation_id: ItemId
    state: Literal["considered", "modified", "rejected"]
    modification: Annotated[str | None, Field(max_length=1200)] = None

    @field_validator("modification")
    @classmethod
    def plain_modification(cls, value: str | None) -> str | None:
        return validate_text(value) if value is not None else None


class ClientQuestion(BaseModel):
    question: Gap
    current: bool
    answer: str | None


class RecommendationReview(BaseModel):
    state: Literal["considered", "modified", "rejected"]
    modification: str | None


class Specification(BaseModel):
    run_id: str
    revision: int
    applied_response_count: int
    analysis: Analysis
    questions: list[ClientQuestion]
    completed: dict[str, bool]
    reviews: dict[str, RecommendationReview]


def access(request, projects, user, project_id, *, payload=None, mutate=None):
    owner_uid = projects.collaboration_owner(user.uid, project_id)
    if projects.get(owner_uid, project_id) is None:
        raise missing_project()
    store = SpecificationStore(request.app.state.db)
    try:
        run_id, analysis, draft = store.access(
            owner_uid, project_id,
            run_id=payload.run_id if payload else None,
            revision=payload.revision if payload else None,
            mutate=mutate,
        )
    except SpecificationNotReady:
        raise HTTPException(409, detail={"code": "specification_blocked", "message": "The current analysis must finish with no blocking contradictions."}) from None
    except SpecificationChanged:
        raise HTTPException(409, detail={"code": "specification_changed", "message": "The specification changed. Refresh it before saving again."}) from None
    current = {item.id for item in analysis.gaps}
    return Specification(
        run_id=run_id, revision=draft["revision"], applied_response_count=draft["applied_response_count"], analysis=analysis,
        questions=[
            ClientQuestion(question=question, current=key in current, answer=draft["answers"].get(key, {}).get("answer"))
            for key, question in questions_by_id(analysis, draft).items()
        ],
        completed={item.requirement_id: draft["completed"].get(item.requirement_id, item.completed)
                   for item in analysis.deliverables},
        reviews={item.id: draft["reviews"][item.id] for item in analysis.recommendations if item.id in draft["reviews"]},
    )


@router.get("/specification/{project_id}", response_model=Specification)
def get_spec(project_id: RunId, request: Request, user: User, projects: Repository):
    return access(request, projects, user, project_id)


@router.post("/client-responses", response_model=Specification)
def save_answers(payload: ResponseEdits, request: Request, user: User, projects: Repository):
    def edit(analysis, draft):
        questions = questions_by_id(analysis, draft)
        ids = {item.question_id for item in payload.responses}
        if len(ids) != len(payload.responses) or ids - questions.keys():
            raise HTTPException(422, detail={"code": "unknown_question", "message": "Select questions from the current specification."})
        for item in payload.responses:
            if item.answer is not None:
                draft["answers"][item.question_id] = {"question": questions[item.question_id], "answer": item.answer}
            else:
                draft["answers"].pop(item.question_id, None)
        if len(draft["answers"]) > 40:
            raise HTTPException(422, detail={"code": "response_limit", "message": "Save up to 40 responses per analysis."})

    return access(request, projects, user, payload.project_id, payload=payload, mutate=edit)


@router.post("/client-responses/reanalyze", status_code=202, response_model=AnalysisRun)
def reanalyze(payload: Reanalysis, request: Request, user: User, projects: Repository, idempotency_key: Key = None):
    owner_uid = projects.collaboration_owner(user.uid, payload.project_id)
    if projects.get(owner_uid, payload.project_id) is None:
        raise missing_project()
    return enqueue(request, owner_uid, payload.project_id, idempotency_key,
                   parent_id=payload.run_id, response_revision=payload.revision)


@router.patch("/specification/deliverables", response_model=Specification)
def deliverable(payload: ChecklistEdit, request: Request, user: User, projects: Repository):
    def edit(analysis, draft):
        if payload.deliverable_id not in {item.requirement_id for item in analysis.deliverables}:
            raise HTTPException(422, detail={"code": "unknown_deliverable", "message": "Select a deliverable from this analysis."})
        draft["completed"][payload.deliverable_id] = payload.completed

    return access(request, projects, user, payload.project_id, payload=payload, mutate=edit)


@router.patch("/specification/recommendations", response_model=Specification)
def recommendation(payload: ReviewEdit, request: Request, user: User, projects: Repository):
    def edit(analysis, draft):
        visible = reviewed_analysis(analysis, draft["reviews"])
        tip = next((item for item in visible.recommendations if item.id == payload.recommendation_id), None)
        if tip is None:
            raise HTTPException(422, detail={"code": "unknown_recommendation", "message": "Select a recommendation from this analysis."})
        if (payload.state == "modified") != (payload.modification is not None):
            raise HTTPException(422, detail={"code": "invalid_modification", "message": "Enter a modification when choosing Modify."})
        review = {"state": payload.state, "modification": payload.modification}
        if payload.state == "considered":
            gap = next((item for item in analysis.gaps if item.id == tip.requirement_id), None)
            if gap:
                review["accepted"] = {"gap": gap.model_dump(), "recommendation": tip.model_dump()}
            else:
                requirement = next(item for item in analysis.requirements if item.id == tip.requirement_id)
                review["accepted"] = {"requirement": requirement.model_dump(), "recommendation": tip.model_dump()}
        draft["reviews"][payload.recommendation_id] = review

    return access(request, projects, user, payload.project_id, payload=payload, mutate=edit)
