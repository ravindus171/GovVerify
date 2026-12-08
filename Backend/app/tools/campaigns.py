"""Check a message's indicators against admin-approved scam campaigns (from the Campaign Radar)."""

from typing import Any

from app.radar import store as radar_store  # module import: avoids a circular import
from app.tools.common import result


def check_active_campaigns(
    urls: list[str] | None = None, sender: str = "", phone_numbers: list[str] | None = None
) -> dict[str, Any]:
    """Check whether the message matches an active, admin-approved scam campaign.

    Args:
        urls: Every link in the message.
        sender: The sender ID or number shown on the message.
        phone_numbers: Phone numbers in the message.

    Returns:
        status "campaign_match" (with the campaigns and what matched: host, sender or phone),
        "no_match", or "radar_idle" when no campaign has been approved yet.
    """
    store = radar_store.get_radar_store()
    if not store.list_campaigns("approved", include_hidden=False):
        return result("check_active_campaigns", "radar_idle", "No active scam campaigns yet.")
    matches = store.active_matches(urls or [], sender, phone_numbers or [])
    if not matches:
        return result(
            "check_active_campaigns",
            "no_match",
            "Not linked to any active scam campaign reported to GovVerify.",
        )
    campaigns = [
        {
            "id": c.id,
            "title": c.title,
            "report_count": c.report_count,
            "matched_on": matched,
            "warning": c.warning,
        }
        for c, matched in matches
    ]
    top = max(campaigns, key=lambda c: c["report_count"])
    return result(
        "check_active_campaigns",
        "campaign_match",
        f"Part of an active scam campaign: {top['title']} (reported {top['report_count']} times).",
        campaigns=campaigns,
    )
