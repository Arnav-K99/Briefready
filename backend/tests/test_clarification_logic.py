import asyncio

import pytest

from app.ai.graph import analyze
from app.ai.models import Source
from clarification_model import ClarificationModel, DECISION, ORIGINAL


@pytest.mark.parametrize("answer,optimistic,expected", [
    ("We’re not sure yet.", False, False),
    ("We’re not sure yet.", True, False),
    (DECISION, False, True),
])
def test_blocking_conflict_requires_a_confirmed_answer(answer, optimistic, expected):
    model = ClarificationModel(optimistic=optimistic)
    stages = []

    async def progress(stage):
        stages.append(stage)

    async def run():
        baseline = await analyze(model, [Source(id="request", text=ORIGINAL)], progress)
        conflict = baseline.contradictions[0]
        assert conflict.affected_requirements[0].title == "Vendor listing"
        stages.clear()
        derived = await analyze(
            model, [Source(id="request", text=ORIGINAL), Source(id="clarification-1", text=answer)],
            progress, known_conflicts=baseline.contradictions, clarification_targets={"clarification-1": conflict.id},
        )
        return conflict, derived

    original, result = asyncio.run(run())
    if expected:
        assert not result.contradictions
        assert result.resolutions[0].evidence.quote == DECISION
        assert result.resolutions[0].evidence.source_id == "clarification-1"
        assert "Build a vendor directory" not in [item.evidence.quote for item in result.requirements]
        assert stages == ["extractor", "skeptic", "gap_finder", "recommendation"]
    else:
        assert result.contradictions[0].id == original.id
        assert not result.resolutions and not result.requirements
        assert stages == ["extractor", "skeptic"]
