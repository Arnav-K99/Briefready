import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.ai.models import Analysis, Kind, Requirement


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


def heading(title: str, level: int = 2) -> Node:
    return Node(type="heading", attrs={"level": level}, content=[text_node(title)])


def bullet_list(values: list[str]) -> Node:
    return Node(type="bulletList", content=[
        Node(type="listItem", content=[paragraph(value)]) for value in values
    ])


def brief_sentence(text: str) -> str:
    value = text.strip()
    return value[:1].upper() + value[1:] + ("" if value.endswith((".", "!", "?")) else ".")


def checklist_items(requirements: list[Requirement], shared_page_detail: str | None = None) -> dict[str, str]:
    entries: dict[str, str] = {}
    for item in requirements:
        description = re.sub(r"^Core module:\s*", "", item.description, flags=re.IGNORECASE).strip()
        list_text = re.sub(r"^[^:]+:\s*", "", item.description.strip()).removesuffix(".")
        parts = re.split(r",\s*(?:and\s+)?", list_text)
        is_list = (len(parts) >= 3 and not re.search(r"[.!?;:]", list_text)
                   and all(0 < len(part.split()) <= 6 for part in parts))
        names = [feature.title for feature in item.sub_features] or (parts if is_list else [item.title])
        if names == [item.title] and "(optional)" not in item.title.casefold():
            name = item.title
            short = name
            detail = re.sub(r"^an?\s+", "", description, flags=re.IGNORECASE).rstrip(".")
            if shared_page_detail is None and detail.casefold() != name.casefold():
                if detail.casefold().startswith(name.casefold() + " "):
                    short = brief_sentence(detail)
                else:
                    short = f"{name} — {description}"
            entries.setdefault(name.casefold(), short)
        else:
            for name in names:
                if "(optional)" not in name.casefold():
                    entries.setdefault(name.casefold(), name[:1].upper() + name[1:])
    return entries


def shared_page_requirements(pages: list[Requirement]) -> str | None:
    if len(pages) < 2:
        return None
    details = []
    for page in pages:
        match = re.fullmatch(
            rf"Baseline information architecture includes an? {re.escape(page.title)} with (.+)",
            page.description, flags=re.IGNORECASE,
        )
        if not match:
            return None
        details.append(match[1].rstrip("."))
    return details[0] if all(detail.casefold() == details[0].casefold() for detail in details) else None


def generate_document(analysis: Analysis) -> Node:
    confirmed = [item for item in analysis.requirements if item.status == "confirmed"]

    def select(*kinds: Kind) -> list[str]:
        return list(dict.fromkeys(
            brief_sentence(item.description) for item in confirmed
            if item.kind in kinds and not item.description.casefold().startswith("assume ")
        ))

    pages = [item for item in confirmed if item.kind == "page"]
    functions = [item for item in confirmed if item.kind == "functional"]
    shared_page_detail = shared_page_requirements(pages)
    shared = select("non_functional", "constraint")
    if shared_page_detail:
        shared.insert(0, f"All listed pages share these requirements: {shared_page_detail}.")
    assumptions = list(dict.fromkeys(
        brief_sentence(item.description[7:]) for item in confirmed
        if item.kind in {"audience", "scope", "constraint", "non_functional"}
        and item.description.casefold().startswith("assume ")
    ))
    overview = select("goal") or select("other") or ["The project objective is still to be confirmed."]
    sections = [
        ("Project Overview", overview),
        ("Target Audience", select("audience")),
        ("Project Scope", select("scope")),
        ("Shared Requirements", shared),
        ("Planning Assumptions", assumptions),
    ]
    content = []
    for title, values in sections:
        if values:
            content.extend([heading(title), bullet_list(values) if len(values) > 1 else paragraph(values[0])])

    content.append(heading("Deliverables Checklist"))
    listed: set[str] = set()
    for title, entries in (
        ("1. Pages", checklist_items(pages, shared_page_detail)),
        ("2. Features", checklist_items(functions)),
    ):
        unique = [entry for name, entry in entries.items() if name not in listed]
        if unique:
            content.extend([heading(title, 3), bullet_list(unique)])
            listed.update(entries)
    if not listed:
        content.append(paragraph("No confirmed pages or features yet."))
    return validate_document(Node(type="doc", content=content))
