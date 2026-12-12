import re

from .models import ConflictCandidate, Quote, Source


FEATURES = {
    "Profile pages": r"\bprofiles?\b",
    "Payments": r"\b(?:payments?|payement)\b",
}
EXCLUDED = r"(?:no\s+need(?:\s+(?:of|for))?|no|not\s+required|not\s+requiered|out\s+of\s+scope|exclude|omit|without)"
NEGATIVE_REPLY = re.compile(
    r"(?:(?:yes|no)\s+)?(?:(?:it\s+is|its|it's)\s+)?(?:final\s+that\s+(?:it\s+is|its|it's)\s+)?"
    r"(?:not\s+requi(?:red|ered)|out of scope|not needed|no)(?:\s+is\s+the\s+final\s+decision)?[.!]?",
    re.I,
)


def excluded_scope(sources: list[Source]) -> dict[str, Quote]:
    """Use the last explicit scope choice per feature, even across related follow-ups."""
    excluded: dict[str, Quote] = {}
    for source in sources:
        if not source.id.startswith(("clarification-", "update-")):
            continue
        text = " ".join(source.text.split())
        if len(source.text.strip()) > 1000:
            continue
        for clause in re.split(r"\b(?:but|however)\b|[,;.!]", text, flags=re.I):
            if re.search(r"\b(?:not sure|undecided|maybe|might|decide later|whether)\b", clause, re.I):
                continue
            named = {name for name, pattern in FEATURES.items() if re.search(pattern, clause, re.I)}
            coordinated = bool(re.search(r"\b(?:profile\s+and\s+pay(?:e)?ment|pay(?:e)?ment\s+and\s+profile)\b", clause, re.I))
            for feature, pattern in FEATURES.items():
                if re.search(rf"{EXCLUDED}\s+(?:the\s+)?{pattern}", clause, re.I) or (
                    re.search(
                        rf"{pattern}(?:\s+pages?)?\s+(?:(?:is|are|still)\s+)*(?:not\s+requi(?:red|ered)|out\s+of\s+scope|not\s+needed)\b",
                        clause, re.I,
                    )
                ) or (
                    feature in named and coordinated and re.search(rf"\b{EXCLUDED}\b", clause, re.I)
                ):
                    excluded[feature] = Quote(source_id=source.id, quote=source.text.strip())
                elif re.search(
                    rf"{pattern}(?:\s+pages?)?\s+(?:(?:is|are|still)\s+)*(?:required|necessary|in scope)\b|"
                    rf"^(?:please\s+)?(?:include|add)\s+(?:the\s+)?{pattern}", clause.strip(), re.I,
                ):
                    excluded.pop(feature, None)
        if source.question and NEGATIVE_REPLY.fullmatch(text):
            features = [feature for feature, pattern in FEATURES.items() if re.search(pattern, source.question, re.I)]
            if len(features) == 1 and re.search(r"\b(?:required|necessary|scope|include)\b", source.question, re.I):
                excluded[features[0]] = Quote(source_id=source.id, quote=source.text.strip())
    return excluded


def excluded_conflict(conflict: ConflictCandidate, exclusions: dict[str, Quote]) -> bool:
    if conflict.category not in {"functional", "scope"}:
        return False
    statements = (conflict.question, conflict.first.quote, conflict.second.quote)
    features = {feature for feature, pattern in FEATURES.items() if any(re.search(pattern, text, re.I) for text in statements)}
    return bool(features) and features <= exclusions.keys() and bool(re.search(
        r"\b(?:required|necessary|scope|include|included|should|need)\b", conflict.question, re.I,
    ))
