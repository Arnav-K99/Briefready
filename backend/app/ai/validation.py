from hashlib import sha256
from itertools import combinations
import json
import re
from datetime import date

from .models import ConflictCandidate, Location, Quote, Requirement, Source


class InvalidAgentOutput(Exception):
    """A response was unusable after bounded validation."""


def stable_id(prefix: str, *parts: str) -> str:
    identity = json.dumps(parts, ensure_ascii=False, separators=(",", ":"))
    return f"{prefix}-{sha256(identity.encode()).hexdigest()[:16]}"


def unique(values) -> None:
    seen = set()
    for value in values:
        if value in seen:
            raise InvalidAgentOutput("Remove duplicate records or links.")
        seen.add(value)


def require_ids(ids: list[str], requirements: list[Requirement]) -> None:
    unique(ids)
    if set(ids) - {requirement.id for requirement in requirements}:
        raise InvalidAgentOutput("Use only identifiers from the reviewed requirements.")


def locate(quote: Quote, sources: list[Source]) -> Location:
    source = next((item for item in sources if item.id == quote.source_id), None)
    start = source.text.find(quote.quote) if source else -1
    if start < 0 or not quote.quote.strip():
        raise InvalidAgentOutput("Use exact non-empty quotations from the indicated source.")
    return Location(**quote.model_dump(), start=start, end=start + len(quote.quote))


_QUOTE_EQUIVALENTS = {
    "'": "['‘’]", "‘": "['‘’]", "’": "['‘’]",
    '"': '["“”]', '“': '["“”]', '”': '["“”]',
}


def restore_exact_quote(quote: Quote, sources: list[Source]) -> None:
    """Restore a unique verbatim span after model whitespace or smart-quote changes."""
    source = next((item for item in sources if item.id == quote.source_id), None)
    text = quote.quote.strip()
    if not source or not text or quote.quote in source.text:
        locate(quote, sources)
        return
    words = [
        "".join(_QUOTE_EQUIVALENTS.get(character, re.escape(character)) for character in word)
        for word in text.split()
    ]
    matches = re.finditer(r"\s+".join(words), source.text)
    first = next(matches, None)
    if first is not None and next(matches, None) is None and len(first.group()) <= 1000:
        quote.quote = first.group()
    locate(quote, sources)


_DEADLINE = re.compile(r"(?im)^\s*((?:the )?launch deadline (?:is|must be) (\d{4}-\d{2}-\d{2}))[.!]?[ \t]*$")


def explicit_deadline_conflicts(sources: list[Source], requirements: list[Requirement]):
    # Compare only standalone, absolute commitments within one source. Relative dates,
    # alternatives, and cross-document revisions need semantic review.
    correction = re.compile(r"\b(?:correction|supersed\w*|instead|revis(?:ed|ion)|previously|formerly)\b", re.IGNORECASE)
    if any(correction.search(source.text) for source in sources):
        return
    for source in sources:
        deadlines = {}
        for match in _DEADLINE.finditer(source.text):
            try:
                deadline = date.fromisoformat(match[2])
            except ValueError:
                continue
            deadlines.setdefault(deadline, match[1])
            if len(deadlines) == 4:
                break
        for first, second in combinations(deadlines.values(), 2):
            yield ConflictCandidate(
                category="deadline",
                first=Quote(source_id=source.id, quote=first),
                second=Quote(source_id=source.id, quote=second),
                requirement_ids=[
                    item.id for item in requirements
                    if item.kind == "deadline" and item.evidence.source_id == source.id
                    and (first in item.evidence.quote or second in item.evidence.quote)
                ][:6],
                explanation="The same source gives two different absolute launch deadlines.",
                question="Which of these dates is the launch deadline?",
            )
