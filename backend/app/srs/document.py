import re
from datetime import datetime

from pydantic import BaseModel, Field

from app.ai.models import Analysis, Requirement
from app.ai.validation import stable_id
from app.dependencies.graph import build_graph


CURRENT_FORMAT = 5


class Block(BaseModel):
    label: str
    text: str | None = None
    items: list[str] = Field(default_factory=list)
    ordered: bool = False


class Entry(BaseModel):
    id: str
    title: str
    text: str | None = None
    reference_ids: list[str] = Field(default_factory=list)
    blocks: list[Block] = Field(default_factory=list)


class Section(BaseModel):
    id: str
    title: str
    summary: str | None = None
    entries: list[Entry]


class SRS(BaseModel):
    project_id: str
    title: str
    brief_version: int
    run_id: str
    generated_at: datetime
    format_version: int = 2
    sections: list[Section]


def note(code: str, title: str, text: str) -> Entry:
    return Entry(id=code, title=title, text=text)


def requirement(item: Requirement) -> Entry:
    return Entry(id=item.id, title=item.title, text=item.description, reference_ids=[item.id])


def sentence(text: str) -> str:
    return text if text.endswith((".", "?", "!")) else f"{text}."


def feature(item: Requirement, related_gaps: list[str], prerequisites: list[str]) -> Entry:
    capabilities = list(dict.fromkeys(part.title for part in item.sub_features))
    behavior = []
    flow = []
    for statement in re.split(r"(?<=[.!?])\s+|\n+", item.description):
        if re.match(r"^(?:when|after|before|once|if) ", statement, re.IGNORECASE):
            flow.append(sentence(statement))
        elif statement:
            behavior.append(sentence(statement))

    paragraphs = [" ".join(behavior or flow)]
    checks = []
    if re.search(r"\bstripe\b", item.description, re.IGNORECASE) and re.search(
        r"\b(?:usd|u\.s\. dollars?|us dollars?)\b", item.description, re.IGNORECASE
    ):
        checks.append(
            "Run a USD payment in a test environment and inspect the payment record in Stripe. "
            "Check that Stripe handled the payment and that the currency on the payment record is USD."
        )
        paragraphs.append(
            "The integration must preserve the payment currency as the transaction moves between the application "
            "and Stripe. During review, compare the currency submitted by the application with the corresponding "
            "transaction recorded in Stripe to confirm that both sides agree."
        )
        if re.search(
            r"\b(?:sole|only|exclusive)\s+(?:payment\s+)?(?:processor|provider|gateway)\b"
            r"|\b(?:only Stripe|Stripe (?:only|exclusively))\b",
            item.description, re.IGNORECASE,
        ):
            checks.append(
                "Review each in-scope payment entry point for consistency with the single-provider rule. "
                "Follow each route far enough to confirm that it sends the payment to Stripe and does not expose another provider."
            )

    if re.search(r"\b(?:browse|directory|listings?)\b", item.description, re.IGNORECASE):
        checks.append(
            "Prepare several records that belong in the stated browsing scope. Open the feature and compare what "
            "appears with those records. Include a case with no matching records and confirm with stakeholders "
            "what the user should see in that case."
        )
    if re.search(r"\b(?:get in touch|contact (?:the |a )?(?:vendors?|sellers?|owners?))\b",
                 item.description, re.IGNORECASE):
        checks.append(
            "Check the contact path from two distinct records. Confirm each path leads to the party associated "
            "with the selected record. If contact information is unavailable, use the test to agree which "
            "message or next step should be shown."
        )
    if capabilities:
        checks.append(
            f"Exercise the recorded parts of {item.title} ({', '.join(capabilities)}). "
            "Capture a result for each part and check that the outcome remains available when the parts are used together."
        )
    if flow:
        checks.append(
            "Reproduce each documented trigger, starting from the relevant project state. "
            "Record the actual response and compare it with the specified outcome for that trigger."
        )
    if item.kind == "page" or re.search(r"\b(?:list of|required) pages\b", item.title, re.IGNORECASE):
        paragraphs.append(
            "The named pages define the navigation and delivery scope for this requirement. During review, "
            "open each required page through its intended entry point and check that its stated content "
            "or action is available. If the baseline leaves navigation or access rules open, record those "
            "decisions separately from the page inventory."
        )
    if not checks:
        checks.append(
            f"Choose an in-scope example that exercises {item.title} and walk it through to completion. "
            "Record the starting state, the action taken, and the visible result. "
            "Use the confirmed behavior above as the comparison point during review."
        )

    if capabilities:
        paragraphs.append(
            f"The confirmed parts of this feature are {', '.join(capabilities)}. "
            "Review them together to check that the complete feature is covered."
        )
    if prerequisites:
        paragraphs.append(
            f"This feature depends on {', '.join(prerequisites)}. "
            "Include the prerequisite in the test setup so the feature can be checked in its intended context."
        )

    # Sparse approved records still need a separate, readable review paragraph.
    if len(paragraphs) == 1:
        paragraphs.append(checks.pop(0))
    blocks = [Block(label="Verification", text="\n\n".join(checks))] if checks else []
    if flow and behavior:
        blocks.insert(0, Block(label="Response sequence", text="\n\n".join(flow)))
    if related_gaps:
        blocks.append(Block(label="Decisions to confirm", text="\n\n".join(related_gaps)))
    return Entry(
        id=stable_id("FR", item.id),
        title=item.title,
        text="\n\n".join(paragraphs),
        reference_ids=[item.id],
        blocks=[Block(label="Priority", text=item.criticality.capitalize()), *blocks],
    )


def quality(item: Requirement, related_gaps: list[str]) -> Entry:
    paragraphs = [sentence(item.description)]
    subject = f"{item.title} {item.description}"
    if re.search(r"\b(?:responsive|phones?|mobile)\b", subject, re.IGNORECASE):
        paragraphs.append(
            "Review the primary screens at an agreed phone viewport. Walk through the in-scope actions and "
            "record whether the content remains readable and controls can be used throughout the flow. "
            "Confirm target devices and viewport sizes where the approved baseline leaves them open."
        )
    elif re.search(r"\b(?:availability|uptime|offline)\b", subject, re.IGNORECASE):
        paragraphs.append(
            "Check whether the main user-facing paths stay available during a representative busy period. "
            "Record failed or interrupted requests alongside the observed workload. If a numerical availability "
            "target or measurement period is still open, agree it before declaring a pass."
        )
    else:
        paragraphs.append(
            f"Evaluate {item.title} using a representative workload or usage scenario, with the relevant environment "
            "and starting conditions recorded. Capture the observed result alongside the agreed target so reviewers can "
            "tell whether the evidence supports acceptance."
        )
    return Entry(
        id=stable_id("NFR", item.id), title=item.title, text="\n\n".join(paragraphs),
        reference_ids=[item.id],
        blocks=[Block(label="Priority", text=item.criticality.capitalize()), *(
            [Block(label="Decisions to confirm", text="\n\n".join(related_gaps))] if related_gaps else []
        )],
    )


def build_srs(analysis: Analysis, *, project_id: str, title: str, version: int,
              run_id: str, generated_at: datetime) -> SRS:
    if analysis.contradictions:
        raise ValueError("Resolve blocking contradictions before generating an SRS.")
    confirmed = sorted((item for item in analysis.requirements if item.status == "confirmed"),
                       key=lambda item: (item.title.casefold(), item.id))
    features = [item for item in confirmed if item.kind in {"functional", "page"}]
    quality_goals = [item for item in confirmed if item.kind == "non_functional"]
    graph = build_graph(analysis, project_id=project_id, title=title, version=version,
                        run_id=run_id, generated_at=generated_at)
    nodes = {item.id: item for item in graph.nodes}
    dependencies = [
        Entry(id=edge.id, title=f"{nodes[edge.source].title} → {nodes[edge.target].title}",
              text=f"{nodes[edge.source].title} is an explicit prerequisite for {nodes[edge.target].title}.",
              reference_ids=list(dict.fromkeys([nodes[edge.source].requirement_id, nodes[edge.target].requirement_id])))
        for edge in graph.edges if edge.kind == "prerequisite"
    ]

    prerequisites: dict[str, list[str]] = {}
    for edge in graph.edges:
        if edge.kind == "prerequisite":
            source, target = nodes[edge.source], nodes[edge.target]
            prerequisites.setdefault(target.requirement_id, []).append(source.title)

    related_gaps: dict[str, list[str]] = {}
    for gap in analysis.gaps:
        for requirement_id in gap.related_requirement_ids:
            related_gaps.setdefault(requirement_id, []).append(f"{gap.question} {sentence(gap.reason)}")

    def requirements(*kinds: str) -> list[Entry]:
        return [requirement(item) for item in confirmed if item.kind in kinds]

    def coverage(code: str, heading: str, text: str, *kinds: str) -> list[Entry]:
        return requirements(*kinds) or [note(code, heading, text)]

    open_items = [
        Entry(id=item.id, title=item.title,
              text="Status: Unresolved. Confirm the intended behavior and its limits before treating this item as implementation scope.",
              reference_ids=[item.id])
        for item in analysis.requirements if item.status == "unclear"
    ]
    open_items.extend(
        Entry(id=gap.id, title=gap.decision, text=gap.question,
              reference_ids=gap.related_requirement_ids,
              blocks=[Block(label="Why this matters", text=gap.reason)])
        for gap in analysis.gaps
    )

    sections = [
        Section(id="introduction", title="Introduction",
                summary=f"This specification describes the approved requirements baseline for {title}.",
                entries=[
                    *coverage("purpose", "Purpose", "The baseline has no separate confirmed product objective. Confirm the expected outcome before defining success metrics.", "goal"),
                    note("conventions", "Document conventions", "Numbered subsections refer to positions in this edition. Reference IDs identify the corresponding specification records. Verification procedures describe how to collect evidence, and open decisions require confirmation before implementation."),
                    note("readers", "Audience and reading guide", "Project stakeholders should review scope and open decisions. Designers and engineers should use the system features and interface chapters. Testers should start with acceptance and traceability."),
                    note("references", "Baseline references", f"Approved Project Brief version {version} and its completed specification analysis. The source references identify requirements without embedding the original client request."),
                ]),
        Section(id="system-description", title="Overall Description",
                summary="Defines the product boundaries, audience, and confirmed delivery responsibilities.",
                entries=[
                    *coverage("scope", "Product scope", "An explicit product boundary is not yet documented. Use the confirmed capabilities in System Features and resolve any open scope decisions.", "scope"),
                    *coverage("audience", "User classes", "User roles, permissions, and differences in access require confirmation wherever they are not defined by a specific feature.", "audience"),
                    Entry(id="product-functions", title="Product functions",
                          text="The capabilities below define the functional baseline. See System Features for the specification and checks.",
                          blocks=[Block(label="Confirmed capabilities", items=[item.title for item in features] or ["No functional capabilities are confirmed."])]),
                    *coverage("delivery", "Delivery and documentation", "Delivery ownership, handover materials, and operating instructions are open unless explicitly agreed in the project baseline.", "responsibility", "deliverable", "other"),
                ]),
        Section(id="interfaces", title="External Interface Requirements",
                summary="Records confirmed integrations and identifies any interface contract details still needed.",
                entries=[
                    *coverage("interfaces", "Confirmed interfaces", "No external interface is confirmed. A provider, API, device integration, or communication protocol requires an explicit project decision.", "interface"),
                    note("interface-contract", "Interface contract review", "For each approved integration, agree the initiating party, inputs, outputs, response and failure handling. Record interface versions and environment assumptions before implementing a connector."),
                ]),
        Section(id="functional", title="System Features",
                summary="Each feature describes its confirmed behavior and how to verify it. Documented response sequences and unresolved decisions appear with the relevant feature.",
                entries=[feature(item, related_gaps.get(item.id, []), prerequisites.get(item.id, [])) for item in features] or [
                    note("functional", "Functional baseline", "No system feature is confirmed. Resolve the feature decisions before writing implementation tasks or accepting functional coverage.")
                ]),
        Section(id="non-functional", title="Non-functional Requirements",
                summary="Defines confirmed quality goals and the evidence needed to verify them.",
                entries=[*(quality(item, related_gaps.get(item.id, [])) for item in quality_goals),
                         note("quality-coverage", "Quality coverage review", "Review performance, availability, privacy, security, accessibility, and maintainability for relevance. For applicable areas, agree observable targets and test conditions. This review does not assign new contractual thresholds.")]),
        Section(id="constraints", title="Operating Environment and Constraints",
                summary="Separates confirmed implementation boundaries and deadlines from decisions the team still needs to make.",
                entries=[
                    *coverage("constraints", "Confirmed constraints", "No environment or implementation constraint is confirmed. Confirm supported platforms and operating conditions before committing to a test matrix.", "constraint", "deadline"),
                    note("environment", "Deployment and operating readiness", "Record target environments and supported devices or clients when agreed. Document any delivery dependencies that could change a milestone or restrict where the solution can run."),
                ]),
        Section(id="assumptions", title="Assumptions and Dependencies",
                summary="Documents explicit premises and prerequisite relationships. The order of feature listings does not imply a dependency.",
                entries=[
                    *coverage("assumptions", "Assumptions", "No additional assumption is part of the baseline. Confirm assumptions before using them to estimate cost, schedule, or implementation effort.", "assumption"),
                    *(dependencies or [note("dependencies", "Prerequisites", "No explicit dependency between confirmed features was identified. Confirm any implementation prerequisite during technical planning.")]),
                ]),
        Section(id="data", title="Data and Business Rules",
                summary="Identifies data decisions and rules that affect behavior across features.",
                entries=[
                    note("data-inventory", "Data inventory", "Identify the data created, read, updated, or removed by each confirmed feature. Validate the entities, fields, ownership, and access rules against the project baseline before finalizing a storage design."),
                    note("data-lifecycle", "Lifecycle and validation", "Where data handling is in scope, agree required fields, allowed changes, retention, and deletion behavior. Record missing rules as open decisions and use them to define valid and invalid test inputs."),
                    note("business-policy", "Business rule record", "Record each agreed rule with its condition, expected outcome, exceptions, and affected requirement IDs. Follow the feature-specific rules already stated in this specification."),
                ]),
        Section(id="acceptance", title="Acceptance and Verification",
                summary="Distinguishes approved acceptance criteria from the verification steps proposed for implementation review.",
                entries=[
                    *coverage("acceptance", "Approved acceptance criteria", "No standalone acceptance criteria are confirmed. Agree completion criteria before sign-off, using the confirmed requirements as coverage inputs.", "acceptance"),
                    note("test-evidence", "Verification record", "Record the requirement ID, scenario, test data, expected result, observed result, and disposition. Mark untested behavior as unverified and document failures before sign-off."),
                    note("signoff", "Review and sign-off", "Review unresolved decisions and deviations alongside the verification results. Stakeholders can use the record to confirm which deliverables satisfy the approved baseline."),
                ]),
        Section(id="traceability", title="Requirements Traceability",
                summary="Connects the confirmed specification records to verification and controlled change.",
                entries=[
                    Entry(id="trace-index", title="Confirmed requirement index",
                          blocks=[Block(label="Source record and requirement", items=[
                              f"{item.id} · {item.title}" for item in confirmed
                          ] or ["No confirmed requirement records."])]),
                    note("change-control", "Baseline change control", "For each proposed change, record the affected IDs and impact on scope, interfaces, verification, and delivery. Review the change before generating a new approved baseline."),
                ]),
        Section(id="unresolved", title="Unresolved Decisions",
                summary="Decisions in this chapter remain open and do not define confirmed implementation scope.",
                entries=open_items or [note("decisions", "Open decisions", "No open decision is recorded for this analysis. Revisit this chapter when scope or acceptance criteria change.")]),
        Section(id="appendices", title="Appendices",
                summary="Reference terms and an analysis model derived from confirmed capabilities.",
                entries=[
                    Entry(id="glossary", title="Glossary", blocks=[Block(label="Document terms", items=[
                        "SRS · Software Requirements Specification",
                        "Baseline · The agreed Project Brief version this document references",
                        "Acceptance criterion · An agreed condition for accepting a deliverable",
                        "Traceability · The link between a requirement and the evidence used to verify it",
                    ])]),
                    Entry(id="analysis-model", title="Capability model",
                          text="Each entry lists a confirmed capability and its recorded parts. The model describes scope rather than a physical database schema.",
                          blocks=[Block(label=item.title, items=[child.title for child in item.sub_features],
                                        text=None if item.sub_features else "No sub-features are specified.")
                                  for item in features]),
                ]),
    ]
    return SRS(project_id=project_id, title=title, brief_version=version, run_id=run_id,
               generated_at=generated_at, format_version=CURRENT_FORMAT, sections=sections)
