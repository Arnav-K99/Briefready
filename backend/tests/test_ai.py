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
            output = {"recommendations": [{
                "requirement_id": data["requirements"][0]["id"],
                "title": "Keyboard accessibility review",
                "explanation": "Review the listing using only the keyboard.",
                "reason": "The listing should be accessible.",
                "benefit": "Finds focus and navigation issues.",
                "trade_offs": "Adds review time.",
            }]}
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


@pytest.mark.parametrize(("statuses", "retry_after", "delays"), [
    ((503, 200), None, [0.35]),
    ((429, 200), None, [30.0]),
    ((429, 429), "5", [5.0]),
    ((429,), "120", []),
    ((401,), None, []),
])
def test_nvidia_sdk_sends_request_and_bounds_retries(statuses, retry_after, delays, monkeypatch):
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
                with pytest.raises(ModelUnavailable, match="inference is unavailable"):
                    await provider.complete("System", "{}")

    asyncio.run(call())
    assert paths == ["/v1/chat/completions"] * len(statuses)
    assert slept == delays
