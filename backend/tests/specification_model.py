"""A scripted model for Phase 5 tests only."""
import json

from clarification_model import ClarificationModel, ORIGINAL
from test_ai import ScriptedModel


PROJECT_REQUEST = "Build a vendor directory. Deliver an accessible vendor listing. Include a contact page."
ANSWER = "Use WCAG AA as the accessibility acceptance criterion."
CONFLICTING = "Never build a vendor directory."


class SpecificationModel(ScriptedModel):
    def __init__(self, *, functional_listing=False):
        super().__init__()
        self.functional_listing = functional_listing
        self.phase4 = ClarificationModel()

    async def complete(self, system, payload):
        data = json.loads(payload)
        sources = data.get("sources", [])
        if sources and sources[0]["text"] == ORIGINAL:
            return await self.phase4.complete(system, payload)
        if not sources and "Recommendation Agent" in system:
            if any(item["title"] == "Vendor listing" for item in data["requirements"]):
                result = json.loads(await super().complete(system, payload))
                for gap in data.get("gaps", []):
                    if gap["status"] == "missing":
                        result["recommendations"].append({
                            "requirement_id": gap["id"],
                            "title": "Use WCAG AA for the listing",
                            "explanation": ANSWER,
                            "reason": "The listing needs a measurable accessibility target.",
                            "benefit": "Provides clear acceptance criteria.",
                            "trade_offs": "Requires accessibility verification.",
                        })
                return json.dumps(result)
            return await self.phase4.complete(system, payload)
        responses = [item for item in sources if item["id"].startswith("response-")]
        definitive = next((item for item in responses if item["text"] == ANSWER), None)
        incompatible = next((item for item in responses if item["text"] == CONFLICTING), None)
        output = json.loads(await super().complete(system, payload))
        if "BriefReady's Extractor" in system:
            if self.functional_listing:
                output["requirements"][0]["kind"] = "functional"
            output["requirements"].append({
                "title": "Contact page", "description": "Include a contact page.", "kind": "page",
                "status": "confirmed", "criticality": "low", "sub_features": [],
                "evidence": {"source_id": "request", "quote": "Include a contact page"},
            })
            if definitive:
                output["requirements"].append({
                    "title": "Accessibility acceptance criterion", "description": ANSWER, "kind": "acceptance",
                    "status": "confirmed", "criticality": "high", "sub_features": [],
                    "evidence": {"source_id": definitive["id"], "quote": definitive["text"]},
                })
        elif "BriefReady's Skeptic" in system and incompatible:
            output["contradictions"] = [{
                "category": "scope",
                "first": {"source_id": "request", "quote": "Build a vendor directory"},
                "second": {"source_id": incompatible["id"], "quote": incompatible["text"]},
                "requirement_ids": [data["requirements"][0]["id"]],
                "question": "Should the project include the vendor directory?",
                "explanation": "The response conflicts with the request.",
            }]
        elif "BriefReady's Gap Finder" in system and definitive:
            output["gaps"] = []
            output["answered"] = [
                {"question_id": item["question_id"], "requirement_id": requirement["id"]}
                for item in data.get("prior_questions_with_answers", [])
                for requirement in data["requirements"]
                if requirement["evidence"]["source_id"] == item["answer_source_id"]
            ]
        return json.dumps(output)
