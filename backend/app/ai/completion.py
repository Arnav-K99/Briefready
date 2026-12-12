import re

from .models import ConflictCandidate, Quote, Requirement, Source
from .validation import stable_id


_TIME = re.compile(
    r"\b(?:\d{4}|\d+\s+(?:days?|weeks?|months?)|deadline|no fixed date|whenever|"
    r"january|february|march|april|may|june|july|august|september|october|november|december)\b",
    re.I,
)
_COMPLETION = re.compile(r"\b(?:deliverables?|acceptance criteria|sign.off|project completion|constitutes completion)\b", re.I)
_DELIVERY = re.compile(r"(?:a |the )?(?:deployed|live|working|production) (?:site |website )?(?:url|link)", re.I)
_FUNCTION = re.compile(r"\b(?:brows(?:e|ing)|product view(?:ing)?|login|sign.in|search|filtering|order history)\b", re.I)
_TENTATIVE = re.compile(r"\b(?:maybe|probably|undecided|not sure|nothing|tbd|don.t know)\b", re.I)


def completion_gap(conflict: ConflictCandidate) -> bool:
    """A target date and an undefined definition of done are independent decisions."""
    return (
        conflict.category == "deadline"
        and bool(_COMPLETION.search(conflict.question))
        and bool(_TIME.search(conflict.first.quote)) != bool(_TIME.search(conflict.second.quote))
        and not any(re.search(r"\b(?:never|cannot|won.t|will not)\s+deliver\b", ref.quote, re.I)
                    for ref in (conflict.first, conflict.second))
    )


def completion_requirements(sources: list[Source]) -> list[Requirement]:
    decisions = {}
    for source in sources:
        if not source.id.startswith("clarification-") or not source.question or not _COMPLETION.search(source.question):
            continue
        text = source.text.strip()
        if not text or len(text) > 800 or _TENTATIVE.search(text):
            continue
        if _DELIVERY.fullmatch(text.rstrip(".!?")):
            kind, title = "deliverable", "Deployed website URL"
        elif _FUNCTION.search(text) and re.search(r"\b(?:criteria|sign.off|accept|completion)\b", source.question, re.I):
            kind, title = "acceptance", "Client’s launch acceptance criteria"
        else:
            continue
        decisions[kind] = Requirement(
            id=stable_id("RQ", "completion", kind, source.id), title=title, description=text,
            kind=kind, status="confirmed", criticality="high", sub_features=[],
            evidence=Quote(source_id=source.id, quote=text),
        )
    return list(decisions.values())
