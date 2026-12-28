import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from app.ai.models import Analysis, Feature, Quote, Requirement
from app.ai.validation import stable_id


GRAPH_FORMAT = 2


class GraphNode(BaseModel):
    id: str
    requirement_id: str
    title: str
    kind: Literal["requirement", "sub_feature"]
    evidence: Quote


class GraphEdge(BaseModel):
    id: str
    source: str
    target: str
    kind: Literal["contains", "prerequisite"]
    evidence: Quote


class DependencyGraph(BaseModel):
    project_id: str
    title: str
    brief_version: int
    run_id: str
    generated_at: datetime
    format_version: int = 1
    nodes: list[GraphNode]
    edges: list[GraphEdge]


# A deliberately narrow grammar. Both endpoints must be unique confirmed names.
# In particular, negation, conditionals and relationships inferred from ordering
# or co-occurrence do not generate dependency edges.
_PREREQUISITE = re.compile(r"(.+?)\s+(?:depends on|requires)\s+(.+)", re.IGNORECASE)
_BEFORE = re.compile(r"(.+?)\s+must (?:be completed|be implemented|be available) before\s+(.+)", re.IGNORECASE)


def _name(text: str) -> str:
    return " ".join(text.casefold().split())


def _edge(source: GraphNode, target: GraphNode, kind, evidence: Quote) -> GraphEdge:
    return GraphEdge(id=stable_id("EDGE", kind, source.id, target.id), source=source.id,
                     target=target.id, kind=kind, evidence=evidence)


def _confirmed_features(item: Requirement) -> list[Feature]:
    candidates = list(item.sub_features)
    if item.kind in {"functional", "page"}:
        # Older analyses can store an enumerated feature list in the confirmed description.
        prefix, separator, tail = item.description.partition(":")
        listing = (tail if separator else prefix).strip().removesuffix(".")
        names = [part.strip() for part in re.split(r",\s*(?:and\s+)?", listing, flags=re.IGNORECASE)]
        if (len(names) >= 3 and not re.search(r"[.!?:;\n]", listing)
                and all(0 < len(name) <= 160 and len(name.split()) <= 6 for name in names)):
            existing = {_name(feature.title) for feature in candidates}
            candidates.extend(Feature(title=name, evidence=item.evidence)
                              for name in names if _name(name) not in existing)
    return [feature for feature in candidates if not re.search(r"\(optional\)", feature.title, re.IGNORECASE)]


def build_graph(analysis: Analysis, *, project_id: str, title: str, version: int,
                run_id: str, generated_at: datetime) -> DependencyGraph:
    nodes: dict[str, GraphNode] = {}
    edges: dict[str, GraphEdge] = {}
    for item in analysis.requirements:
        if item.status != "confirmed":
            continue
        parent = GraphNode(id=item.id, requirement_id=item.id, title=item.title,
                           kind="requirement", evidence=item.evidence)
        nodes[parent.id] = parent
        for feature in _confirmed_features(item):
            child_id = stable_id("SUB", item.id, _name(feature.title))
            child = GraphNode(id=child_id, requirement_id=item.id, title=feature.title,
                              kind="sub_feature", evidence=feature.evidence)
            nodes[child.id] = child
            edge = _edge(parent, child, "contains", feature.evidence)
            edges[edge.id] = edge

    names: dict[str, list[GraphNode]] = {}
    for node in nodes.values():
        names.setdefault(_name(node.title), []).append(node)
    quotes = {(item.evidence.source_id, item.evidence.quote) for item in nodes.values()}
    for source_id, quote in sorted(quotes):
        for piece in re.split(r"[.!?;]+(?=\s|$)|[\r\n]+", quote):
            clause = piece.strip()
            match = _PREREQUISITE.fullmatch(clause)
            if match:
                after, before = match.groups()
            elif match := _BEFORE.fullmatch(clause):
                before, after = match.groups()
            else:
                continue
            origins = names.get(_name(before), [])
            destinations = names.get(_name(after), [])
            if len(origins) != 1 or len(destinations) != 1 or origins[0].id == destinations[0].id:
                continue
            edge = _edge(origins[0], destinations[0], "prerequisite", Quote(source_id=source_id, quote=clause))
            edges.setdefault(edge.id, edge)

    return DependencyGraph(project_id=project_id, title=title, brief_version=version, run_id=run_id,
                           generated_at=generated_at, format_version=GRAPH_FORMAT, nodes=list(nodes.values()), edges=list(edges.values()))
