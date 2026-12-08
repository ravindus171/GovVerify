"""Verdict produced by the rule engine."""

from typing import Literal

from pydantic import BaseModel, Field

Outcome = Literal["high_risk", "unverified", "consistent"]
Severity = Literal["high", "blocking", "warning", "supporting", "info"]

OUTCOME_LABELS: dict[str, str] = {
    "high_risk": "High risk",
    "unverified": "Unverified",
    "consistent": "Consistent with official information",
}


class Reason(BaseModel):
    """One fact behind the verdict.

    severity:
      high       - enough on its own for High risk
      blocking   - stops a "consistent" result (missing, stale or unresolved evidence)
      warning    - suspicious sign that does not decide anything alone
      supporting - counts towards "consistent"
      info       - context only
    """

    code: str
    severity: Severity
    message: str
    tool: str = ""
    evidence_ids: list[str] = Field(default_factory=list)


class CheckSummary(BaseModel):
    tool: str
    status: str
    summary: str = ""


class Verdict(BaseModel):
    outcome: Outcome
    label: str
    reasons: list[Reason]
    # What could not be confirmed (the blocking reasons), for "what was not checked" displays.
    not_confirmed: list[str] = Field(default_factory=list)
    disclosures: list[str] = Field(default_factory=list)
    guidance_scenarios: list[str] = Field(default_factory=list)
    checks: list[CheckSummary] = Field(default_factory=list)
    evidence_ids: list[str] = Field(default_factory=list)
    dev_mode: bool = False

    def reasons_by(self, severity: Severity) -> list[Reason]:
        return [r for r in self.reasons if r.severity == severity]
