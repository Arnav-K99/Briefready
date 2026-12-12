from collections.abc import Awaitable, Callable
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langsmith import tracing_context

from .agents.extractor import extract
from .agents.gap_finder import delegated_decisions, find_gaps
from .agents.recommendation import recommend
from .agents.skeptic import overlaps, review
from .models import (
    Analysis, Conflict, Deliverable, Gap, Recommendation, Requirement, Resolution, ReviewIssue, Source, Stage,
)
from .provider import Model
from .validation import locate, unique

Progress = Callable[[Stage], Awaitable[None]]


class State(TypedDict, total=False):
    sources: list[Source]
    requirements: list[Requirement]
    issues: list[ReviewIssue]
    contradictions: list[Conflict]
    known_conflicts: list[Conflict]
    clarification_targets: dict[str, str]
    resolutions: list[Resolution]
    gaps: list[Gap]
    answered_questions: dict[str, Gap]
    previous: Analysis | None
    new_source_ids: set[str]
    recommendations: list[Recommendation]


def build_graph(model: Model, progress: Progress):
    async def extractor(state: State):
        await progress("extractor")
        return {"requirements": await extract(model, state["sources"])}

    async def skeptic(state: State):
        await progress("skeptic")
        requirements, issues, conflicts, resolutions = await review(
            model, state["sources"], state["requirements"],
            state["known_conflicts"], state["clarification_targets"],
        )
        return {"requirements": requirements, "issues": issues, "contradictions": conflicts,
                "resolutions": resolutions}

    async def gap_finder(state: State):
        await progress("gap_finder")
        answered = state["answered_questions"]
        delegated = delegated_decisions(state["sources"], answered)
        requirements = state["requirements"]
        for decision in delegated.values():
            if not any(item.status == "confirmed" and item.evidence.source_id == decision.evidence.source_id
                       for item in requirements):
                requirements = [*requirements, decision]
        resolved_conflicts = {resolution.conflict_id for resolution in state["resolutions"]}
        previous = state["previous"]
        issues = state["issues"]
        if previous:
            confirmed = {
                (item.kind, item.title.casefold(), item.description, item.evidence.source_id, item.evidence.quote)
                for item in previous.requirements if item.status == "confirmed"
            }
            stable = {
                item.id for item in requirements
                if (item.kind, item.title.casefold(), item.description, item.evidence.source_id, item.evidence.quote)
                in confirmed
            }
            requirements = [
                item.model_copy(update={"status": "confirmed"}) if item.id in stable else item for item in requirements
            ]
            issues = [item for item in issues if item.requirement_id not in stable]
        settled_sources = {
            evidence.source_id
            for conflict in state["known_conflicts"]
            if conflict.id in resolved_conflicts and conflict.category == "responsibility"
            for evidence in (conflict.first, conflict.second)
        }
        closed = delegated.keys() | {
            question.id for source_id, question in answered.items()
            if source_id in settled_sources and question.kind == "responsibility"
        }
        gaps = await find_gaps(
            model, state["sources"], requirements, issues, answered, closed,
            previous_gaps=previous.gaps if previous else None, new_source_ids=state["new_source_ids"],
        )
        if previous:
            linked = {ref for gap in gaps for ref in gap.related_requirement_ids}
            source_text = {source.id: source.text for source in state["sources"]}
            previously_unclear = [
                item for item in previous.requirements if item.status == "unclear"
                and item.evidence.quote in source_text.get(item.evidence.source_id, "")
            ]
            requirements = [
                item for item in requirements
                if item.status == "confirmed" or item.id in linked
                or item.evidence.source_id in state["new_source_ids"]
                or any(
                    old.kind == item.kind and overlaps(old.evidence, item.evidence, state["sources"])
                    for old in previously_unclear
                )
            ]
            retained = {item.id for item in requirements}
            issues = [item for item in issues if item.requirement_id in retained]
        return {"gaps": gaps, "requirements": requirements, "issues": issues}


    async def recommendation(state: State):
        await progress("recommendation")
        return {"recommendations": await recommend(model, state["requirements"], state["gaps"])}

    graph = StateGraph(State)
    graph.add_node("extractor", extractor)
    graph.add_node("skeptic", skeptic)
    graph.add_node("gap_finder", gap_finder)
    graph.add_node("recommendation", recommendation)
    graph.add_edge(START, "extractor")
    graph.add_edge("extractor", "skeptic")
    graph.add_conditional_edges("skeptic", lambda state: "blocked" if state["contradictions"] else "clear",
                                {"blocked": END, "clear": "gap_finder"})
    graph.add_edge("gap_finder", "recommendation")
    graph.add_edge("recommendation", END)
    return graph.compile()


async def analyze(
    model: Model, sources: list[Source], progress: Progress, *,
    known_conflicts: list[Conflict] | None = None, clarification_targets: dict[str, str] | None = None,
    answered_questions: dict[str, Gap] | None = None,
    previous: Analysis | None = None, new_source_ids: set[str] | None = None,
) -> Analysis:
    unique(source.id for source in sources)
    with tracing_context(enabled=False):
        result = await build_graph(model, progress).ainvoke({
            "sources": sources, "known_conflicts": known_conflicts or [],
            "clarification_targets": clarification_targets or {},
            "answered_questions": answered_questions or {},
            "previous": previous, "new_source_ids": new_source_ids or set(),
        })
    requirements = result["requirements"]
    contradictions = result["contradictions"]
    gaps = result.get("gaps", [])
    # A blocked run publishes conflict evidence only. It cannot be mistaken for a specification.
    visible_requirements = [] if contradictions else requirements
    quotes = [item.evidence for item in visible_requirements]
    quotes.extend(feature.evidence for item in visible_requirements for feature in item.sub_features)
    quotes.extend(evidence for item in contradictions for evidence in (item.first, item.second))
    quotes.extend(item.evidence for item in gaps if item.evidence)
    resolutions = result["resolutions"]
    quotes.extend(item.evidence for item in resolutions)
    evidence = {(item.source_id, item.quote): item for item in quotes}
    deliverables = [
        Deliverable(requirement_id=item.id, name=item.title, source=item.evidence,
                    status="confirmed" if item.status == "confirmed" else "to_be_confirmed")
        for item in visible_requirements if item.kind == "deliverable"
    ]
    deliverables.extend(
        Deliverable(requirement_id=item.id, name=item.decision, source=item.evidence,
                    status="to_be_confirmed")
        for item in gaps if item.kind == "deliverable"
    )
    return Analysis(
        requirements=visible_requirements,
        issues=[] if contradictions else result["issues"],
        contradictions=contradictions,
        gaps=gaps,
        recommendations=result.get("recommendations", []),
        deliverables=deliverables,
        evidence_locations=[locate(item, sources) for item in evidence.values()],
        resolutions=resolutions,
    )
