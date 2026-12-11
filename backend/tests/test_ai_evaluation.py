"""Opt-in release evaluation of synthetic requests against the live provider."""
import asyncio
import csv
import os
from pathlib import Path

import pytest

from app.ai.graph import analyze
from app.ai.models import Source
from app.ai.provider import NVIDIA, NVIDIAConfig
from app.ai.timing import ANALYSIS_TIMEOUT

with (Path(__file__).parent / "fixtures" / "ai-evaluation.tsv").open(encoding="utf-8") as fixture:
    CASES = list(csv.DictReader(fixture, delimiter="\t"))


@pytest.mark.parametrize("case", CASES, ids=[case["id"] for case in CASES])
def test_live_evaluation(case):
    if os.environ.get("BRIEFREADY_TEST_LIVE_EVALUATION") != "1":
        pytest.skip("Live evaluation requires explicit opt-in.")
    config = NVIDIAConfig.from_env()
    if config is None:
        pytest.fail("Set NVIDIA_API_KEY for live evaluation.")

    async def progress(stage):
        stages.append(stage)

    async def run():
        provider = NVIDIA(config)
        try:
            async with asyncio.timeout(ANALYSIS_TIMEOUT):
                return await analyze(provider, [Source(id="request", text=case["request"])], progress)
        finally:
            await provider.close()

    stages = []
    result = asyncio.run(run())
    assert stages[:2] == ["extractor", "skeptic"]
    for item in result.evidence_locations:
        assert case["request"][item.start:item.end] == item.quote
    if case["expected_gate"] == "blocked":
        assert result.contradictions, case["review_focus"]
    else:
        assert not result.contradictions, case["review_focus"]
    if result.contradictions:
        assert len(stages) == 2 and not result.requirements and not result.recommendations
    else:
        assert stages[2:] == ["gap_finder", "recommendation"]
        if case["expected_gate"] == "clear":
            assert result.requirements and result.evidence_locations, case["review_focus"]
        if case["expected_gate"] == "review":
            assert result.gaps or result.issues, case["review_focus"]
