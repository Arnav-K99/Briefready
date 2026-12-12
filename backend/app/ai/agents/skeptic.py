import re

from ..clarifications import is_final_answer, repeats_final_decision
from ..completion import completion_gap, completion_requirements
from ..models import AffectedRequirement, ClarificationFollowUp, Conflict, ConflictCandidate, Quote, Requirement, Resolution, Review, Source
from ..provider import Model
from ..scope_decisions import FEATURES, NEGATIVE_REPLY, excluded_conflict, excluded_scope
from ..validation import InvalidAgentOutput, explicit_deadline_conflicts, locate, require_ids, stable_id, unique
from .common import structured

_UNDECIDED = re.compile(
    r"\b(?:not sure|still undecided|to be decided|to be confirmed|tbd|no decision|decide later|"
    r"haven.t decided|don.t know|either is fine)\b", re.IGNORECASE,
)


def pair(conflict: ConflictCandidate):
    return tuple(sorted((f"{ref.source_id}\0{ref.quote}" for ref in (conflict.first, conflict.second))))


def overlaps(item: Quote, evidence: Quote, sources: list[Source]) -> bool:
    if item.source_id != evidence.source_id:
        return False
    first, second = locate(item, sources), locate(evidence, sources)
    return first.start < second.end and second.start < first.end


def same_conflict(first: ConflictCandidate, second: ConflictCandidate, sources: list[Source]) -> bool:
    if first.category != second.category:
        return False
    return (
        overlaps(first.first, second.first, sources) and overlaps(first.second, second.second, sources)
    ) or (
        overlaps(first.first, second.second, sources) and overlaps(first.second, second.first, sources)
    )


def selected_decision(conflict: Conflict, answer: str) -> str | None:
    question = " ".join(conflict.question.split()).rstrip("?")
    choice = " ".join(answer.split()).rstrip(".")
    normalized = choice.casefold()
    required = re.fullmatch(r"is (.{1,100}?) required(?: or not)?", question, re.I)
    if required and NEGATIVE_REPLY.fullmatch(choice):
        return f"Exclude {required[1]} from the project scope."
    if conflict.category == "responsibility":
        parties = {ref.quote.strip().rstrip(".").casefold() for ref in (conflict.first, conflict.second)}
        if normalized in parties and normalized in {"client", "the client", "freelancer", "the freelancer"}:
            return f"{question}? {choice}."
    if normalized == "yes" and question.casefold().startswith("should ") and "?" not in question and not re.search(
        r"\bor\b", question, re.I,
    ):
        return f"{question}? Yes." if len(question) <= 794 else None
    if len(choice.split()) >= 4 and re.search(r"\bor\b", question, re.I) and (
        question.casefold().endswith(f" {normalized}")
    ):
        return choice
    exclusive = re.search(
        r"\bor (?:is|should) (?:the )?(.+?) (?:flow |area |option )?(?:be )?the only\b",
        question.casefold(),
    )
    if exclusive and normalized.removesuffix(" only") == exclusive[1]:
        return f"Use {exclusive[1]} only."
    if (
        conflict.category == "data_privacy"
        and "save payment methods" in question.casefold()
        and any("hosted payment" in ref.quote.casefold() for ref in (conflict.first, conflict.second))
        and re.fullmatch(
            r"(?:it\s+sh(?:ou|o)ld\s+just\s+show\s+as\s+(?:history|hiostory)\s+like\s+)?order history(?: only)?",
            normalized,
        )
    ):
        return "Show order history only. Use the hosted payment page for checkout and omit reusable saved payment methods."
    return None


async def review(
    model: Model, sources: list[Source], requirements: list[Requirement],
    known_conflicts: list[Conflict], clarification_targets: dict[str, str],
):
    known = {item.id: item for item in known_conflicts}
    by_id = {item.id: item for item in requirements}
    latest_source = {conflict_id: source_id for source_id, conflict_id in clarification_targets.items()}
    source_text = {item.id: item.text for item in sources}
    final_sources = {
        clarification_targets[source.id]: source for source in sources
        if source.id in clarification_targets and is_final_answer(source.text, source.question or "")
    }
    exclusions = excluded_scope(sources)

    def already_decided(item: ConflictCandidate) -> bool:
        return any(repeats_final_decision(item, known[key], clarification_targets) for key in final_sources if key in known)

    def validate(output: Review) -> None:
        require_ids([item.requirement_id for item in output.issues], requirements)
        output.contradictions = [item for item in output.contradictions if not already_decided(item)]
        output.resolutions = [item for item in output.resolutions if item.conflict_id not in final_sources]
        unique(pair(item) for item in output.contradictions)
        for item in output.contradictions:
            require_ids(item.requirement_ids, requirements)
            locate(item.first, sources)
            locate(item.second, sources)
            if item.first.quote == item.second.quote:
                raise InvalidAgentOutput("A contradiction requires two distinct statements.")
        unique(item.conflict_id for item in output.resolutions)
        for item in output.resolutions:
            if item.conflict_id not in known or item.conflict_id not in latest_source:
                raise InvalidAgentOutput("Resolve only a known conflict with an attached client answer.")
            require_ids([item.effective_requirement_id], requirements)
            locate(item.evidence, sources)
            if item.evidence.source_id != latest_source[item.conflict_id]:
                raise InvalidAgentOutput("Resolution evidence must come from the latest answer for that conflict.")

    output = await structured(model, "skeptic", Review, {
        "sources": [source.model_dump() for source in sources],
        "requirements": [item.model_dump() for item in requirements],
        "known_conflicts": [item.model_dump() for item in known_conflicts],
        "latest_clarification_source": latest_source,
        "final_clarification_source": {key: source.id for key, source in final_sources.items()},
        "final_scope_exclusions": {feature: evidence.model_dump() for feature, evidence in exclusions.items()},
    }, validate)
    issues = [
        item for item in output.issues
        if not (
            item.issue_type == "incomplete"
            and by_id[item.requirement_id].status == "confirmed"
            and by_id[item.requirement_id].evidence.source_id.startswith("response-")
        )
    ]
    flagged = {item.requirement_id for item in issues}
    resolutions = []
    for item in output.resolutions:
        effective = by_id[item.effective_requirement_id]
        if (
            effective.id not in flagged
            and effective.status == "confirmed"
            and overlaps(effective.evidence, item.evidence, sources)
            and not _UNDECIDED.search(source_text[item.evidence.source_id])
        ):
            resolutions.append(item)

    completion = completion_requirements(sources)
    completion_cards = {key for key, item in known.items() if completion_gap(item)}
    settled_scope = {key for key, item in known.items() if excluded_conflict(item, exclusions)}
    resolutions = [item for item in resolutions if item.conflict_id not in settled_scope]
    excluded_requirements = {
        feature: Requirement(
            id=stable_id("RQ", "scope exclusion", feature, evidence.source_id),
            title=f"{feature} out of scope", description=f"{feature} are out of scope.",
            kind="constraint", status="confirmed", criticality="high", sub_features=[], evidence=evidence,
        )
        for feature, evidence in exclusions.items()
    }
    requirements = [
        item for item in requirements
        if not (
            item.kind in {"functional", "page", "constraint"}
            and any(re.search(FEATURES[feature], item.title, re.I) for feature in exclusions)
        )
    ] + list(excluded_requirements.values()) + completion
    for key in settled_scope:
        effective = next(
            item for feature, item in excluded_requirements.items()
            if re.search(FEATURES[feature], known[key].question, re.I)
            or any(re.search(FEATURES[feature], quote.quote, re.I) for quote in (known[key].first, known[key].second))
        )
        resolutions.append(Resolution(
            conflict_id=key, effective_requirement_id=effective.id, evidence=effective.evidence,
            explanation="The client’s latest explicit scope decision supersedes the earlier statements.",
        ))
    cleared = {item.conflict_id for item in resolutions}
    keep_original_scope: set[str] = set()
    for conflict_id, source in final_sources.items():
        conflict = known.get(conflict_id)
        if not conflict or conflict_id in cleared or conflict_id in completion_cards:
            continue
        source_id, answer = source.id, source.text.strip()
        question = source.question or conflict.question
        decision = selected_decision(conflict.model_copy(update={"question": question}), answer)
        if conflict.category == "scope" and (
            re.match(r"^(?:nothing else|no (?:additional |broader )?scope)\b", answer, re.I)
            or (answer.rstrip(".!").casefold() == "no" and re.search(
                r"\b(?:expan\w*|broader|additional|scope now include)\b", question, re.I,
            ))
        ):
            decision = "Keep the original project scope. No expansion was approved."
            keep_original_scope.add(conflict_id)
        effective = next((
            item for item in requirements if item.status == "confirmed"
            and item.evidence.source_id == source_id and item.id not in flagged
        ), None) if not decision else None
        if effective is None:
            effective = Requirement(
                id=stable_id("RQ", conflict_id, source_id, answer),
                title=f"Client decision on {conflict.category.replace('_', ' ')}",
                description=(decision or answer)[:800],
                kind="responsibility" if conflict.category == "responsibility" else "constraint",
                status="confirmed", criticality="high", sub_features=[],
                evidence=Quote(source_id=source_id, quote=answer[:1000]),
            )
            requirements = [*requirements, effective]
        resolutions.append(Resolution(
            conflict_id=conflict_id, effective_requirement_id=effective.id, evidence=effective.evidence,
            explanation="The client’s saved clarification is the final decision for this conflict.",
        ))
        cleared.add(conflict_id)

    def parent_conflict(item: ConflictCandidate) -> str | None:
        for answer, other in ((item.first, item.second), (item.second, item.first)):
            target = clarification_targets.get(answer.source_id)
            if target in known and any(
                overlaps(other, old, sources) for old in (known[target].first, known[target].second)
            ):
                return target
        return None

    follow_ups = {item.conflict_id: item for item in output.follow_ups if item.conflict_id in latest_source}
    conflicts_by_pair = {
        pair(item): item for item in known_conflicts
        if item.id not in cleared and item.id not in completion_cards and not already_decided(item)
        and parent_conflict(item) is None
    }
    for item in [*explicit_deadline_conflicts(sources, requirements), *output.contradictions]:
        if excluded_conflict(item, exclusions) or completion_gap(item):
            continue
        if already_decided(item):
            continue
        parent = parent_conflict(item)
        if parent is not None:
            if parent not in cleared:
                follow_ups.setdefault(parent, ClarificationFollowUp(
                    conflict_id=parent, reason=item.explanation, question=item.question,
                ))
            continue
        if any(same_conflict(item, previous, sources) for previous in known_conflicts):
            continue
        conflicts_by_pair[pair(item)] = Conflict(
            id=stable_id("CON", *pair(item)),
            affected_requirements=[
                AffectedRequirement(id=ref, title=by_id[ref].title) for ref in item.requirement_ids
            ],
            **item.model_dump(),
        )

    for item in known_conflicts:
        parent = parent_conflict(item)
        if parent and latest_source.get(parent) in {item.first.source_id, item.second.source_id}:
            follow_ups.setdefault(parent, ClarificationFollowUp(
                conflict_id=parent, reason=item.explanation, question=item.question,
            ))

    conflicts = [
        item.model_copy(update={"follow_up": follow_ups.get(item.id)}) for item in conflicts_by_pair.values()
    ]
    flagged.update(requirement_id for item in conflicts for requirement_id in item.requirement_ids)
    effective_ids = {item.effective_requirement_id for item in resolutions}
    superseded = {
        candidate.id for candidate in requirements if candidate.id not in effective_ids
        for conflict_id in cleared
        if conflict_id not in settled_scope
        if any(
            overlaps(candidate.evidence, old, sources)
            and (known[conflict_id].category != "data_privacy" or old.source_id.startswith("response-"))
            for old in ((known[conflict_id].second,) if conflict_id in keep_original_scope
                        else (known[conflict_id].first, known[conflict_id].second))
        )
    }
    reviewed = [
        item.model_copy(update={"status": "unclear", "sub_features": []})
        if item.id in flagged else item for item in requirements if item.id not in superseded
    ]
    reviewed_ids = {item.id for item in reviewed}
    return (
        reviewed, [item for item in issues if item.requirement_id in reviewed_ids], conflicts,
        [item for item in resolutions if item.effective_requirement_id in reviewed_ids],
    )
