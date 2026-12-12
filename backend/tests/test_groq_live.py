import asyncio
import os

import pytest

from app.ai.graph import analyze
from app.ai.models import Source
from app.ai.provider import Groq, GroqConfig
from app.ai.timing import ANALYSIS_TIMEOUT


@pytest.mark.skipif(
    os.environ.get("BRIEFREADY_TEST_LIVE_GROQ") != "1",
    reason="The live Groq smoke test requires an explicit opt-in and GROQ_API_KEY.",
)
def test_live_groq_four_agent_smoke():
    stages = []
    request = (
        "Build a public ecommerce website with a shopping cart and Stripe Checkout. "
        "A successful payment must display an order confirmation page with the order number."
    )

    async def progress(stage):
        stages.append(stage)

    async def run():
        provider = Groq(GroqConfig.from_env())
        try:
            async with asyncio.timeout(ANALYSIS_TIMEOUT):
                return await analyze(provider, [Source(id="request", text=request)], progress)
        finally:
            await provider.close()

    result = asyncio.run(run())
    assert stages == ["extractor", "skeptic", "gap_finder", "recommendation"]
    assert result.requirements
    assert result.evidence_locations
    assert all(request[item.start:item.end] == item.quote for item in result.evidence_locations)
