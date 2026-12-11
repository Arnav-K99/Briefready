import pytest
from pydantic import ValidationError

from app.brief.document import Node, validate_document


@pytest.mark.parametrize("payload", [
    {"type": "doc", "content": []},
    {"type": "doc", "content": [{"type": "heading", "attrs": {"level": 1}}]},
    {"type": "doc", "content": [{"type": "image", "attrs": {"src": "https://example.test/image"}}]},
    {"type": "doc", "content": [{"type": "paragraph", "content": [
        {"type": "text", "text": "client statement", "marks": [{"type": "link", "attrs": {"href": "javascript:example"}}]},
    ]}]},
    {"type": "doc", "content": [{"type": "paragraph", "content": [
        {"type": "text", "text": " "},
    ]}]},
])
def test_document_schema_rejects_unsupported_editor_content(payload):
    with pytest.raises((ValueError, ValidationError)):
        validate_document(Node.model_validate(payload))
