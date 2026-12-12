import re

from ..models import Gap, Recommendation, RecommendationSet, Requirement
from ..provider import Model
from ..validation import InvalidAgentOutput, stable_id, unique
from .common import structured


_STARTING_POINTS = (
    (r"\b(?:payment|checkout)\b", "Use hosted checkout",
     "Use a single hosted checkout provider for the first release. The owner can choose the provider based on location and available payment methods.",
     "Keeps payment details with the provider.", "Requires a provider account and its checkout flow."),
    (r"\b(?:delivery|fulfill?ment|pickup|shipping)\b", "Let the owner configure fulfillment",
     "Let the owner publish available pickup times or configure the delivery area and fees before enabling those options at checkout.",
     "Customers only see fulfillment options the owner can provide.", "The owner must configure those options before accepting orders."),
    (r"\b(?:menu|catalog(?:ue)?|products?|variants|inventory)\b", "Use an owner-managed catalog",
     "Publish an owner-managed list of items with names, prices and availability. Start with one listing per sellable item.",
     "Lets customers see what they can order.", "The owner needs to keep prices and availability current."),
    (r"\b(?:orders?|ordering|basket|cart)\b", "Allow guest ordering",
     "Let customers place an order without creating an account. Ask for the contact information needed to confirm the order.",
     "Reduces the steps needed to place an order.", "Customers cannot see account-based order history."),
)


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
    covered = {item.requirement_id for item in recommendations if item.title != "Defer this decision"}
    deferred = {item.requirement_id for item in recommendations if item.title == "Defer this decision"}
    open_targets = {item.id: (item.decision, item.question) for item in gaps}
    open_targets.update({
        item.id: (item.title, item.description) for item in requirements if item.status == "unclear"
        and not any(item.id in gap.related_requirement_ids for gap in gaps)
    })
    for target, (title, context) in open_targets.items():
        if target in covered:
            continue
        suggestion = next((
            item for item in _STARTING_POINTS if re.search(item[0], title, re.I)
        ), None) or next((
            item for item in _STARTING_POINTS if re.search(item[0], context, re.I)
        ), None)
        if suggestion:
            _, name, explanation, benefit, trade_offs = suggestion
            recommendations.insert(0, Recommendation(
                id=stable_id("REC", target, name.casefold()), requirement_id=target,
                title=name, explanation=explanation, reason=f"Provides a starting choice for {title}.",
                benefit=benefit, trade_offs=trade_offs,
            ))
            continue
        if target in deferred:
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
