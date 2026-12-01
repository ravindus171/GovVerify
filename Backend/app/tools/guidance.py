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
        status "found" with actions and contacts (url, phone, email), or "unknown_scenario"
        with the list of valid scenarios.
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
        guidance=[
            {
                "id": g.id,
                "scenario": g.scenario,
                "action": g.action,
                "url": g.url,
                "phone": g.phone,
                "email": g.email,
                "review_status": g.review_status,
                "evidence": evidence_refs(g),
            }
            for g in items
        ],
    )
