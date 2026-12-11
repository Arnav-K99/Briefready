from datetime import datetime, timezone

from app.ai.models import Analysis, Feature, Quote
from app.srs.document import build_srs
from test_dependency_graph import requirement


def test_srs_is_traceable_stable_and_excludes_unconfirmed_scope():
    page = requirement("RQ-P", "Directory", "Provide a vendor directory.", sub_features=[
        Feature(title="Search", evidence=Quote(source_id="request", quote="Search by vendor name.")),
    ])
    performance = requirement("RQ-N", "Performance", "Load in under two seconds.").model_copy(
        update={"kind": "non_functional"},
    )
    unclear = requirement("RQ-U", "Payments", "We might need payments.", status="unclear")
    analysis = Analysis(requirements=[performance, page, unclear], issues=[], contradictions=[], gaps=[],
                        recommendations=[], deliverables=[], evidence_locations=[])
    arguments = dict(project_id="p", title="Market", version=2, run_id="r", generated_at=datetime.now(timezone.utc))
    document = build_srs(analysis, **arguments)
    by_id = {section.id: section.entries for section in document.sections}
    assert len(document.sections) == 9
    assert all(item.id.startswith("FR-") and item.reference_ids == ["RQ-P"] for item in by_id["functional"])
    assert by_id["functional"][1].evidence.quote == "Search by vendor name."
    assert by_id["non-functional"][0].id.startswith("NFR-")
    assert by_id["non-functional"][0].evidence.quote == "Load in under two seconds."
    assert by_id["assumptions"] == by_id["interfaces"] == by_id["acceptance"] == []
    assert by_id["unresolved"][0].text == "To be confirmed."
    reordered = analysis.model_copy(update={"requirements": list(reversed(analysis.requirements))})
    assert build_srs(reordered, **arguments) == document
