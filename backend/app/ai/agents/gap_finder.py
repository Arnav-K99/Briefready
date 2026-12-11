from ..models import Gap, GapAnalysis, Requirement, ReviewIssue, Source
from ..provider import Model
from ..validation import locate, require_ids, stable_id, unique
from .common import structured


async def find_gaps(model: Model, sources: list[Source], requirements: list[Requirement],
                    issues: list[ReviewIssue]) -> list[Gap]:
    def validate(output: GapAnalysis) -> None:
        unique((item.kind, item.decision.casefold()) for item in output.gaps)
        for item in output.gaps:
            require_ids(item.related_requirement_ids, requirements)
            if item.evidence:
                locate(item.evidence, sources)

    output = await structured(model, "gap_finder", GapAnalysis, {
        "sources": [source.model_dump() for source in sources],
        "requirements": [item.model_dump() for item in requirements],
        "issues": [item.model_dump() for item in issues],
    }, validate)
    gaps = [
        Gap(id=stable_id("GAP", item.kind, item.decision.casefold()), **item.model_dump())
        for item in output.gaps
    ]
    return sorted(gaps, key=lambda gap: ("high", "medium", "low").index(gap.priority))
