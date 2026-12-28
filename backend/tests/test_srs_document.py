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
    assert document.format_version == 3 and len(document.sections) == 12
    assert all(item.id.startswith("FR-") and item.reference_ids == ["RQ-P"] for item in by_id["functional"])
    assert "Search by vendor name." not in document.model_dump_json()
    feature = by_id["functional"][0]
    assert [block.label for block in feature.blocks] == [
        "Priority", "Functional requirements", "Stimulus and response", "Verification procedure",
    ]
    assert "Include Search as part of Directory." in feature.blocks[1].items
    assert feature.blocks[2].items == []
    assert feature.blocks[3].ordered
    assert by_id["non-functional"][0].id.startswith("NFR-")
    assert "Load in under two seconds." in by_id["non-functional"][0].text
    assert "evidence_locations" not in document.model_dump_json()
    assert all(not entry.reference_ids for entry in by_id["assumptions"] + by_id["interfaces"] + by_id["acceptance"])
    assert by_id["unresolved"][0].text.startswith("Status: Unresolved.")
    reordered = analysis.model_copy(update={"requirements": list(reversed(analysis.requirements))})
    assert build_srs(reordered, **arguments) == document
