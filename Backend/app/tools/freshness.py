"""Check that the evidence behind a finding was reviewed recently enough to rely on."""

from datetime import UTC, date, datetime
from typing import Any

from app.config import settings
from app.tools.common import repo, result


def _as_date(value: date | datetime) -> date:
    return value.date() if isinstance(value, datetime) else value


def check_freshness(evidence_ids: list[str], today: str = "") -> dict[str, Any]:
    """Check whether evidence sources were human-verified recently enough to rely on.

    Args:
        evidence_ids: Evidence IDs from other tool results (e.g. ["E01", "E02"]).
        today: Optional ISO date to check against (defaults to today).

    Returns:
        status "fresh" only if every source is approved and verified within the allowed age;
        otherwise "stale_or_unverified" with per-source reasons
        (never_verified, stale, future_date, not_approved, missing).
    """
    now = date.fromisoformat(today) if today else datetime.now(UTC).date()
    max_age = settings.evidence_max_age_days
    items, problems = [], 0
    for eid in dict.fromkeys(evidence_ids):  # keep order, drop duplicates
        e = repo().get_evidence(eid)
        if e is None:
            items.append({"id": eid, "state": "missing"})
            problems += 1
            continue
        if e.last_verified_at is None:
            state, age = "never_verified", None
        else:
            age = (now - _as_date(e.last_verified_at)).days
            if age < 0:
                state = "future_date"  # a review cannot happen in the future: data error
            else:
                state = "fresh" if age <= max_age else "stale"
        if state == "fresh" and not e.is_approved:
            state = "not_approved"  # verified date set, but the source itself is not reviewed
        # An indexed-only source counts once a reviewer has checked the original page.
        problems += state != "fresh"
        items.append(
            {
                "id": eid,
                "state": state,
                "age_days": age,
                "publisher": e.publisher,
                "directly_fetched": e.directly_fetched,
            }
        )

    if not items:
        return result("check_freshness", "stale_or_unverified", "No evidence IDs given.")
    status = "fresh" if problems == 0 else "stale_or_unverified"
    summary = (
        "All evidence verified recently."
        if status == "fresh"
        else f"{problems} of {len(items)} source(s) are not freshly verified."
    )
    return result("check_freshness", status, summary, max_age_days=max_age, sources=items)
