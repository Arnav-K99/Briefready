from datetime import datetime

from pydantic import BaseModel

from app.ai.models import Analysis, Quote, Requirement
from app.ai.validation import stable_id


class Entry(BaseModel):
    id: str
    title: str
    text: str | None = None
    reference_ids: list[str]
    evidence: Quote | None = None


class Section(BaseModel):
    id: str
    title: str
    entries: list[Entry]


class SRS(BaseModel):
    project_id: str
    title: str
    brief_version: int
    run_id: str
    generated_at: datetime
    sections: list[Section]


def format_requirement(requirement: Requirement, prefix: str | None = None) -> Entry:
    return Entry(
        id=stable_id(prefix, requirement.id) if prefix else requirement.id,
        title=requirement.title,
        text=requirement.description,
        reference_ids=[requirement.id],
        evidence=requirement.evidence,
    )


def build_srs(analysis: Analysis, *, project_id: str, title: str, version: int,
              run_id: str, generated_at: datetime) -> SRS:
    if analysis.contradictions:
        raise ValueError("Resolve blocking contradictions before generating an SRS.")
    confirmed = sorted((item for item in analysis.requirements if item.status == "confirmed"),
                       key=lambda item: (item.title.casefold(), item.id))

    def entries(*kinds, prefix=None):
        return [format_requirement(item, prefix) for item in confirmed if item.kind in kinds]

    def technical_entries(kinds, prefix):
        result = []
        for item in confirmed:
            if item.kind not in kinds:
                continue
            result.append(format_requirement(item, prefix))
            result.extend(
                Entry(id=stable_id(prefix, item.id, feature.title.casefold()), title=feature.title,
                      reference_ids=[item.id], evidence=feature.evidence)
                for feature in item.sub_features
            )
        return result

    unresolved = [
        Entry(
            id=item.id, title=item.title, text="To be confirmed.",
            reference_ids=[item.id], evidence=item.evidence,
        )
        for item in analysis.requirements if item.status == "unclear"
    ]
    unresolved.extend(
        Entry(
            id=gap.id, title=gap.decision, text=gap.question,
            reference_ids=gap.related_requirement_ids, evidence=gap.evidence,
        )
        for gap in analysis.gaps
    )
    sections = [
        Section(id="introduction", title="Introduction", entries=entries("goal")),
        Section(id="system-description", title="Overall System Description",
                entries=entries("audience", "responsibility", "deliverable", "other")),
        Section(id="functional", title="Functional Requirements", entries=technical_entries({"functional", "page"}, "FR")),
        Section(id="non-functional", title="Non-functional Requirements",
                entries=technical_entries({"non_functional"}, "NFR")),
        Section(id="interfaces", title="External Interfaces", entries=entries("interface")),
        Section(id="constraints", title="System Constraints", entries=entries("constraint", "deadline")),
        Section(id="assumptions", title="Assumptions", entries=entries("assumption")),
        Section(id="acceptance", title="Acceptance Criteria", entries=entries("acceptance", prefix="AC")),
        Section(id="unresolved", title="Unresolved Decisions", entries=unresolved),
    ]
    return SRS(project_id=project_id, title=title, brief_version=version, run_id=run_id,
               generated_at=generated_at, sections=sections)
