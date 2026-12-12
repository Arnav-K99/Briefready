from .completion import completion_gap
from .models import ClarificationFollowUp, Conflict, Quote, Source
from .scope_decisions import excluded_conflict, excluded_scope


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
        if item.id in duplicates or excluded_conflict(item, exclusions) or (clarifications and completion_gap(item)):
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
