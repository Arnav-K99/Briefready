import asyncio
import json

import pytest

from app.ai.clarifications import current_conflicts
from app.ai.graph import analyze
from app.ai.models import Source
from app.services.analysis_worker import add_clarification_sources
from clarification_model import ClarificationModel, DECISION, ORIGINAL


@pytest.mark.parametrize("answer,optimistic,repeat,expected", [
    ("We’re not sure yet.", False, False, False),
    ("We’re not sure yet.", True, True, False),
    (DECISION, False, False, True),
    (DECISION, False, True, True),
])
def test_blocking_conflict_requires_a_confirmed_answer(answer, optimistic, repeat, expected):
    class RequotingModel(ClarificationModel):
        async def complete(self, system, payload):
            raw = await super().complete(system, payload)
            data = json.loads(payload)
            if repeat and "BriefReady's Skeptic" in system and data["known_conflicts"]:
                output = json.loads(raw)
                conflict = dict(data["known_conflicts"][0])
                del conflict["id"]
                del conflict["affected_requirements"]
                del conflict["follow_up"]
                conflict["first"]["quote"] += "."
                conflict["requirement_ids"] = [data["requirements"][0]["id"]]
                output["contradictions"].append(conflict)
                return json.dumps(output)
            return raw

    model = RequotingModel(optimistic=optimistic)
    stages = []

    async def progress(stage):
        stages.append(stage)

    async def run():
        baseline = await analyze(model, [Source(id="request", text=ORIGINAL)], progress)
        conflict = baseline.contradictions[0]
        assert conflict.affected_requirements[0].title == "Vendor listing"
        stages.clear()
        sources = [Source(id="request", text=ORIGINAL)]
        known, targets = add_clarification_sources(sources, {
            "known_conflicts": [conflict.model_dump()],
            "clarifications": [{"conflict_id": conflict.id, "text": answer}],
        })
        assert sources[-1].question == conflict.question
        assert sources[-1].text == answer
        derived = await analyze(model, sources, progress, known_conflicts=known, clarification_targets=targets)
        return conflict, derived

    original, result = asyncio.run(run())
    if expected:
        assert not result.contradictions
        assert result.resolutions[0].evidence.quote == DECISION
        assert result.resolutions[0].evidence.source_id == "clarification-1"
        assert "Build a vendor directory" not in [item.evidence.quote for item in result.requirements]
        assert stages == ["extractor", "skeptic", "gap_finder", "recommendation"]
    else:
        assert len(result.contradictions) == 1
        assert result.contradictions[0].id == original.id
        assert not result.resolutions and not result.requirements
        assert stages == ["extractor", "skeptic"]


def test_named_responsible_party_resolves_when_model_repeats_conflict():
    class ResponsibilityModel(ClarificationModel):
        async def complete(self, system, payload):
            data = json.loads(payload)
            if "BriefReady's Extractor" in system and any(
                item["id"] == "clarification-1" for item in data["sources"]
            ):
                return json.dumps({"requirements": [{
                    "title": "Client supplies homepage content",
                    "description": "The client supplies the homepage content.",
                    "kind": "responsibility", "status": "confirmed", "criticality": "high",
                    "evidence": {"source_id": "clarification-1", "quote": "client"},
                    "sub_features": [],
                }]})
            if "BriefReady's Skeptic" in system:
                return json.dumps({"issues": [], "contradictions": [{
                    "category": "responsibility",
                    "first": {"source_id": "request", "quote": "freelancer"},
                    "second": {"source_id": "request", "quote": "client"},
                    "requirement_ids": [],
                    "question": "Who supplies the homepage content?",
                    "explanation": "Two parties are named as responsible.",
                }]})
            if "BriefReady's Extractor" in system:
                return '{"requirements":[]}'
            return await super().complete(system, payload)

    async def progress(_stage):
        pass

    async def run():
        model = ResponsibilityModel()
        sources = [Source(id="request", text="The freelancer supplies the homepage content. The client supplies it.")]
        first = await analyze(model, sources, progress)
        conflict = first.contradictions[0]
        known, targets = add_clarification_sources(sources, {
            "known_conflicts": [conflict.model_dump()],
            "clarifications": [{"conflict_id": conflict.id, "text": "client"}],
        })
        return await analyze(model, sources, progress, known_conflicts=known, clarification_targets=targets)

    result = asyncio.run(run())
    assert not result.contradictions
    assert result.resolutions[0].evidence.source_id == "clarification-1"
    assert result.requirements[0].status == "confirmed"


@pytest.mark.parametrize("question,answer,settled", [
    ("Is direct payment required, or should we use a fully hosted payment page?",
     "a fully hosted payment page", True),
    ("Is direct payment required, or should we use a fully hosted payment page?", "yes", False),
    ("Should the site implement the privacy controls even though the earlier answer was no?", "yes\n", True),
    ("Does 'save payment methods' mean tokens from the hosted gateway, or storing card details directly?",
     "it shold just show as hiostory like order history", True),
    ("Should visitors browse publicly in addition to a vendor login area, or is the vendor login flow the only browsing functionality required?",
     "vendor login", True),
])
def test_explicit_answer_does_not_reopen_against_the_statement_it_replaces(question, answer, settled):
    from app.ai.agents.skeptic import review
    from app.ai.models import Conflict, Quote

    hosted_payment = question.startswith("Does 'save payment methods'")
    original = Conflict(
        id="original", category="data_privacy", first=Quote(source_id="request", quote="yes"),
        second=Quote(source_id="response-1", quote="fully hosted payment page" if hosted_payment else "no"), requirement_ids=[],
        explanation="The answers appear inconsistent.", question=question,
    )
    duplicate = original.model_copy(update={
        "id": "duplicate", "first": Quote(source_id="clarification-1", quote=answer.strip()),
        "category": "functional",
    })
    visible = current_conflicts([original, duplicate], [{"conflict_id": original.id, "text": answer}])
    if settled:
        assert not visible
    else:
        assert [item.id for item in visible] == [original.id]
        assert visible[0].follow_up.question == duplicate.question
        assert visible[0].first == original.second
        assert visible[0].second.quote == answer.strip()

    class RepeatingModel:
        async def complete(self, _system, _payload):
            repeated = duplicate.model_dump(exclude={"id", "affected_requirements", "follow_up"})
            unrelated = repeated | {"first": {"source_id": "other", "quote": "Never collect addresses"}}
            return json.dumps({"issues": [], "contradictions": [repeated, unrelated], "resolutions": []})

    sources = [
        Source(id="request", text="yes"), Source(id="response-1", text=original.second.quote),
        Source(id="clarification-1", text=answer, question=question),
        Source(id="other", text="Never collect addresses"),
    ]
    requirements, _, conflicts, resolutions = asyncio.run(
        review(RepeatingModel(), sources, [], [original, duplicate], {"clarification-1": original.id}),
    )
    if settled:
        assert [item.conflict_id for item in resolutions] == [original.id]
        assert requirements[0].evidence.quote == answer.strip()
        assert len(conflicts) == 1
        assert conflicts[0].first.source_id == "other"
    else:
        assert not resolutions
        original_card = next(item for item in conflicts if item.id == original.id)
        assert original_card.follow_up is not None
        assert duplicate.id not in {item.id for item in conflicts}


def test_profile_scope_exclusion_keeps_earlier_payment_exclusion():
    from app.ai.scope_decisions import excluded_scope

    sources = [
        Source(id="clarification-1", text="No payment, but profile is necessary."),
        Source(id="clarification-2", text="Not required", question="Is a profile page required or not?"),
        Source(id="clarification-3", text="not requiered is the final decision",
               question="Is a profile page required or not?"),
        Source(id="clarification-4", text="Not sure whether the profile is required."),
    ]
    decisions = excluded_scope(sources)
    assert {feature: proof.source_id for feature, proof in decisions.items()} == {
        "Profile pages": "clarification-3", "Payments": "clarification-1",
    }
    sources.append(Source(id="update-1", text="Include the profile page."))
    assert set(excluded_scope(sources)) == {"Payments"}


def test_deadline_and_completion_reply_do_not_block_specification():
    from app.ai.agents.skeptic import review
    from app.ai.models import Conflict, Quote

    deadline = Source(id="response-deadline", text="In three weeks (December 2026).")
    empty = Source(id="response-delivery", text="nothing")
    deliverable = Source(id="clarification-1", text="a deployed URL",
                         question="What deliverables define project completion?")
    criteria = Source(id="clarification-2", text="browsing and product view",
                      question="Which acceptance criteria must work at the deployed URL to sign off?")
    card = Conflict(
        id="CON-example", category="deadline", requirement_ids=[],
        first=Quote(source_id=deadline.id, quote=deadline.text),
        second=Quote(source_id=empty.id, quote=empty.text),
        explanation="The target date is known but the deliverables are undefined.",
        question="What deliverables define project completion by the December deadline?",
    )

    class Replay:
        async def complete(self, _system, _payload):
            return json.dumps({"issues": [], "contradictions": [
                card.model_dump(exclude={"id", "affected_requirements", "follow_up"}),
            ]})

    requirements, _, conflicts, _ = asyncio.run(review(
        Replay(), [deadline, empty, deliverable, criteria], [], [card],
        {deliverable.id: card.id, criteria.id: card.id},
    ))
    assert not conflicts
    assert {(item.kind, item.evidence.quote) for item in requirements} == {
        ("deliverable", "a deployed URL"), ("acceptance", "browsing and product view"),
    }
    other_date = card.model_copy(update={"second": Quote(source_id="other", quote="January 2027")})
    from app.ai.completion import completion_gap
    assert not completion_gap(other_date)


@pytest.mark.parametrize("latest", ["No", "nothing else , final conclusion"])
def test_final_scope_reply_beats_repeated_model_output(latest):
    from app.ai.agents.skeptic import review
    from app.ai.models import Conflict, Quote, Requirement

    initial = Source(id="request", text="I want a website for selling my food.")
    expansion = Source(id="update-1", text="Build the next unicorn company.")
    question = "Should it remain a basic shop, or does the scope now include broader marketplace features?"
    first_answer = Source(id="clarification-1", text="No", question=question)
    final_answer = Source(id="clarification-2", text=latest, question=question)
    first = Quote(source_id=initial.id, quote=initial.text)
    second = Quote(source_id=expansion.id, quote=expansion.text)
    original = Conflict(
        id="CON-e91655cbbfa8eab1", category="scope", first=first, second=second,
        requirement_ids=[], explanation="The model inferred additional features.", question=question,
    )
    repeated = original.model_copy(update={
        "id": "CON-repeat", "category": "functional",
        "first": Quote(source_id=first_answer.id, quote=first_answer.text),
        "second": Quote(source_id=final_answer.id, quote=final_answer.text),
    })
    unrelated = original.model_copy(update={
        "id": "CON-unrelated", "category": "deadline",
        "first": Quote(source_id="date-1", quote="June 2027"),
        "second": Quote(source_id="date-2", quote="July 2027"),
        "question": "Which launch date is committed?",
    })
    answers = [{"conflict_id": original.id, "text": item.text} for item in (first_answer, final_answer)]
    assert current_conflicts([original, repeated, unrelated], answers) == [unrelated]

    class RepeatingModel:
        async def complete(self, _system, _payload):
            return json.dumps({"issues": [], "contradictions": [
                item.model_dump(exclude={"id", "affected_requirements", "follow_up"})
                for item in (original, repeated, unrelated)
            ]})

    requirements = [
        Requirement(id="RQ-shop", title="Food shop", description=initial.text, kind="goal",
                    status="confirmed", criticality="high", evidence=first, sub_features=[]),
        Requirement(id="RQ-expansion", title="Expansion", description=expansion.text, kind="goal",
                    status="confirmed", criticality="high", evidence=second, sub_features=[]),
    ]
    result, _, remaining, resolutions = asyncio.run(review(
        RepeatingModel(), [initial, expansion, first_answer, final_answer,
                           Source(id="date-1", text="June 2027"), Source(id="date-2", text="July 2027")],
        requirements, [original],
        {item.id: original.id for item in (first_answer, final_answer)},
    ))
    assert [item.question for item in remaining] == [unrelated.question]
    assert {item.id for item in result if item.kind == "goal"} == {"RQ-shop"}
    assert resolutions[0].evidence.quote == latest
