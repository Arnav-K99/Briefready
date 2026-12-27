from datetime import datetime

from pydantic import BaseModel

from app.ai.models import Analysis, Requirement
from app.ai.validation import stable_id


class Entry(BaseModel):
    id: str
    title: str
    text: str | None = None
    reference_ids: list[str]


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


def requirement_text(item: Requirement) -> str:
    detail = item.description.strip().rstrip(".")
    lines = {
        "functional": ("Required behavior", "Verify the behavior in an end-to-end test covering the main user flow."),
        "page": ("Required page behavior", "Verify the page and its actions in the relevant user flow."),
        "non_functional": ("Quality requirement", "Measure the stated target under the agreed operating conditions."),
        "interface": ("Interface requirement", "Verify data exchange and error handling at the integration boundary."),
        "acceptance": ("Acceptance condition", "Record the verification result before accepting the deliverable."),
    }
    label, check = lines.get(item.kind, ("Specification", "Review this item against the approved project scope."))
    priority = f"Priority: {item.criticality.capitalize()}."
    return f"{label}: {detail}.\n{priority}\nVerification: {check}"


def format_requirement(requirement: Requirement, prefix: str | None = None) -> Entry:
    return Entry(
        id=stable_id(prefix, requirement.id) if prefix else requirement.id,
        title=requirement.title,
        text=requirement_text(requirement),
        reference_ids=[requirement.id],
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
                      text=f"Required capability: {feature.title}.\n"
                           f"Available as part of {item.title}.\n"
                           "Verify this capability in the parent feature's end-to-end test.",
                      reference_ids=[item.id])
                for feature in item.sub_features
            )
        return result

    unresolved = [
        Entry(
            id=item.id, title=item.title, text="Status: Unresolved.\nConfirm the expected behavior before implementation.\nRecord the decision and update the acceptance criteria.",
            reference_ids=[item.id],
        )
        for item in analysis.requirements if item.status == "unclear"
    ]
    unresolved.extend(
        Entry(
            id=gap.id, title=gap.decision, text=(f"Decision needed: {gap.question}\n{gap.reason}\n"
                  "Record the agreed answer before treating this item as confirmed."),
            reference_ids=gap.related_requirement_ids,
        )
        for gap in analysis.gaps
    )
    sections = [
        Section(id="introduction", title="Introduction", entries=entries("goal")),
        Section(id="system-description", title="Overall System Description",
                entries=entries("audience", "scope", "responsibility", "deliverable", "other")),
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
