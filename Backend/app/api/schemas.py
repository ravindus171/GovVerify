"""Request and response bodies for the API (these also appear in /docs for the frontend)."""

from typing import Any, Literal

from pydantic import BaseModel, Field

MAX_TEXT_CHARS = 5000
MAX_IMAGE_BYTES = 5 * 1024 * 1024
IMAGE_TYPES = {"image/png", "image/jpeg", "image/webp"}


class InvestigationCreated(BaseModel):
    id: str
    status: str
    events_url: str
    result_url: str
    result: dict[str, Any] | None = Field(
        default=None, description="Filled only when the request used ?wait=true."
    )


class InvestigationState(BaseModel):
    id: str
    status: str  # running | needs_clarification | completed | failed
    run: int
    error: str | None = None
    clarification: dict[str, Any] | None = None
    result: dict[str, Any] | None = None


class ClarifyRequest(BaseModel):
    answer: str = Field(
        min_length=1,
        max_length=300,
        description="The citizen's answer, e.g. 'traffic fine'. Used as the service hint.",
    )


class FollowUpRequest(BaseModel):
    question: str = Field(min_length=1, max_length=1000)
    language: Literal["", "en", "si", "ta"] = Field(
        "", description="Answer language. Empty: the investigation's language."
    )


class FollowUpResponse(BaseModel):
    answer: str


class ReportDraftRequest(BaseModel):
    investigation_id: str


class ReportDraft(BaseModel):
    """A draft the citizen can copy. GovVerify never sends it."""

    recipients: list[dict[str, str]]
    subject: str
    body: str
    note: str
