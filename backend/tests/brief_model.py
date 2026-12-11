"""Scripted inference for Phase 6 tests only."""
import json

from specification_model import SpecificationModel


UPDATE = "The launch deadline is 2027-05-01."


class BriefModel(SpecificationModel):
    async def complete(self, system, payload):
        output = json.loads(await super().complete(system, payload))
        if "BriefReady's Extractor" in system:
            data = json.loads(payload)
            for source in data["sources"]:
                if source["id"].startswith("update-") and source["text"] == UPDATE:
                    output["requirements"].append({
                        "title": "Launch deadline", "description": UPDATE, "kind": "deadline",
                        "status": "confirmed", "criticality": "high", "sub_features": [],
                        "evidence": {"source_id": source["id"], "quote": UPDATE},
                    })
        return json.dumps(output)
