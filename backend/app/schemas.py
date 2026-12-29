from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, field_validator


class RequestModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


def validate_text(value: str, *, byte_limit: int | None = None) -> str:
    if not value.strip() or "\x00" in value:
        raise ValueError("Enter non-empty plain text.")
    try:
        size = len(value.encode("utf-8"))
    except UnicodeError:
        raise ValueError("Use valid UTF-8 text.") from None
    if byte_limit is not None and size > byte_limit:
        raise ValueError("Text exceeds the UTF-8 byte limit.")
    return value


class SourceDocument(RequestModel):
    name: Annotated[str, Field(min_length=1, max_length=255)]
    size: Annotated[int, Field(gt=0, le=65536)]
    text: str

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        if not value.lower().endswith(".txt"):
            raise ValueError("Use a .txt filename.")
        return validate_text(value)

    @field_validator("text")
    @classmethod
    def validate_document(cls, value: str) -> str:
        return validate_text(value, byte_limit=65536)


class ProjectCreate(RequestModel):
    # Accept the previous client field without using it to grant access.
    shared: bool = False
    title: Annotated[str, Field(min_length=1, max_length=120)]
    request: Annotated[str, Field(min_length=1, max_length=20000)]
    documents: Annotated[list[SourceDocument], Field(max_length=3)] = Field(default_factory=list)

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        return validate_text(value.strip())

    @field_validator("request")
    @classmethod
    def validate_request(cls, value: str) -> str:
        return validate_text(value)


class Identity(BaseModel):
    uid: str
    email: str | None = None


class ProjectSummary(BaseModel):
    shared: bool = False
    editable: bool = True
    can_delete: bool = True
    id: str
    title: str
    created_at: datetime


class Project(ProjectSummary):
    request: str
    documents: list[SourceDocument]


class ProjectPage(BaseModel):
    items: list[ProjectSummary]
    next_cursor: str | None = None
