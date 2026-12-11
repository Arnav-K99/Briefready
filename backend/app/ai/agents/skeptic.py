import re

from ..models import AffectedRequirement, Conflict, ConflictCandidate, Quote, Requirement, Review, Source
from ..provider import Model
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


async def review(
    model: Model, sources: list[Source], requirements: list[Requirement],
    known_conflicts: list[Conflict], clarification_targets: dict[str, str],
):
    known = {item.id: item for item in known_conflicts}
    by_id = {item.id: item for item in requirements}
    latest_source = {conflict_id: source_id for source_id, conflict_id in clarification_targets.items()}
    source_text = {item.id: item.text for item in sources}

    def validate(output: Review) -> None:
        require_ids([item.requirement_id for item in output.issues], requirements)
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
    }, validate)
    flagged = {item.requirement_id for item in output.issues}
    reported = {pair(item) for item in output.contradictions}
    resolutions = []
    for item in output.resolutions:
        effective = by_id[item.effective_requirement_id]
        if (
            pair(known[item.conflict_id]) not in reported
            and effective.id not in flagged
            and effective.status == "confirmed"
            and effective.evidence.source_id == item.evidence.source_id
            and item.evidence.quote in effective.evidence.quote
            and not _UNDECIDED.search(source_text[item.evidence.source_id])
        ):
            resolutions.append(item)

    cleared = {item.conflict_id for item in resolutions}
    cleared_pairs = {pair(known[conflict_id]) for conflict_id in cleared}
    conflicts_by_pair = {
        pair(item): Conflict(
            id=stable_id("CON", *pair(item)),
            affected_requirements=[
                AffectedRequirement(id=ref, title=by_id[ref].title) for ref in item.requirement_ids
            ],
            **item.model_dump(),
        )
        for item in [*explicit_deadline_conflicts(sources, requirements), *output.contradictions]
        if pair(item) not in cleared_pairs
    }
    for item in known_conflicts:
        if item.id not in cleared:
            # Omission from an LLM response is insufficient evidence of resolution.
            conflicts_by_pair.setdefault(pair(item), item)

    conflicts = list(conflicts_by_pair.values())
    flagged.update(requirement_id for item in conflicts for requirement_id in item.requirement_ids)
    effective_ids = {item.effective_requirement_id for item in resolutions}
    superseded = {
        candidate.id for candidate in requirements if candidate.id not in effective_ids
        for conflict_id in cleared
        if any(overlaps(candidate.evidence, old, sources) for old in (known[conflict_id].first, known[conflict_id].second))
    }
    reviewed = [
        item.model_copy(update={"status": "unclear", "sub_features": []})
        if item.id in flagged else item for item in requirements if item.id not in superseded
    ]
    return reviewed, [item for item in output.issues if item.requirement_id not in superseded], conflicts, resolutions
