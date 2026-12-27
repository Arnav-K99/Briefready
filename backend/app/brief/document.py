import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.ai.models import Analysis, Kind


class Mark(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    type: Literal["bold", "italic"]


NodeType = Literal["doc", "paragraph", "heading", "bulletList", "orderedList", "listItem", "text", "hardBreak"]


class Node(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    type: NodeType
    content: list["Node"] | None = Field(default=None, max_length=300)
    attrs: dict[str, int] | None = None
    marks: list[Mark] | None = Field(default=None, max_length=2)
    text: str | None = Field(default=None, max_length=32000)


BLOCKS = {"heading", "paragraph", "bulletList", "orderedList"}
INLINE = {"text", "hardBreak"}
ALLOWED_CHILDREN = {
    "doc": BLOCKS, "heading": INLINE, "paragraph": INLINE,
    "bulletList": {"listItem"}, "orderedList": {"listItem"}, "listItem": BLOCKS,
}


def validate_document(doc: Node) -> Node:
    serialized = doc.model_dump_json(exclude_none=True)
    if doc.type != "doc" or len(serialized.encode()) > 240_000:
        raise ValueError("Send a Project Brief document within the size limit.")
    queue = [(doc, 0)]
    count = 0
    visible_text = False
    while queue:
        node, depth = queue.pop()
        count += 1
        if depth > 12 or count > 3000:
            raise ValueError("The document has too many nested blocks.")
        if node.type == "text":
            if not node.text or node.content is not None or node.attrs is not None:
                raise ValueError("Invalid text node.")
            visible_text |= bool(node.text.strip())
        elif node.text is not None or node.marks:
            raise ValueError("Text and formatting must be inside text nodes.")
        if node.type == "heading":
            if node.attrs not in ({"level": 2}, {"level": 3}):
                raise ValueError("Use heading level 2 or 3 inside the Brief.")
        elif node.type == "orderedList":
            if node.attrs is not None and (
                set(node.attrs) != {"start"} or not 1 <= node.attrs["start"] <= 10000
            ):
                raise ValueError("Ordered list start is out of range.")
        elif node.attrs is not None:
            raise ValueError("This block does not accept attributes.")
        children = node.content or []
        if node.type in {"doc", "bulletList", "orderedList", "listItem"} and not children:
            raise ValueError("A document or list cannot be empty.")
        if node.type == "listItem" and children[0].type != "paragraph":
            raise ValueError("A list item must start with a paragraph.")
        allowed = ALLOWED_CHILDREN.get(node.type, set())
        if any(child.type not in allowed for child in children):
            raise ValueError("Invalid content for this block.")
        queue.extend((child, depth + 1) for child in children)
    if not visible_text:
        raise ValueError("Enter text before saving the Brief.")
    return doc


def text_node(value: str) -> Node:
    return Node(type="text", text=value)


def paragraph(value: str) -> Node:
    return Node(type="paragraph", content=[text_node(value)])


def generate_document(analysis: Analysis) -> Node:
    confirmed = [item for item in analysis.requirements if item.status == "confirmed"]

    def select(*kinds: Kind) -> list[str]:
        return list(dict.fromkeys(item.description for item in confirmed if item.kind in kinds))

    pages = [
        item.description + (
            " " + " Included: " + ", ".join(feature.title for feature in item.sub_features) + "."
            if item.sub_features else ""
        )
        for item in confirmed if item.kind in {"page", "functional"}
    ]
    unresolved = list(dict.fromkeys([
        *(item.title for item in analysis.requirements if item.status == "unclear"),
        *(item.decision for item in analysis.gaps),
    ]))
    checklist_title = "Deliverables Checklist"
    features = {}
    for item in confirmed:
        if item.kind not in {"functional", "page"}:
            continue
        description = re.sub(r"^[^:]+:\s*", "", item.description.strip()).removesuffix(".")
        parts = re.split(r",\s*(?:and\s+)?", description)
        is_list = (len(parts) >= 3 and not re.search(r"[.!?;:]", description)
                   and all(0 < len(part.split()) <= 6 for part in parts))
        names = [feature.title for feature in item.sub_features] or (parts if is_list else [item.title])
        for name in names:
            if "(optional)" in name.casefold():
                continue
            features.setdefault(name.casefold(), name[:1].upper() + name[1:])
    checklist = list(features.values())
    sections = [
        ("Project Overview", select("goal") or select("other")),
        ("Project Objective", select("goal")),
        ("Target Audience", select("audience")),
        ("Project Scope", select("scope", "constraint", "page")),
        ("Required Pages and Features", pages),
        ("Functional Expectations", select("functional")),
        ("Non-functional Expectations", select("non_functional")),
        ("Content Responsibilities", select("responsibility")),
        ("Deliverables", [item.name for item in analysis.deliverables if item.status == "confirmed"]),
        (checklist_title, checklist),
        ("Deadline and Milestones", select("deadline")),
        ("Definition of Done", select("acceptance")),
        ("Unresolved Decisions", [f"{name} — To be confirmed" for name in unresolved]),
    ]
    content = []
    for title, values in sections:
        content.append(Node(type="heading", attrs={"level": 2}, content=[text_node(title)]))
        if values and (len(values) > 1 or title == checklist_title):
            content.append(Node(type="bulletList", content=[
                Node(type="listItem", content=[paragraph(value)]) for value in values
            ]))
        else:
            empty = "No confirmed functional features yet." if title == checklist_title else "To be confirmed"
            content.append(paragraph(values[0] if values else empty))
    return validate_document(Node(type="doc", content=content))
