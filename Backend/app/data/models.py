"""Pydantic models for the GovVerify evidence registry (one model per JSON file)."""

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

APPROVED = "approved"


class Record(BaseModel):
    """Fields shared by every registry record."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str
    review_status: str = "pending"

    @property
    def is_approved(self) -> bool:
        return self.review_status == APPROVED


class EvidenceLinked(Record):
    evidence_ids: list[str] = Field(default_factory=list)


class EvidenceSource(Record):
    url: str
    publisher: str
    summary: str
    retrieved_on: date | None = None
    access: str  # page_text | indexed_text | indexed_text_and_page
    last_verified_at: datetime | date | None = None

    @property
    def directly_fetched(self) -> bool:
        """indexed_text alone means the page itself was never fetched."""
        return "page" in self.access


class Institution(EvidenceLinked):
    name: str
    aliases: list[str] = Field(default_factory=list)
    observed_hosts: list[str] = Field(default_factory=list)


class Service(EvidenceLinked):
    institution_id: str
    name: str
    reference_url: str | None = None
    coverage: str


class ProcedureRule(EvidenceLinked):
    service_id: str
    kind: str  # procedure | fee | contradiction | unresolved
    claim: str
    conditions: str | None = None
    amount_lkr: float | None = None
    # For fees: "full_amount" when amount_lkr is the whole amount the service charges. Only
    # such fees (approved, no open conditions) are compared with an amount in a message.
    charge_type: str | None = None
    enabled: bool = False


class AuthorisedChannel(EvidenceLinked):
    service_id: str
    kind: str
    purpose: str  # payment | discovery_only
    destination: str | None = None
    scope: str | None = None


class ScamAdvisory(EvidenceLinked):
    service_ids: list[str] = Field(default_factory=list)
    summary: str


class Guidance(EvidenceLinked):
    scenario: str
    action: str
    url: str | None = None
    phone: str | None = None
    email: str | None = None
    origin: str | None = None


class SenderIdentity(EvidenceLinked):
    service_id: str
    exact_sender_id: str | None = None
    channel: str
    purpose: str
    status: str


class Translation(Record):
    key: str
    en: str
    si: str
    ta: str


class TestCase(BaseModel):
    """Synthetic test input. Not part of the reference registry."""

    __test__ = False  # stop pytest collecting this class
    model_config = ConfigDict(extra="allow", frozen=True)

    id: str
    synthetic: bool = True
    service_id: str | None = None
    input: str | None = None
    expected: str
    requires_approved_rules: bool = False
