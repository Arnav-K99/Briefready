from collections.abc import Awaitable, Callable
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langsmith import tracing_context

from .agents.extractor import extract
from .agents.gap_finder import find_gaps
from .agents.recommendation import recommend
from .agents.skeptic import review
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
        return {"gaps": await find_gaps(model, state["sources"], state["requirements"], state["issues"])}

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
) -> Analysis:
    unique(source.id for source in sources)
    with tracing_context(enabled=False):
        result = await build_graph(model, progress).ainvoke({
            "sources": sources, "known_conflicts": known_conflicts or [],
            "clarification_targets": clarification_targets or {},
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
