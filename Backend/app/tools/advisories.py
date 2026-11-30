"""Match a message against official scam advisories."""

from typing import Any

from app.tools.common import evidence_refs, repo, result


def match_advisories(service_id: str = "", message_summary: str = "") -> dict[str, Any]:
    """Find official scam warnings relevant to this message.

    Args:
        service_id: Service ID from lookup_service, if known.
        message_summary: Short English summary of what the message claims or asks for.

    Returns:
        status "advisory_match" with the advisories for this service, plus general
        warnings (impersonation) shown as "general" for you to judge against the message;
        or "no_advisory_match".
    """
    r = repo()
    service_specific = r.advisories_for_service(service_id) if service_id else []
    general = [a for a in r.list_advisories() if not a.service_ids]

    def info(a, scope: str) -> dict[str, Any]:
        return {
            "id": a.id,
            "scope": scope,
            "summary": a.summary,
            "service_ids": a.service_ids,
            "review_status": a.review_status,
            "evidence": evidence_refs(a),
        }

    matched = [info(a, "service") for a in service_specific]
    general_info = [info(a, "general") for a in general]
    if not matched:
        return result(
            "match_advisories",
            "no_advisory_match",
            "No service-specific scam advisory on record. Absence is not proof of safety.",
            general_advisories=general_info,
        )
    return result(
        "match_advisories",
        "advisory_match",
        f"{len(matched)} official scam advisory(ies) cover this service.",
        advisories=matched,
        general_advisories=general_info,
        message_summary=message_summary,
    )
