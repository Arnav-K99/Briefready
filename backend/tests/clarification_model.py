"""Deterministic test model. Never loaded by the application factory."""
from copy import deepcopy
import json

from test_ai import ScriptedModel


DECISION = "Remove the vendor directory from scope."
ORIGINAL = "Build a vendor directory. Deliver an accessible vendor listing. Never build a vendor directory."


class ClarificationModel(ScriptedModel):
    def __init__(self, *, optimistic=False):
        super().__init__(conflict=True)
        self.optimistic = optimistic

    async def complete(self, system, payload):
        data = json.loads(payload)
        clarifications = [item for item in data.get("sources", []) if item["id"].startswith("clarification-")]
        if not clarifications:
            return await super().complete(system, payload)
        current = clarifications[-1]
        definitive = current["text"] == DECISION
        if "BriefReady's Extractor" in system:
            output = json.loads(await super().complete(system, payload))
            if definitive or self.optimistic:
                old = deepcopy(output["requirements"][0])
                old.update(
                    title="Vendor directory",
                    description="Build a vendor directory.",
                    kind="functional",
                    evidence={"source_id": "request", "quote": "Build a vendor directory"},
                )
                output["requirements"].append(old)
                output["requirements"].append({
                    **old,
                    "title": "Client scope decision",
                    "description": current["text"],
                    "evidence": {"source_id": current["id"], "quote": current["text"]},
                })
            return json.dumps(output)
        if "BriefReady's Skeptic" in system:
            self.calls.append("skeptic")
            # A model may omit a contradiction without supplying positive resolution evidence.
            output = {"issues": [], "contradictions": [], "resolutions": []}
            if definitive or self.optimistic:
                output["resolutions"] = [{
                    "conflict_id": data["known_conflicts"][0]["id"],
                    "effective_requirement_id": data["requirements"][-1]["id"],
                    "evidence": {"source_id": current["id"], "quote": current["text"]},
                    "explanation": "The latest client answer explicitly supersedes the contradictory scope.",
                }]
            return json.dumps(output)
        return await super().complete(system, payload)
