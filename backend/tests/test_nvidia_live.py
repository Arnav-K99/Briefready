import asyncio
import os

import pytest

from app.ai.graph import analyze
from app.ai.models import Source
from app.ai.provider import NVIDIA, NVIDIAConfig
from app.ai.timing import ANALYSIS_TIMEOUT


@pytest.mark.skipif(
    os.environ.get("BRIEFREADY_TEST_LIVE_NVIDIA") != "1" or not os.environ.get("NVIDIA_API_KEY"),
    reason="The live NVIDIA smoke test requires an explicit opt-in and NVIDIA_API_KEY.",
)
def test_live_nvidia_four_agent_smoke():
    stages = []

    async def progress(stage):
        stages.append(stage)

    async def run():
        provider = NVIDIA(NVIDIAConfig.from_env())
        try:
            async with asyncio.timeout(ANALYSIS_TIMEOUT):
                return await analyze(provider, [Source(
                    id="request",
                    text="Build a public website to help neighbours discover local market vendors. "
                         "Visitors can browse vendors and see their products. Deliver a mobile-friendly vendor directory.",
                )], progress)
        finally:
            await provider.close()

    result = asyncio.run(run())
    assert stages == ["extractor", "skeptic", "gap_finder", "recommendation"]
    assert result.requirements
    assert result.evidence_locations
