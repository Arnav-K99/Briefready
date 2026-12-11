"""Scripted graph relationships for the emulator test harness."""
import json

from brief_model import BriefModel
from specification_model import PROJECT_REQUEST


DEPENDENCY_REQUEST = PROJECT_REQUEST + (
    " Build a vendor profile with a Photo gallery. Vendor profile depends on Vendor directory."
)


class DependencyModel(BriefModel):
    async def complete(self, system, payload):
        output = json.loads(await super().complete(system, payload))
        data = json.loads(payload)
        sources = data.get("sources", [])
        if "BriefReady's Extractor" in system and sources and sources[0]["text"] == DEPENDENCY_REQUEST:
            output["requirements"].extend([
                {
                    "title": "Vendor directory",
                    "description": "Build a vendor directory.",
                    "kind": "functional", "status": "confirmed", "criticality": "high", "sub_features": [],
                    "evidence": {"source_id": "request", "quote": "Build a vendor directory."},
                },
                {
                    "title": "Vendor profile",
                    "description": "Build a vendor profile backed by the directory.",
                    "kind": "page", "status": "confirmed", "criticality": "medium",
                    "evidence": {"source_id": "request", "quote": "Vendor profile depends on Vendor directory."},
                    "sub_features": [{
                        "title": "Photo gallery",
                        "evidence": {"source_id": "request", "quote": "Photo gallery"},
                    }],
                },
            ])
        return json.dumps(output)
