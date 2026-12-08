"""Citizen guidance: what to do next and where to report."""

from typing import Any

from app.tools.common import evidence_refs, repo, result

SCENARIOS = {
    "financial_or_social_media_scam": "Report a financial or social-media scam",
    "urgent_cyber_incident": "Urgent cyber incident",
    "suspicious_govpay_message": "Suspicious message claiming to be GovPay",
    "unsolicited_link": "Received an unexpected link",
    "already_paid": "Already paid or entered card/OTP details on a suspicious page",
}


def get_guidance(scenario: str = "") -> dict[str, Any]:
    """Get official next steps and reporting contacts for the citizen.

    Args:
        scenario: One of financial_or_social_media_scam, urgent_cyber_incident,
            suspicious_govpay_message, unsolicited_link, already_paid.
            Leave empty to get all guidance.

    Returns:
        status "found" with actions and contacts (url, phone, email; only from reviewed
        records), or "unknown_scenario" with the list of valid scenarios.
    """
    scenario = scenario.strip().lower()
    if scenario and scenario not in SCENARIOS:
        return result(
            "get_guidance",
            "unknown_scenario",
            f"Unknown scenario '{scenario}'.",
            scenarios=SCENARIOS,
        )
    items = repo().list_guidance(scenario or None)
    if not items:
        return result("get_guidance", "not_found", "No approved guidance for this scenario.")
    return result(
        "get_guidance",
        "found",
        f"{len(items)} guidance item(s).",
        guidance=[_item(g) for g in items],
    )


def _item(g) -> dict[str, Any]:
    """A guidance item. Contacts (url, phone, email) are given only from reviewed records, so
    a draft contact never reaches an explanation or a report draft."""
    reviewed = g.is_approved
    return {
        "id": g.id,
        "scenario": g.scenario,
        "action": g.action,
        "url": g.url if reviewed else None,
        "phone": g.phone if reviewed else None,
        "email": g.email if reviewed else None,
        "contact_reviewed": reviewed,
        "review_status": g.review_status,
        "evidence": evidence_refs(g),
    }
