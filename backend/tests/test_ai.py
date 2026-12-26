import asyncio
import json

import httpx
import pytest
from openai import AsyncOpenAI

from app.ai.graph import analyze
from app.ai.models import Source
from app.ai.provider import ModelUnavailable, NVIDIA, NVIDIAConfig
from app.ai.validation import InvalidAgentOutput

REQUEST = "Build a vendor directory. Deliver an accessible vendor listing."


class ScriptedModel:
    def __init__(self, *, fault=None, conflict=False):
        self.calls = []
        self.fault = fault
        self.conflict = conflict

    async def complete(self, system, payload):
        data = json.loads(payload)
        if "BriefReady's Extractor" in system:
            stage = "extractor"
            output = {"requirements": [{
                "title": "Vendor listing",
                "description": "Deliver an accessible vendor listing.",
                "kind": "deliverable",
                "status": "confirmed",
                "criticality": "high",
                "evidence": {"source_id": "request", "quote": "Deliver an accessible vendor listing"},
                "sub_features": [],
            }]}
            if self.fault == "quote" or (self.fault == "repair" and not data.get("validation_feedback")):
                output["requirements"][0]["evidence"]["quote"] = "invented quote"
        elif "BriefReady's Skeptic" in system:
            stage = "skeptic"
            requirement = data["requirements"][0]["id"]
            output = {"issues": [{
                "requirement_id": requirement, "issue_type": "ambiguity",
                "explanation": "The acceptance criteria are unspecified.",
            }], "contradictions": []}
            if self.conflict:
                output["contradictions"] = [{
                    "category": "scope",
                    "first": {"source_id": "request", "quote": "Build a vendor directory"},
                    "second": {"source_id": "request", "quote": "Never build a vendor directory"},
                    "requirement_ids": [requirement],
                    "question": "Should the project include the vendor directory?",
                    "explanation": "The scope statements conflict.",
                }]
            if self.fault == "review_id":
                output["issues"][0]["requirement_id"] = "unknown"
        elif "BriefReady's Gap Finder" in system:
            stage = "gap_finder"
            output = {"gaps": [{
                "decision": "Acceptance criteria",
                "kind": "acceptance",
                "status": "missing",
                "related_requirement_ids": [data["requirements"][0]["id"]],
                "priority": "high",
                "question": "What criteria define an accessible listing?",
                "reason": "Acceptance is unspecified.",
                "evidence": None,
            }]}
            if self.fault == "gap_evidence":
                output["gaps"][0]["status"] = "unclear"
        else:
            assert "BriefReady's Recommendation Agent" in system
            stage = "recommendation"
            output = {"recommendations": [
                {"requirement_id": item["id"], "title": ("Keyboard accessibility review" if item["title"] == "Vendor listing"
                           else f"Review {item['title']}"),
                 "explanation": ("Review the listing using only the keyboard." if item["title"] == "Vendor listing"
                                 else f"Review the test baseline for {item['title']}."),
                 "reason": "The listing should be accessible.", "benefit": "Finds navigation issues.",
                 "trade_offs": "Adds review time."}
                for item in data["requirements"] if item["id"] in data["target_ids"]
            ]}
            output["recommendations"].extend(
                {"requirement_id": gap["id"], "title": f"Choose {gap['decision']}",
                 "explanation": ("Use WCAG AA as the accessibility acceptance criterion."
                                 if gap["decision"] == "Acceptance criteria"
                                 else f"Use this test baseline for {gap['decision']}."),
                 "reason": gap["reason"], "benefit": "Provides a concrete baseline.",
                 "trade_offs": "Requires client review."}
                for gap in data["gaps"] if gap["id"] in data["target_ids"]
            )
            if self.fault == "approval":
                output["recommendations"][0]["approval_state"] = "confirmed_by_client"
        self.calls.append(stage)
        if self.fault == "unavailable":
            raise ModelUnavailable
        return json.dumps(output)


def invoke(model, request=REQUEST):
    stages = []

    async def progress(stage):
        stages.append(stage)

    result = asyncio.run(analyze(model, [Source(id="request", text=request)], progress))
    return result, stages


def test_four_agents_validate_evidence_and_classify():
    model = ScriptedModel()
    result, stages = invoke(model)
    assert stages == model.calls == ["extractor", "skeptic", "gap_finder", "recommendation"]
    item = result.requirements[0]
    assert item.status == "unclear" and item.criticality == "high"
    assert result.gaps[0].status == "missing"
    assert result.gaps[0].evidence is None
    assert result.deliverables[0].status == "to_be_confirmed"
    assert result.recommendations[0].approval_state == "proposed"
    assert result.recommendations[0].requirement_id == item.id
    assert {tip.requirement_id for tip in result.recommendations} == {item.id, *(gap.id for gap in result.gaps)}
    anchor = result.evidence_locations[0]
    assert REQUEST[anchor.start:anchor.end] == anchor.quote
    assert invoke(ScriptedModel())[0].requirements[0].id == item.id


@pytest.mark.parametrize("fault,stage", [
    ("quote", "extractor"), ("review_id", "skeptic"), ("gap_evidence", "gap_finder"),
    ("approval", "recommendation"),
])
def test_invalid_agent_output_is_retried_once_and_rejected(fault, stage):
    model = ScriptedModel(fault=fault)
    with pytest.raises(InvalidAgentOutput):
        invoke(model)
    assert model.calls[-2:] == [stage, stage]
    assert model.calls.count(stage) == 2


def test_fenced_json_and_schema_feedback_allow_analysis_to_continue():
    class RepairableModel(ScriptedModel):
        async def complete(self, system, payload):
            raw = await super().complete(system, payload)
            if "BriefReady's Extractor" in system:
                feedback = json.loads(payload).get("validation_feedback")
                if feedback is None:
                    return json.dumps({"requirements": [{"title": "private source"}]})
                assert "requirements.0.description (missing)" in feedback
                assert "private source" not in feedback
            return "`" * 3 + "json\n" + raw + "\n" + "`" * 3

    result, stages = invoke(RepairableModel())
    assert result.requirements
    assert stages == ["extractor", "skeptic", "gap_finder", "recommendation"]


def test_recommendation_retries_when_model_omits_a_card():
    class IncompleteModel(ScriptedModel):
        async def complete(self, system, payload):
            raw = await super().complete(system, payload)
            data = json.loads(payload)
            if "Recommendation Agent" not in system or data.get("validation_feedback"):
                return raw
            output = json.loads(raw)
            output["recommendations"].pop()
            return json.dumps(output)

    model = IncompleteModel()
    result, _ = invoke(model)
    assert model.calls.count("recommendation") == 2
    assert {tip.requirement_id for tip in result.recommendations} == {
        *(item.id for item in result.requirements if item.status == "unclear"),
        *(gap.id for gap in result.gaps),
    }


def test_extractor_restores_unique_verbatim_evidence():
    from app.ai.models import Quote
    from app.ai.validation import restore_exact_quote

    source = Source(id="request", text="Use the client’s\n  storefront.")
    quote = Quote(source_id=source.id, quote="Use the client's storefront.")
    restore_exact_quote(quote, [source])
    assert quote.quote == source.text

    repeated = Source(id="request", text=f"{source.text} {source.text}")
    with pytest.raises(InvalidAgentOutput):
        restore_exact_quote(Quote(source_id=source.id, quote="Use the client's storefront."), [repeated])
    with pytest.raises(InvalidAgentOutput):
        restore_exact_quote(Quote(source_id=source.id, quote="Invented storefront."), [source])


def test_unverified_optional_gap_does_not_block_the_specification():
    class UnsupportedGapModel(ScriptedModel):
        async def complete(self, system, payload):
            raw = await super().complete(system, payload)
            if "BriefReady's Gap Finder" not in system:
                return raw
            data = json.loads(raw)
            missing = data["gaps"][0]
            data["gaps"].append({
                **missing, "decision": "Delivery date", "status": "unclear",
                "evidence": {"source_id": "request", "quote": "An invented delivery date"},
            })
            return json.dumps(data)

    result, stages = invoke(UnsupportedGapModel())
    assert stages == ["extractor", "skeptic", "gap_finder", "recommendation"]
    assert result.requirements
    assert {"Acceptance criteria", "Target Audience", "Project Scope"} <= {gap.decision for gap in result.gaps}
    assert all(gap.decision != "Delivery date" for gap in result.gaps)
    assert all(anchor.quote in REQUEST for anchor in result.evidence_locations)


def test_valid_correction_can_continue():
    model = ScriptedModel(fault="repair")
    result, stages = invoke(model)
    assert model.calls == ["extractor", *stages]
    assert result.requirements


def test_conflict_stops_later_agents_and_hides_specification():
    result, stages = invoke(ScriptedModel(conflict=True), REQUEST + " Never build a vendor directory.")
    assert stages == ["extractor", "skeptic"]
    assert result.contradictions[0].category == "scope"
    assert result.requirements == result.gaps == result.recommendations == []


def test_deterministic_checker_detects_exact_same_source_deadline_conflict():
    source = REQUEST + "\nLaunch deadline is 2027-03-01.\nLaunch deadline must be 2027-04-01."
    result, stages = invoke(ScriptedModel(), source)
    assert stages == ["extractor", "skeptic"]
    assert result.contradictions[0].category == "deadline"
    assert all(source[item.start:item.end] == item.quote for item in result.evidence_locations)


@pytest.mark.parametrize(("statuses", "retry_after", "delays", "reason"), [
    ((503, 200), None, [0.35], None),
    ((429, 200), None, [30.0], None),
    ((429, 429), "5", [5.0], "rate_limited"),
    ((429,), "120", [], "rate_limited"),
    ((401,), None, [], "configuration"),
])
def test_nvidia_sdk_sends_request_and_bounds_retries(statuses, retry_after, delays, reason, monkeypatch):
    paths = []
    slept = []

    async def sleep(delay):
        slept.append(delay)

    monkeypatch.setattr("app.ai.provider.asyncio.sleep", sleep)

    def respond(request):
        body = json.loads(request.content)
        paths.append(request.url.path)
        assert body["model"] == "test-model"
        assert body["chat_template_kwargs"] == {"enable_thinking": False}
        assert body["messages"][1]["content"] == "{}"
        code = statuses[len(paths) - 1]
        if code != 200:
            headers = {"Retry-After": retry_after} if retry_after is not None else {}
            return httpx.Response(code, headers=headers, json={"error": {"message": "private provider error"}})
        return httpx.Response(200, json={
            "choices": [{"message": {"content": "{}"}, "finish_reason": "stop"}],
        })

    async def call():
        config = NVIDIAConfig(api_key="test-only", model="test-model")
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            sdk = AsyncOpenAI(api_key=config.api_key, base_url=config.base_url, http_client=client, max_retries=0)
            provider = NVIDIA(config, sdk)
            if statuses[-1] == 200:
                assert await provider.complete("System", "{}") == "{}"
            else:
                with pytest.raises(ModelUnavailable, match="inference is unavailable") as failure:
                    await provider.complete("System", "{}")
                assert failure.value.reason == reason
                assert failure.value.retry_after == (float(retry_after) if reason == "rate_limited" and retry_after else None)

    asyncio.run(call())
    assert paths == ["/v1/chat/completions"] * len(statuses)
    assert slept == delays


def test_groq_waits_for_fractional_rate_limit_reset(monkeypatch):
    from app.ai.provider import Groq, GroqConfig

    delays = []
    attempts = iter((429, 429, 200))

    async def sleep(delay):
        delays.append(delay)

    def respond(_request):
        code = next(attempts)
        if code == 429:
            return httpx.Response(code, headers={"Retry-After": "2.5"}, json={})
        return httpx.Response(200, json={
            "choices": [{"message": {"content": "{}"}, "finish_reason": "stop"}],
        })

    async def call():
        config = GroqConfig(api_key="test-only")
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            sdk = AsyncOpenAI(api_key=config.api_key, base_url=config.base_url, http_client=client, max_retries=0)
            assert await Groq(config, sdk).complete("System", "{}") == "{}"

    monkeypatch.setattr("app.ai.provider.asyncio.sleep", sleep)
    asyncio.run(call())
    assert delays == [2.5, 2.5]


def test_groq_retries_rejected_structured_generation_with_json_mode():
    from app.ai.models import Extraction
    from app.ai.provider import Groq, GroqConfig

    formats = []

    def respond(request):
        body = json.loads(request.content)
        formats.append(body["response_format"]["type"])
        if len(formats) == 1:
            return httpx.Response(400, json={"error": {"code": "json_validate_failed"}})
        assert "requirements" in body["messages"][0]["content"]
        return httpx.Response(200, json={
            "choices": [{"message": {"content": '{"requirements":[]}'}, "finish_reason": "stop"}],
        })

    async def call():
        config = GroqConfig(api_key="test-only")
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            sdk = AsyncOpenAI(api_key=config.api_key, base_url=config.base_url, http_client=client, max_retries=0)
            raw = await Groq(config, sdk).complete_structured("System", "{}", Extraction.model_json_schema())
            assert Extraction.model_validate_json(raw).requirements == []

    asyncio.run(call())
    assert formats == ["json_schema", "json_object"]


@pytest.mark.parametrize(("confirm_answer", "answer_text", "closes", "followup"), [
    (True, "Conform to WCAG AA.", True, False),
    (True, "Conform to WCAG AA.", True, True),
    (False, "We still need to decide.", False, False),
    (False, "free to developer choice", True, False),
])
def test_reanalysis_closes_only_a_decision_supported_by_the_saved_answer(confirm_answer, answer_text, closes, followup):
    from app.ai.models import Gap
    from app.ai.validation import stable_id

    old = Gap(
        id=stable_id("GAP", "acceptance", "acceptance criteria"), decision="Acceptance criteria",
        kind="acceptance", status="missing", related_requirement_ids=[], question="What criteria define an accessible listing?",
        priority="high", reason="The client did not define it yet.", evidence=None,
    )
    answer = Source(id="response-a", text=answer_text, question=old.question)

    class AnswerModel(ScriptedModel):
        async def complete(self, system, payload):
            data = json.loads(payload)
            result = json.loads(await super().complete(system, payload))
            if "BriefReady's Extractor" in system:
                result["requirements"].append({
                    **result["requirements"][0], "title": "WCAG AA conformance", "kind": "acceptance",
                    "description": answer.text, "status": "confirmed" if confirm_answer else "unclear",
                    "evidence": {"source_id": answer.id, "quote": answer.text},
                })
            if "BriefReady's Skeptic" in system and followup:
                result["issues"].append({
                    "requirement_id": data["requirements"][1]["id"], "issue_type": "incomplete",
                    "explanation": "The answer specifies WCAG AA but omits the conformance report format.",
                })
            if "BriefReady's Gap Finder" in system:
                assert data["prior_questions_with_answers"][0]["answer_source_id"] == answer.id
                result["answered"] = [] if followup else [
                    {"question_id": old.id, "requirement_id": data["requirements"][1]["id"]},
                ]
                result["gaps"].append({
                    **result["gaps"][0], "decision": "Website compliance target",
                    "question": "What accessibility standard applies on launch?", "previous_question_id": old.id,
                })
                if followup:
                    result["gaps"].append({
                        **result["gaps"][0], "decision": "Required conformance report format",
                        "question": "Which format must the conformance report use?", "previous_question_id": old.id,
                        "remaining_detail": "Required conformance report format",
                    })
            return json.dumps(result)

    async def progress(_stage):
        pass

    result = asyncio.run(analyze(
        AnswerModel(), [Source(id="request", text=REQUEST), answer], progress,
        answered_questions={answer.id: old},
    ))
    acceptance_gaps = [gap for gap in result.gaps if gap.kind == "acceptance"]
    if followup:
        assert len(acceptance_gaps) == 1
        assert acceptance_gaps[0].id != old.id
        assert acceptance_gaps[0].decision == "Required conformance report format"
    elif closes:
        assert not acceptance_gaps
    else:
        assert len(acceptance_gaps) == 1
        assert acceptance_gaps[0].id != old.id
        assert acceptance_gaps[0].status == "unclear"
        assert acceptance_gaps[0].follow_up.previous_statement == old.question
        assert acceptance_gaps[0].follow_up.answer.quote == answer_text
    assert any(item.status == "confirmed" and item.evidence.source_id == answer.id
               for item in result.requirements) is closes


def test_groq_falls_back_to_nvidia_without_restarting_the_graph():
    from app.ai.provider import GroqFallback

    model = ScriptedModel()

    class Primary:
        failed = False

        async def complete_structured(self, system, payload, schema):
            assert not self.failed
            if "BriefReady's Skeptic" in system:
                self.failed = True
                raise ModelUnavailable(reason="rate_limited", retry_after=600)
            return await model.complete(system, payload)

    class Fallback:
        async def complete(self, system, payload):
            assert "properties" in system
            return await model.complete(system, payload)

    result, progress = invoke(GroqFallback(Primary(), Fallback()))
    assert result.requirements
    assert model.calls == progress == ["extractor", "skeptic", "gap_finder", "recommendation"]


def test_reanalysis_discovers_new_questions_only_from_new_client_evidence():
    prior, _ = invoke(ScriptedModel())
    open_question = prior.gaps[0]
    update = Source(id="update-1", text="The listing needs a link to our private supplier portal.")

    class ExpandingModel(ScriptedModel):
        async def complete(self, system, payload):
            raw = await super().complete(system, payload)
            if "BriefReady's Extractor" in system:
                output = json.loads(raw)
                output["requirements"].append(output["requirements"][0] | {
                    "title": "Vendor directory analytics", "kind": "functional", "status": "unclear",
                    "evidence": {"source_id": "request", "quote": "Build a vendor directory"},
                })
                return json.dumps(output)
            if "BriefReady's Gap Finder" not in system:
                return raw
            output = json.loads(raw)
            original = output["gaps"][0]
            original.update(decision="Accessibility target", previous_question_id=open_question.id)
            output["gaps"].extend([
                original | {"decision": "Unrelated optional ideas", "question": "Add analytics?",
                            "previous_question_id": None, "related_requirement_ids": []},
                original | {"decision": "Supplier portal URL", "question": "What is the supplier portal URL?",
                            "previous_question_id": None, "related_requirement_ids": [], "status": "unclear",
                            "evidence": {"source_id": update.id, "quote": "private supplier portal"}},
            ])
            return json.dumps(output)

    async def progress(_stage):
        pass

    sources = [Source(id="request", text=REQUEST), update]
    unchanged = asyncio.run(analyze(ExpandingModel(), sources, progress, previous=prior))
    assert [gap.id for gap in unchanged.gaps] == [gap.id for gap in prior.gaps]
    assert "Vendor directory analytics" not in {item.title for item in unchanged.requirements}

    revised = asyncio.run(analyze(ExpandingModel(), sources, progress, previous=prior, new_source_ids={update.id}))
    assert {gap.decision for gap in revised.gaps} == (
        {gap.decision for gap in prior.gaps} - {"Acceptance criteria"}
        | {"Accessibility target", "Supplier portal URL"}
    )


def test_accepted_recommendation_is_preserved_when_analysis_renames_the_requirement():
    from app.repositories.specifications import accepted_recommendations, reviewed_analysis

    original, _ = invoke(ScriptedModel())
    tip = original.recommendations[0]
    reviews = {tip.id: {"state": "considered", "modification": None}}
    reviews[tip.id]["accepted"] = accepted_recommendations(original, reviews)[tip.id]

    renamed = original.requirements[0].model_copy(update={"id": "RQ-renamed", "title": "Accessible listing"})
    new_run = original.model_copy(update={
        "requirements": [renamed],
        "recommendations": [],
        "gaps": [
            original.gaps[0].model_copy(update={
                "id": f"GAP-{index}", "decision": decision, "related_requirement_ids": [renamed.id],
            })
            for index, decision in enumerate(("Payment method", "Delivery area", "Menu items"))
        ],
    })
    accepted = reviewed_analysis(new_run, reviews)
    assert accepted.requirements[0].status == "confirmed"
    assert tip.explanation in accepted.requirements[0].description
    saved_tip = next(item for item in accepted.recommendations if item.id == tip.id)
    assert saved_tip.requirement_id == renamed.id
    assert accepted.gaps == new_run.gaps
    reopened = reviewed_analysis(new_run, {tip.id: {"state": "rejected", "modification": None}})
    assert reopened.requirements[0].status == "unclear" and reopened.gaps


def test_missing_food_shop_decisions_have_actionable_suggestions_on_saved_results():
    from app.ai.models import Gap
    from app.repositories.specifications import reviewed_analysis

    result, _ = invoke(ScriptedModel())
    template = result.gaps[0].model_dump()
    gaps = [
        Gap.model_validate(template | {"id": f"GAP-{i}", "decision": decision})
        for i, decision in enumerate(("Menu items", "Payment method", "Delivery area"))
    ]
    saved = result.model_copy(update={"gaps": gaps, "recommendations": []})
    reviewed = reviewed_analysis(saved, {})
    suggestions = {item.requirement_id: item.title for item in reviewed.recommendations
                   if item.title != "Defer this decision"}
    assert [suggestions[item.id] for item in gaps] == [
        "Use an owner-managed catalog", "Use hosted checkout", "Let the owner configure fulfillment",
    ]
    assert reviewed.gaps == gaps

def test_recommendations_do_not_repeat_checkout_across_unrelated_decisions():
    from app.ai.agents.recommendation import cover_open_decisions

    result, _ = invoke(ScriptedModel())
    gaps = [
        result.gaps[0].model_copy(update={
            "id": f"GAP-{i}", "decision": decision,
            "question": "What details are needed for checkout?",
        })
        for i, decision in enumerate(("Payment method", "Refund policy", "Receipt content", "Payment gateway"))
    ]
    fallback, = cover_open_decisions([], gaps, [])
    assert fallback.requirement_id == gaps[0].id
    stale = fallback.model_copy(update={"id": "REC-old", "requirement_id": gaps[1].id})
    refund = fallback.model_copy(update={
        "id": "REC-refund", "requirement_id": gaps[1].id, "title": "Refund within seven days",
        "explanation": "Allow refund requests within seven days of purchase.",
    })
    duplicate = refund.model_copy(update={
        "id": "REC-duplicate", "requirement_id": gaps[2].id, "title": "Seven-day refunds",
    })
    assert cover_open_decisions([], gaps, [stale, refund, duplicate]) == [refund, fallback]


def test_saved_specification_has_distinct_audience_and_scope_suggestions():
    from app.repositories.specifications import reviewed_analysis

    result, _ = invoke(ScriptedModel())
    gaps = [
        result.gaps[0].model_copy(update={"id": f"GAP-{i}", "decision": decision})
        for i, decision in enumerate(("Target audience for the website", "Project Scope", "Receipt content"))
    ]
    saved = result.model_copy(update={"gaps": gaps, "recommendations": []})
    visible = reviewed_analysis(saved, {})
    suggestions = {item.requirement_id: item for item in visible.recommendations}
    assert suggestions[gaps[0].id].title == "Focus on the people who use the site directly"
    assert suggestions[gaps[1].id].title == "Define the first release around the confirmed workflow"
    assert gaps[2].id not in suggestions
    assert visible.gaps == gaps


def test_required_topics_stop_appearing_when_confirmed():
    from app.brief.document import generate_document

    request = Source(
        id="request",
        text=REQUEST + " The audience is independent vendors. Scope is listings only, with no checkout.",
    )

    class DefinedTopics(ScriptedModel):
        async def complete(self, system, payload):
            result = json.loads(await super().complete(system, payload))
            if "BriefReady's Extractor" in system:
                for kind, title, quote in (
                    ("audience", "Target Audience", "The audience is independent vendors."),
                    ("scope", "Project Scope", "Scope is listings only, with no checkout."),
                ):
                    result["requirements"].append(result["requirements"][0] | {
                        "kind": kind, "title": title, "description": quote,
                        "evidence": {"source_id": request.id, "quote": quote},
                    })
            return json.dumps(result)

    async def progress(_stage):
        pass

    result = asyncio.run(analyze(DefinedTopics(), [request], progress))
    assert not {"audience", "scope"} & {gap.kind for gap in result.gaps}
    document = generate_document(result)
    for title, expected in (
        ("Target Audience", "The audience is independent vendors."),
        ("Project Scope", "Scope is listings only, with no checkout."),
    ):
        index = next(i for i, node in enumerate(document.content)
                     if node.type == "heading" and node.content[0].text == title)
        assert document.content[index + 1].content[0].text == expected


def test_deferral_suggestions_leave_questions_open():
    from app.ai.models import Recommendation
    from app.repositories.specifications import reviewed_analysis

    result, _ = invoke(ScriptedModel())
    gap = next(item for item in result.gaps if item.kind == "scope")
    old = Recommendation(
        id="REC-deferred", requirement_id=gap.id, title="Defer this decision",
        explanation="Omit the unresolved detail from the current scope.",
        reason="There is no concrete choice.", benefit="The work can proceed.",
        trade_offs="A decision is needed later.",
    )
    saved = result.model_copy(update={"recommendations": [old]})
    for reviews in ({}, {old.id: {
        "state": "considered",
        "accepted": {"recommendation": old.model_dump(), "gap": gap.model_dump()},
    }}):
        reviewed = reviewed_analysis(saved, reviews)
        assert gap in reviewed.gaps
        assert all(item.id != old.id for item in reviewed.recommendations)
        assert any(item.requirement_id == gap.id for item in reviewed.recommendations)

def test_initial_review_has_seven_items_without_adding_confirmed_requirements():
    from app.ai.agents.gap_finder import fill_initial_review

    result, _ = invoke(ScriptedModel())
    assert len(result.requirements) + len(result.gaps) == 7
    assert len(result.requirements) == 1
    assert all(gap.status == "missing" and gap.evidence is None for gap in result.gaps)
    assert fill_initial_review(result.requirements, result.gaps) == result.gaps


def test_scope_change_can_reduce_review_below_the_initial_minimum():
    old, _ = invoke(ScriptedModel())
    update = Source(id="update-1", text="Scope is limited to the vendor listing.")

    class NarrowScope(ScriptedModel):
        async def complete(self, system, payload):
            result = json.loads(await super().complete(system, payload))
            if "BriefReady's Extractor" in system:
                result["requirements"].append(result["requirements"][0] | {
                    "title": "Project Scope", "description": update.text, "kind": "scope",
                    "evidence": {"source_id": update.id, "quote": update.text},
                })
            if "BriefReady's Gap Finder" in system:
                result["gaps"] = []
            return json.dumps(result)

    async def progress(_stage):
        pass

    result = asyncio.run(analyze(NarrowScope(), [Source(id="request", text=REQUEST), update],
                                 progress, previous=old, new_source_ids={update.id}))
    assert any(item.kind == "scope" and item.status == "confirmed" for item in result.requirements)
    assert len(result.requirements) + len(result.gaps) < 7

def test_zdr_requires_confirmation_and_never_configures_fallback(monkeypatch):
    from app.ai.provider import Groq, configured_provider

    monkeypatch.setenv("AI_PROVIDER", "groq-zdr")
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    monkeypatch.setenv("GROQ_FALLBACK", "nvidia")
    monkeypatch.setenv("NVIDIA_API_KEY", "test-fallback-key")
    monkeypatch.delenv("GROQ_ZDR_CONFIRMED", raising=False)

    with pytest.raises(RuntimeError, match="Enable ZDR"):
        configured_provider()

    monkeypatch.setenv("GROQ_ZDR_CONFIRMED", "true")
    provider = configured_provider()
    try:
        assert type(provider) is Groq
    finally:
        asyncio.run(provider.close())
