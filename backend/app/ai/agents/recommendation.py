import re

from ..models import Gap, Recommendation, RecommendationSet, Requirement
from ..provider import Model
from ..validation import InvalidAgentOutput, stable_id, unique
from .common import structured


_STARTING_POINTS = (
    (r"(?:target|intended|primary) (?:audience|users)(?: for (?:the |this )?(?:website|site|project|app))?",
     "Focus on the people who use the site directly",
     "Make the people who use the site's main service the primary audience. Design the main navigation and content around their tasks, with information for partners and internal staff kept separate.",
     "Gives the site a clear audience for content and usability decisions.",
     "Secondary audiences may need separate pages or materials."),
    (r"(?:project|website|site|initial(?: release)?) scope(?: for (?:the |this )?(?:website|site|project|app))?|scope of (?:the |this )?(?:website|site|project|app)",
     "Define the first release around the confirmed workflow",
     "Include the confirmed pages and functions needed to complete the main user workflow from start to finish. List them as release deliverables and review any additions as separate scope decisions.",
     "Creates a concrete release boundary based on what the client has already confirmed.",
     "Additional workflows require their own agreement and estimate."),
    (r"(?:payment (?:methods?|gateway(?: selection)?)|checkout provider)", "Use hosted checkout",
     "Use a single hosted checkout provider for the first release. The owner can choose the provider based on location and available payment methods.",
     "Keeps payment details with the provider.", "Requires a provider account and its checkout flow."),
    (r"(?:delivery (?:area|options)|shipping options|pickup options|fulfil(?:l)?ment options)", "Let the owner configure fulfillment",
     "Let the owner publish available pickup times or configure the delivery area and fees before enabling those options at checkout.",
     "Customers only see fulfillment options the owner can provide.", "The owner must configure those options before accepting orders."),
    (r"(?:menu items|product catalog(?:ue)?(?: structure)?|catalog(?:ue)? items)", "Use an owner-managed catalog",
     "Publish an owner-managed list of items with names, prices and availability. Start with one listing per sellable item.",
     "Lets customers see what they can order.", "The owner needs to keep prices and availability current."),
    (r"(?:guest ordering|ordering flow|customer accounts? for ordering)", "Allow guest ordering",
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


_DEFERRAL_TITLE = re.compile(
    r"^(?:defer|postpone|delay|revisit later|decide later|drop|omit|remove|exclude|leave out)\b", re.I,
)
_DEFERRAL_EXPLANATION = re.compile(
    r"^(?:defer|postpone|delay)\b|\b(?:omit|exclude|drop|remove|leave out)\b[^.!?]*\b(?:from|of)\s+(?:the\s+)?(?:current\s+)?scope\b",
    re.I,
)


def offers_concrete_choice(item: Recommendation) -> bool:
    return not (_DEFERRAL_TITLE.search(item.title) or _DEFERRAL_EXPLANATION.search(item.explanation))


def cover_open_decisions(
    requirements: list[Requirement], gaps: list[Gap], recommendations: list[Recommendation],
) -> list[Recommendation]:
    open_targets = {item.id: item.decision for item in gaps}
    open_targets.update({
        item.id: item.title for item in requirements if item.status == "unclear"
        and not any(item.id in gap.related_requirement_ids for gap in gaps)
    })
    visible_targets = set(open_targets) | {item.id for item in requirements if item.status == "unclear"}
    templates = {explanation: name for _, name, explanation, _, _ in _STARTING_POINTS}
    result = []
    covered = set()
    titles = set()
    actions = set()
    for item in recommendations:
        if not offers_concrete_choice(item):
            continue
        if templates.get(item.explanation) == item.title:
            # Re-evaluate previously persisted fallbacks against the stricter decision match.
            continue
        if item.requirement_id in visible_targets:
            title = " ".join(re.findall(r"\w+", item.title.casefold()))
            action = " ".join(re.findall(r"\w+", item.explanation.casefold()))
            if title in titles or action in actions:
                continue
            titles.add(title)
            actions.add(action)
            covered.add(item.requirement_id)
        result.append(item)

    for target, title in open_targets.items():
        if target in covered:
            continue
        for pattern, name, explanation, benefit, trade_offs in _STARTING_POINTS:
            name_key = " ".join(re.findall(r"\w+", name.casefold()))
            action_key = " ".join(re.findall(r"\w+", explanation.casefold()))
            if not re.fullmatch(pattern, title.strip(), re.I) or name_key in titles or action_key in actions:
                continue
            result.append(Recommendation(
                id=stable_id("REC", target, name.casefold()), requirement_id=target,
                title=name, explanation=explanation, reason=f"Provides a starting choice for {title}.",
                benefit=benefit, trade_offs=trade_offs,
            ))
            titles.add(name_key)
            actions.add(action_key)
            break
    return result
