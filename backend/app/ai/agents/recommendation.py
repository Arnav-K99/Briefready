from ..models import Gap, Recommendation, RecommendationSet, Requirement
from ..provider import Model
from ..validation import InvalidAgentOutput, stable_id, unique
from .common import structured


async def recommend(model: Model, requirements: list[Requirement], gaps: list[Gap]) -> list[Recommendation]:
    targets = {item.id for item in requirements} | {item.id for item in gaps}

    def validate(output: RecommendationSet) -> None:
        if any(item.requirement_id not in targets for item in output.recommendations):
            raise InvalidAgentOutput("Use a supplied requirement or gap ID.")
        unique((item.requirement_id, item.title.casefold()) for item in output.recommendations)

    output = await structured(model, "recommendation", RecommendationSet, {
        "requirements": [item.model_dump() for item in requirements],
        "gaps": [item.model_dump() for item in gaps],
    }, validate)
    recommendations = [
        Recommendation(
            id=stable_id("REC", item.requirement_id, item.title.casefold()),
            **item.model_dump(),
        )
        for item in output.recommendations
    ]
    return cover_open_decisions(requirements, gaps, recommendations)


def cover_open_decisions(
    requirements: list[Requirement], gaps: list[Gap], recommendations: list[Recommendation],
) -> list[Recommendation]:
    recommendations = list(recommendations)
    covered = {item.requirement_id for item in recommendations}
    open_targets = {item.id: item.decision for item in gaps}
    open_targets.update({
        item.id: item.title for item in requirements if item.status == "unclear"
        and not any(item.id in gap.related_requirement_ids for gap in gaps)
    })
    for target, title in open_targets.items():
        if target in covered:
            continue
        recommendations.append(Recommendation(
            id=stable_id("REC", target, "defer"),
            requirement_id=target,
            title="Defer this decision",
            explanation=f"Defer the decision on {title} and omit the unresolved detail from the current scope.",
            reason="The available information does not establish a concrete choice.",
            benefit="The agreed work can proceed while the decision is deferred.",
            trade_offs="The deferred detail may need a separate decision and scope update later.",
        ))
    return recommendations
