from datetime import datetime, timezone

import pytest

from app.ai.models import Analysis, Feature, Quote, Requirement
from app.dependencies.graph import build_graph


def requirement(identifier, title, quote, status="confirmed", sub_features=None):
    return Requirement(
        id=identifier, title=title, description=quote, kind="functional",
        status=status, criticality="medium", evidence=Quote(source_id="request", quote=quote),
        sub_features=sub_features or [],
    )


def graph(*requirements):
    analysis = Analysis(
        requirements=list(requirements), issues=[], contradictions=[], gaps=[],
        recommendations=[], deliverables=[], evidence_locations=[],
    )
    return build_graph(analysis, project_id="project", title="Market", version=2,
                       run_id="run", generated_at=datetime.now(timezone.utc))


def test_graph_uses_stable_ids_and_verbatim_confirmed_relationships():
    directory = requirement("RQ-D", "Directory", "Build the directory.")
    profile = requirement("RQ-P", "Vendor profile", "Vendor profile depends on Directory.", sub_features=[
        Feature(title="Photo gallery", evidence=Quote(source_id="request", quote="Add a photo gallery.")),
    ])
    result = graph(directory, profile)
    assert len(result.nodes) == 3
    assert [(edge.source, edge.target, edge.kind) for edge in result.edges] == [
        ("RQ-P", result.nodes[-1].id, "contains"), ("RQ-D", "RQ-P", "prerequisite"),
    ]
    assert result.edges[-1].evidence.quote == "Vendor profile depends on Directory"
    assert sorted(item.id for item in graph(profile, directory).edges) == sorted(item.id for item in result.edges)


@pytest.mark.parametrize("wording", [
    "Vendor profile and Directory.",
    "Vendor profile does not depend on Directory.",
    "If needed, Vendor profile requires Directory.",
    "Vendor profile requires Directory or printed flyers.",
    "Vendor profile is related to Directory.",
])
def test_no_edges_from_adjacency_ambiguity_or_negation(wording):
    assert graph(requirement("RQ-D", "Directory", "Build the directory."),
                 requirement("RQ-P", "Vendor profile", wording)).edges == []


def test_no_edge_to_an_unclear_or_ambiguous_target():
    dependent = requirement("RQ-P", "Vendor profile", "Vendor profile requires Directory.")
    unclear = requirement("RQ-D", "Directory", "Maybe make a directory.", status="unclear")
    assert len(graph(dependent, unclear).nodes) == 1
    assert graph(dependent, unclear).edges == []
    assert graph(dependent, requirement("RQ-D", "Directory", "Build Directory."),
                 requirement("RQ-E", "directory", "List Directory.")).edges == []


def test_graph_includes_each_confirmed_item_from_a_legacy_page_list():
    home = Feature(title="Home", evidence=Quote(source_id="document-1", quote="Include the Home page."))
    pages = requirement("RQ-PAGES", "Required pages",
                        "Primary pages: Home, Product Listing, Cart, and Account (optional).", sub_features=[home])
    result = graph(pages, requirement("RQ-LATER", "Wish list", "Maybe add a wish list.", status="unclear"))

    assert [node.title for node in result.nodes] == ["Required pages", "Home", "Product Listing", "Cart"]
    assert [(edge.source, edge.target, edge.kind) for edge in result.edges] == [
        ("RQ-PAGES", node.id, "contains") for node in result.nodes[1:]
    ]
    assert result.edges[0].evidence == home.evidence
    assert all(edge.evidence == pages.evidence for edge in result.edges[1:])
