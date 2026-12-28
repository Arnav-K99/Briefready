from datetime import datetime, timezone

from app.ai.models import Analysis, Feature, Quote
from app.srs.document import build_srs, feature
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
    assert document.format_version == 5 and len(document.sections) == 12
    assert all(item.id.startswith("FR-") and item.reference_ids == ["RQ-P"] for item in by_id["functional"])
    assert "Search by vendor name." not in document.model_dump_json()
    feature = by_id["functional"][0]
    assert [block.label for block in feature.blocks] == [
        "Priority", "Verification",
    ]
    assert "Search" in feature.text.split("\n\n")[1]
    assert "Search" in feature.blocks[1].text
    assert feature.text.count("Provide a vendor directory.") == 1
    assert by_id["non-functional"][0].id.startswith("NFR-")
    assert "Load in under two seconds." in by_id["non-functional"][0].text
    assert "evidence_locations" not in document.model_dump_json()
    assert all(not entry.reference_ids for entry in by_id["assumptions"] + by_id["interfaces"] + by_id["acceptance"])
    assert by_id["unresolved"][0].text.startswith("Status: Unresolved.")
    reordered = analysis.model_copy(update={"requirements": list(reversed(analysis.requirements))})
    assert build_srs(reordered, **arguments) == document


def test_payment_prose_separates_confirmed_scope_from_verification():
    payment = requirement("RQ-PAY", "Payment integration",
                          "Integrate Stripe as the sole payment processor, accepting US dollars.")
    analysis = Analysis(requirements=[payment], issues=[], contradictions=[], gaps=[],
                        recommendations=[], deliverables=[], evidence_locations=[])
    document = build_srs(analysis, project_id="p", title="Shop", version=1, run_id="r",
                         generated_at=datetime.now(timezone.utc))
    feature = next(section.entries[0] for section in document.sections if section.id == "functional")
    assert len(feature.text.split("\n\n")) == 2
    verification = next(block for block in feature.blocks if block.label == "Verification")
    positive, provider_boundary = verification.text.split("\n\n")
    assert "USD payment" in positive and "payment record in Stripe" in positive
    assert "single-provider rule" in provider_boundary
    assert payment.description not in verification.text


def test_short_feature_and_page_inventory_have_separate_review_paragraphs():
    for title, description, expected in (
        ("Functional requirements", "Accept online reservations.", "starting state"),
        ("List of required pages", "Include Home, Services, and Contact.", "open each required page"),
    ):
        item = requirement("RQ-SHORT", title, description)
        entry = feature(item, [], [])
        scope, review = entry.text.split("\n\n")
        assert scope == description
        assert expected in review
        assert all(block.text != review for block in entry.blocks)
