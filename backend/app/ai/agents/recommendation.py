from ..models import Gap, Recommendation, RecommendationSet, Requirement
from ..provider import Model
from ..validation import require_ids, stable_id, unique
from .common import structured


async def recommend(model: Model, requirements: list[Requirement], gaps: list[Gap]) -> list[Recommendation]:
    def validate(output: RecommendationSet) -> None:
        require_ids(sorted({item.requirement_id for item in output.recommendations}), requirements)
        unique((item.requirement_id, item.title.casefold()) for item in output.recommendations)

    output = await structured(model, "recommendation", RecommendationSet, {
        "requirements": [item.model_dump() for item in requirements],
        "gaps": [item.model_dump() for item in gaps],
    }, validate)
    return [
        Recommendation(
            id=stable_id("REC", item.requirement_id, item.title.casefold()),
            **item.model_dump(),
        )
        for item in output.recommendations
    ]
