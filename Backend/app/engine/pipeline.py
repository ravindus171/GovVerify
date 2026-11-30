"""Run the standard checks in plain code (no LLM calls), then decide.

This keeps Gemini usage to about 2 calls per investigation (extract + explain), which fits the
free-tier limit. The ADK agent can still call extra tools for unusual cases.
"""

from dataclasses import dataclass, field
from typing import Any

from app.engine.models import Verdict
from app.engine.rules import decide, evidence_ids_in
from app.tools import (
    check_freshness,
    check_sender_identity,
    check_web_risk,
    detect_lookalike,
    lookup_procedure,
    lookup_service,
    match_advisories,
    verify_channel,
    verify_domain,
)


@dataclass
class Claims:
    """What the message claims, as extracted by Gemini (or typed in tests)."""

    service_query: str  # e.g. "traffic fine payment"
    method: str = "other"  # see app.tools.channels.METHODS
    urls: list[str] = field(default_factory=list)
    summary: str = ""
    user_already_acted: bool = False  # already paid / shared OTP or card details
    sender: str = ""  # SMS sender ID / account name shown on the message
    claims_to_be_confirmation: bool = False  # presents itself as a payment confirmation
    signals: dict[str, bool] = field(default_factory=dict)  # pressure_tactics, asks_for_secrets


def run_checks(claims: Claims, today: str = "") -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    service = lookup_service(claims.service_query)
    results.append(service)
    service_id = service["service"]["id"] if service["status"] == "matched" else ""

    if service_id:
        results.append(lookup_procedure(service_id))
        if claims.urls:
            results += [verify_channel(service_id, claims.method, u) for u in claims.urls]
        else:
            results.append(verify_channel(service_id, claims.method))
        results.append(match_advisories(service_id, claims.summary))
        if claims.sender or claims.claims_to_be_confirmation:
            results.append(check_sender_identity(service_id, claims.sender))

    for url in claims.urls:
        results.append(verify_domain(url))
        results.append(detect_lookalike(url))
        results.append(check_web_risk(url))

    evidence = evidence_ids_in(results)
    if evidence:
        results.append(check_freshness(evidence, today=today))
    return results


def investigate(
    claims: Claims, today: str = "", accept_unverified_evidence: bool | None = None
) -> tuple[Verdict, list[dict[str, Any]]]:
    results = run_checks(claims, today=today)
    verdict = decide(
        results,
        user_already_acted=claims.user_already_acted,
        message_signals=claims.signals,
        accept_unverified_evidence=accept_unverified_evidence,
    )
    return verdict, results
