from ..models import Conflict, ConflictCandidate, Requirement, Review, Source
from ..provider import Model
from ..validation import InvalidAgentOutput, explicit_deadline_conflicts, locate, require_ids, stable_id, unique
from .common import structured


def pair(conflict: ConflictCandidate):
    return sorted((f"{ref.source_id}\0{ref.quote}" for ref in (conflict.first, conflict.second)))


async def review(model: Model, sources: list[Source], requirements: list[Requirement]):
    def validate(output: Review) -> None:
        require_ids([item.requirement_id for item in output.issues], requirements)
        unique(tuple(pair(item)) for item in output.contradictions)
        for item in output.contradictions:
            require_ids(item.requirement_ids, requirements)
            locate(item.first, sources)
            locate(item.second, sources)
            if item.first.quote == item.second.quote:
                raise InvalidAgentOutput("A contradiction requires two distinct statements.")

    output = await structured(model, "skeptic", Review, {
        "sources": [source.model_dump() for source in sources],
        "requirements": [item.model_dump() for item in requirements],
    }, validate)
    candidates = [*explicit_deadline_conflicts(sources, requirements), *output.contradictions]
    by_pair = {tuple(pair(item)): item for item in candidates}
    conflicts = [
        Conflict(id=stable_id("CON", *key), **item.model_dump())
        for key, item in by_pair.items()
    ]
    flagged = {item.requirement_id for item in output.issues}
    flagged.update(requirement_id for item in conflicts for requirement_id in item.requirement_ids)
    reviewed = [
        item.model_copy(update={"status": "unclear", "sub_features": []})
        if item.id in flagged else item for item in requirements
    ]
    return reviewed, output.issues, conflicts
