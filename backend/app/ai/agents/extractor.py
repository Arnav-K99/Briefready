from ..models import Extraction, Requirement, Source
from ..provider import Model
from ..validation import restore_exact_quote, stable_id, unique
from .common import structured


def requirement_id(candidate):
    return stable_id("RQ", candidate.kind, candidate.evidence.source_id, candidate.evidence.quote,
                     candidate.title.casefold())


async def extract(model: Model, sources: list[Source]) -> list[Requirement]:
    def validate(output: Extraction) -> None:
        for item in output.requirements:
            restore_exact_quote(item.evidence, sources)
            unique(feature.title.casefold() for feature in item.sub_features)
            for feature in item.sub_features:
                restore_exact_quote(feature.evidence, sources)
        unique(requirement_id(item) for item in output.requirements)

    output = await structured(model, "extractor", Extraction, {
        "sources": [source.model_dump() for source in sources],
    }, validate)
    return [Requirement(id=requirement_id(item), **item.model_dump()) for item in output.requirements]
