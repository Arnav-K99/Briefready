from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Short = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=800)]
Priority = Literal["high", "medium", "low"]
Kind = Literal["goal", "audience", "scope", "page", "functional", "non_functional", "deliverable",
               "constraint", "deadline", "responsibility", "acceptance", "interface", "assumption", "other"]
Category = Literal["functional", "scope", "deadline", "responsibility", "data_privacy",
                   "performance_availability"]
Stage = Literal["extractor", "skeptic", "gap_finder", "recommendation"]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Source(Contract):
    id: Short
    text: Annotated[str, Field(min_length=1, max_length=65536)]
    question: Note | None = None


class Quote(Contract):
    source_id: Short
    quote: Annotated[str, Field(min_length=1, max_length=1000)]


class Location(Quote):
    start: int
    end: int


class Feature(Contract):
    title: Short
    evidence: Quote


class Candidate(Contract):
    title: Short
    description: Note
    kind: Kind
    status: Literal["confirmed", "unclear"]
    criticality: Priority
    evidence: Quote
    sub_features: Annotated[list[Feature], Field(max_length=6)]


class Extraction(Contract):
    requirements: Annotated[list[Candidate], Field(max_length=32)]


class Requirement(Candidate):
    id: Short


class ReviewIssue(Contract):
    requirement_id: Short
    issue_type: Literal["ambiguity", "unsupported", "incomplete"]
    explanation: Note


class ConflictCandidate(Contract):
    category: Category
    first: Quote
    second: Quote
    requirement_ids: Annotated[list[Short], Field(max_length=6)]
    explanation: Note
    question: Note


class AffectedRequirement(Contract):
    id: Short
    title: Short


class ClarificationFollowUp(Contract):
    conflict_id: Short
    reason: Note
    question: Note


class Conflict(ConflictCandidate):
    id: Short
    affected_requirements: list[AffectedRequirement] = Field(default_factory=list)
    follow_up: ClarificationFollowUp | None = None


class Resolution(Contract):
    conflict_id: Short
    effective_requirement_id: Short
    evidence: Quote
    explanation: Note


class Review(Contract):
    issues: Annotated[list[ReviewIssue], Field(max_length=32)]
    contradictions: Annotated[list[ConflictCandidate], Field(max_length=12)]
    resolutions: Annotated[list[Resolution], Field(max_length=24)] = Field(default_factory=list)
    follow_ups: Annotated[list[ClarificationFollowUp], Field(max_length=24)] = Field(default_factory=list)


class GapCandidate(Contract):
    decision: Short
    kind: Kind
    status: Literal["missing", "unclear"]
    related_requirement_ids: Annotated[list[Short], Field(max_length=6)]
    priority: Priority
    question: Note
    reason: Note
    evidence: Quote | None

    @model_validator(mode="after")
    def check_evidence(self):
        if (self.status == "unclear") != (self.evidence is not None):
            raise ValueError("Only unclear gaps have evidence.")
        return self


class GapFollowUp(Contract):
    previous_question_id: Short
    previous_statement: Note
    answer: Quote


class Gap(GapCandidate):
    id: Short
    follow_up: GapFollowUp | None = None


class AnsweredDecision(Contract):
    question_id: Short
    requirement_id: Short


class SuggestedGap(GapCandidate):
    previous_question_id: Short | None = None
    remaining_detail: Short | None = None


class GapAnalysis(Contract):
    answered: Annotated[list[AnsweredDecision], Field(max_length=40)] = Field(default_factory=list)
    gaps: Annotated[list[SuggestedGap], Field(max_length=20)]


class RecommendationCandidate(Contract):
    requirement_id: Short
    title: Short
    explanation: Note
    reason: Note
    benefit: Note
    trade_offs: Note


class RecommendationSet(Contract):
    recommendations: Annotated[list[RecommendationCandidate], Field(max_length=32)]


class Recommendation(RecommendationCandidate):
    id: Short
    approval_state: Literal["proposed"] = "proposed"


class Deliverable(Contract):
    requirement_id: Short
    name: Short
    status: Literal["confirmed", "to_be_confirmed"]
    source: Quote | None
    completed: bool = False


class Analysis(Contract):
    requirements: list[Requirement]
    issues: list[ReviewIssue]
    contradictions: list[Conflict]
    gaps: list[Gap]
    recommendations: list[Recommendation]
    deliverables: list[Deliverable]
    evidence_locations: list[Location]
    resolutions: list[Resolution] = Field(default_factory=list)
