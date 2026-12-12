import re

from .completion import completion_gap
from .models import ClarificationFollowUp, Conflict, ConflictCandidate, Quote, Source
from .scope_decisions import excluded_conflict, excluded_scope


_UNDECIDED = re.compile(
    r"\b(?:not sure|undecided|to be decided|to be confirmed|tbd|no decision|decide later|"
    r"haven.t decided|don.t know|need to decide|either is fine)\b", re.IGNORECASE,
)


def is_final_answer(text: str, question: str = "") -> bool:
    reply = text.strip().rstrip(".!?").casefold()
    if not reply or _UNDECIDED.search(reply):
        return False
    # An affirmative reply does not choose between two incompatible alternatives.
    return reply != "yes" or not re.search(r",?\s+or\s+(?:should|is|does|must|would|do)\b", question, re.I)


def same_statement(first: Quote, second: Quote) -> bool:
    return first.source_id == second.source_id and (first.quote in second.quote or second.quote in first.quote)


def repeats_final_decision(
    item: ConflictCandidate, original: Conflict, clarification_targets: dict[str, str],
) -> bool:
    first, second = item.first, item.second

    def old_statement(quote: Quote) -> bool:
        return any(same_statement(quote, old) for old in (original.first, original.second))

    def belongs(quote: Quote) -> bool:
        return clarification_targets.get(quote.source_id) == original.id
    return (
        (same_statement(first, original.first) and same_statement(second, original.second))
        or (same_statement(first, original.second) and same_statement(second, original.first))
        or (belongs(first) and (belongs(second) or old_statement(second)))
        or (belongs(second) and old_statement(first))
    )


def current_conflicts(
    conflicts: list[Conflict], clarifications: list[dict], known_conflicts: list[dict] | None = None,
) -> list[Conflict]:
    """Fold older runs' standalone follow-up cards into their original decision."""
    by_id = {item.id: item for item in conflicts}
    questions = {item["id"]: item["question"] for item in known_conflicts or []}
    questions.update({item.id: item.question for item in conflicts})
    exclusions = excluded_scope([
        Source(id=f"clarification-{i}", text=item["text"], question=item.get("question") or questions.get(item["conflict_id"]))
        for i, item in enumerate(clarifications, 1)
    ])
    targets = {f"clarification-{i}": item["conflict_id"] for i, item in enumerate(clarifications, 1)}
    finalized = {
        item["conflict_id"] for item in clarifications
        if is_final_answer(item["text"], item.get("question") or questions.get(item["conflict_id"], ""))
    }
    origins = {item["id"]: Conflict.model_validate(item) for item in known_conflicts or [] if item["id"] in finalized}
    origins.update({item.id: item for item in conflicts if item.id in finalized})
    replies: dict[str, list[Quote]] = {}
    for i, item in enumerate(clarifications, 1):
        replies.setdefault(item["conflict_id"], []).append(
            Quote(source_id=f"clarification-{i}", quote=item["text"].strip()[:1000])
        )
    duplicates: set[str] = set()
    follow_ups: dict[str, ClarificationFollowUp] = {}
    for item in conflicts:
        for answer, other in ((item.first, item.second), (item.second, item.first)):
            original = by_id.get(targets.get(answer.source_id, ""))
            if not original or original.id == item.id:
                continue
            if not any(
                other.source_id == old.source_id and (other.quote in old.quote or old.quote in other.quote)
                for old in (original.first, original.second)
            ):
                continue
            duplicates.add(item.id)
            follow_ups[original.id] = ClarificationFollowUp(
                conflict_id=original.id, reason=item.explanation, question=item.question,
            )
            break
    visible = []
    for item in conflicts:
        if (
            item.id in finalized or item.id in duplicates
            or any(repeats_final_decision(item, original, targets) for original in origins.values())
            or excluded_conflict(item, exclusions) or (clarifications and completion_gap(item))
        ):
            continue
        answers = replies.get(item.id)
        if answers:
            item = item.model_copy(update={
                "first": answers[-2] if len(answers) > 1 else item.second,
                "second": answers[-1],
                "follow_up": item.follow_up or follow_ups.get(item.id),
            })
        visible.append(item)
    return visible
