import re

from ..models import Gap, GapAnalysis, GapFollowUp, Quote, Requirement, ReviewIssue, Source
from ..provider import Model
from ..validation import InvalidAgentOutput, require_ids, restore_exact_quote, stable_id, unique
from .common import structured


_DELEGATED = re.compile(
    r"(?:free to (?:the )?developer(?:[’']s)? choice|(?:the )?(?:developer|designer|freelancer)(?:[’']s)? choice|"
    r"(?:the )?(?:developer|designer|freelancer) (?:can|may|will) (?:choose|decide)|"
    r"(?:up to|left to) (?:the )?(?:developer|designer|freelancer))",
    re.IGNORECASE,
)


_INITIAL_REVIEW_MINIMUM = 7
_INITIAL_DECISIONS = (
    ("functional", "Primary user action", "What should a user be able to do from start to finish?",
     "Identifies the essential behavior the project must support."),
    ("acceptance", "Definition of done", "How will the client verify that the main workflow is complete?",
     "Gives the team a concrete way to validate delivery."),
    ("responsibility", "Content and materials", "What content or materials are needed, and who will supply them?",
     "Clarifies the inputs the team needs to complete the requested work."),
    ("deliverable", "Project handoff", "What should the client receive at handoff?",
     "Clarifies which outputs the team is expected to deliver."),
    ("deadline", "Launch timing", "Is there a launch date or milestone the team needs to meet?",
     "Clarifies whether delivery is tied to a specific date."),
    ("constraint", "Project constraints", "Are there any existing tools, platforms, or constraints the work must fit?",
     "Surfaces constraints that could affect how the requested work is delivered."),
    ("non_functional", "Usage requirements", "Are there accessibility, device, or performance needs the project must meet?",
     "Clarifies how the project must work for its intended users."),
)


def fill_initial_review(requirements: list[Requirement], gaps: list[Gap]) -> list[Gap]:
    count = len(requirements) + len(gaps)
    if count >= _INITIAL_REVIEW_MINIMUM:
        return gaps

    covered = {item.kind for item in [*requirements, *gaps]}
    additions = []
    for kind, decision, question, reason in _INITIAL_DECISIONS:
        if kind in covered:
            continue
        additions.append(Gap(
            id=stable_id("GAP", kind, decision.casefold()), kind=kind, decision=decision,
            status="missing", related_requirement_ids=[], priority="medium",
            question=question, reason=reason, evidence=None,
        ))
        if count + len(additions) == _INITIAL_REVIEW_MINIMUM:
            break
    return [*gaps, *additions]


def delegated_decisions(sources: list[Source], answered_questions: dict[str, Gap]) -> dict[str, Requirement]:
    decisions = {}
    for source in sources:
        question = answered_questions.get(source.id)
        if question and _DELEGATED.fullmatch(source.text.strip().rstrip(".!")):
            decisions[question.id] = Requirement(
                id=stable_id("RQ", "delegated", source.id), title=question.decision,
                description="The client delegated this decision.", kind="responsibility",
                status="confirmed", criticality=question.priority, sub_features=[],
                evidence={"source_id": source.id, "quote": source.text.strip()},
            )
    return decisions


async def find_gaps(model: Model, sources: list[Source], requirements: list[Requirement],
                    issues: list[ReviewIssue], answered_questions: dict[str, Gap], closed_questions: set[str],
                    *, previous_gaps: list[Gap] | None = None, new_source_ids: set[str] | None = None) -> list[Gap]:
    prior = {question.id: (source_id, question) for source_id, question in answered_questions.items()}
    previous = {question.id: question for question in previous_gaps or []}
    new_source_ids = new_source_ids or set()
    confirmed_sources = {item.id: item.evidence.source_id for item in requirements if item.status == "confirmed"}
    incorporated = {key for key, (source_id, _) in prior.items() if source_id in confirmed_sources.values()}

    def validate(output: GapAnalysis) -> None:
        supported = []
        for item in output.gaps:
            require_ids(item.related_requirement_ids, requirements)
            if item.evidence:
                try:
                    restore_exact_quote(item.evidence, sources)
                except InvalidAgentOutput:
                    # An unverified optional gap must not suppress a valid specification.
                    continue
            supported.append(item)
        unique((item.kind, item.decision.casefold()) for item in supported)
        output.gaps = supported

    output = await structured(model, "gap_finder", GapAnalysis, {
        "sources": [source.model_dump() for source in sources],
        "requirements": [item.model_dump() for item in requirements],
        "issues": [item.model_dump() for item in issues],
        "previous_open_questions": [question.model_dump() for question in previous.values()],
        "new_source_ids": sorted(new_source_ids),
        "initial_analysis": previous_gaps is None,
        "prior_questions_with_answers": [
            {"question_id": question.id, "question": question.question, "decision": question.decision,
             "answer_source_id": source_id, "already_resolved": question.id in closed_questions}
            for source_id, question in answered_questions.items()
        ],
    }, validate)
    resolved = closed_questions | {
        item.question_id for item in output.answered
        if item.question_id in prior and confirmed_sources.get(item.requirement_id) == prior[item.question_id][0]
    }
    for key in list(resolved):
        while key in prior and (context := prior[key][1].follow_up):
            key = context.previous_question_id
            if key in resolved:
                break
            resolved.add(key)
    known_questions = previous | {key: question for key, (_, question) in prior.items()}
    by_wording = {normalized(question.question): key for key, question in known_questions.items()}
    by_decision = {(question.kind, normalized(question.decision)): key for key, question in known_questions.items()}
    decision_ids: dict[str, set[str]] = {}
    for key, question in known_questions.items():
        decision_ids.setdefault(normalized(question.decision), set()).add(key)
    required_kinds = {"audience", "scope"}
    required_ids = {question.kind: key for key, question in known_questions.items()
                    if question.kind in required_kinds and not question.follow_up}
    requirement_sources = {item.id: item.evidence.source_id for item in requirements}
    source_text = {source.id: source.text for source in sources}
    existing_followups = {
        item.follow_up.previous_question_id: item for item in previous.values() if item.follow_up
    }

    def follow_up(question: Gap, candidate: Gap, source_id: str) -> Gap:
        reply = Quote(source_id=source_id, quote=source_text[source_id].strip()[:1000])
        previous_statement = (
            question.follow_up.answer.quote if question.follow_up
            else question.evidence.quote if question.evidence else question.question
        )
        return candidate.model_copy(update={
            "id": stable_id("GAP", "follow-up", question.id, source_id),
            "status": "unclear", "evidence": reply,
            "follow_up": GapFollowUp(
                previous_question_id=question.id, previous_statement=previous_statement[:800], answer=reply,
            ),
        })

    gaps: list[Gap] = []
    present: set[str] = set()
    wording: set[str] = set()
    followed_up: set[str] = set()
    for item in output.gaps:
        decision = normalized(item.decision)
        matches = decision_ids.get(decision, set())
        key = (
            item.previous_question_id if item.previous_question_id in known_questions
            else by_wording.get(normalized(item.question)) or by_decision.get((item.kind, decision))
            or (next(iter(matches)) if len(matches) == 1 else None) or required_ids.get(item.kind)
        )
        gap_id = key or stable_id("GAP", item.kind, item.decision.casefold())
        if key in existing_followups and key in prior and prior[key][0] not in new_source_ids:
            continue
        question_wording = normalized(item.question)
        if gap_id in resolved or (key in previous and previous[key].follow_up
                                  and previous[key].follow_up.previous_question_id in resolved):
            continue
        if previous_gaps is not None and key not in previous:
            linked_sources = {requirement_sources[ref] for ref in item.related_requirement_ids}
            if item.evidence:
                linked_sources.add(item.evidence.source_id)
            if key in prior:
                linked_sources.add(prior[key][0])
            if not (linked_sources & new_source_ids):
                continue
        if key in incorporated:
            if (
                not item.remaining_detail or key in followed_up
                or question_wording == normalized(prior[key][1].question)
                or (previous_gaps is not None and prior[key][0] not in new_source_ids)
            ):
                continue
        if key in followed_up or question_wording in wording:
            continue
        gap = Gap(id=gap_id, **item.model_dump(exclude={"previous_question_id", "remaining_detail"}))
        if key in prior:
            source_id, original = prior[key]
            gap = follow_up(original, gap, source_id)
            followed_up.add(key)
        elif key in previous and previous[key].follow_up and previous[key].follow_up.answer.source_id in source_text:
            gap = gap.model_copy(update={
                "follow_up": previous[key].follow_up, "status": "unclear", "evidence": previous[key].follow_up.answer,
            })
        if gap.id in present:
            continue
        gaps.append(gap)
        present.add(gap.id)
        wording.add(question_wording)
    active_sources = {source.id for source in sources}
    requirement_ids = {item.id for item in requirements}
    for question_id, (source_id, question) in prior.items():
        if question_id in resolved or question_id in incorporated or question_id in followed_up:
            continue
        if question_id in existing_followups and existing_followups[question_id].follow_up.answer.source_id == source_id:
            continue
        if previous_gaps is not None and question_id not in previous and prior[question_id][0] not in new_source_ids:
            continue
        if question.evidence and question.evidence.source_id not in active_sources:
            continue
        gaps.append(follow_up(question, question.model_copy(update={
            "related_requirement_ids": [ref for ref in question.related_requirement_ids if ref in requirement_ids],
        }), source_id))
        wording.add(normalized(question.question))
    for gap in existing_followups.values():
        context = gap.follow_up
        if (
            gap.id not in present and gap.id not in prior and context.previous_question_id not in resolved
            and context.previous_question_id not in followed_up and context.answer.source_id in active_sources
        ):
            gaps.append(gap.model_copy(update={
                "related_requirement_ids": [ref for ref in gap.related_requirement_ids if ref in requirement_ids],
            }))
    required_topics = (
        ("audience", "Target Audience", "Who is the intended audience for this project?",
         "The client needs to identify who will use the project."),
        ("scope", "Project Scope", "What is in scope for this project, and what should be left out?",
         "The client needs to define the boundaries of the requested work."),
    )
    confirmed_kinds = {item.kind for item in requirements if item.status == "confirmed"}
    for kind, decision, question, reason in required_topics:
        if (kind in confirmed_kinds or required_ids.get(kind) in resolved
                or any(gap.kind == kind for gap in gaps)):
            continue
        gap_id = required_ids.get(kind) or stable_id("GAP", kind, decision.casefold())
        if gap_id in resolved:
            continue
        candidate = Gap(id=gap_id, kind=kind, decision=decision, status="missing",
                        related_requirement_ids=[], priority="high", question=question,
                        reason=reason, evidence=None)
        if gap_id in prior:
            source_id, original = prior[gap_id]
            candidate = follow_up(original, candidate, source_id)
        gaps.append(candidate)
    if previous_gaps is not None:
        scope_changed = any(
            item.status == "confirmed" and item.kind == "scope" and item.evidence.source_id in new_source_ids
            for item in requirements
        )
        if not scope_changed:
            visible = {item.id for item in gaps}
            visible.update(item.follow_up.previous_question_id for item in gaps if item.follow_up)
            for gap in previous.values():
                if (gap.id in visible or gap.id in resolved or gap.id in prior or gap.follow_up
                        or (gap.kind in required_kinds and gap.kind in confirmed_kinds)
                        or (gap.evidence and gap.evidence.source_id not in active_sources)):
                    continue
                gaps.append(gap.model_copy(update={
                    "related_requirement_ids": [ref for ref in gap.related_requirement_ids if ref in requirement_ids],
                }))
    if previous_gaps is None:
        gaps = fill_initial_review(requirements, gaps)
    return sorted(gaps, key=lambda gap: ("high", "medium", "low").index(gap.priority))


def normalized(question: str) -> str:
    return " ".join(question.casefold().strip().rstrip("?.!").split())
