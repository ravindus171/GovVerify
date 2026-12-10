"""Run the standard checks in plain code (no LLM calls), then decide.

This keeps Gemini usage low (extract + explain), which fits the free-tier limit. The ADK agent
can still call extra tools for unusual cases.

Parallel investigation: checks that do not depend on each other run at the same time.

    lookup_service ─┬─ lookup_procedure          link checks (per link, no service needed):
                    ├─ verify_channel (per link,     verify_domain, detect_lookalike,
                    │   and per other offered        check_web_risk; check_active_campaigns;
                    │   payment method)              lookup_institution (claimed institution,
                    ├─ match_advisories              compared with the links' owners)
                    └─ check_sender_identity
                              all results ──> check_freshness ──> rule engine

`run_checks` is the same thing run one by one (scripts and tests); results come back in the
same order either way, so the verdict does not depend on which finished first.

These are the essential checks. Both investigation modes run all of them in code, so no check
can be skipped by an agent's choice. A check that raises is recorded as "check_failed" (its
evidence is missing) instead of stopping the investigation; `coverage` lists what ran.
"""

import asyncio
import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from app.engine.models import Verdict
from app.engine.rules import decide, evidence_ids_in
from app.tools import (
    check_active_campaigns,
    check_freshness,
    check_sender_identity,
    check_web_risk,
    detect_lookalike,
    lookup_institution,
    lookup_procedure,
    lookup_service,
    match_advisories,
    verify_channel,
    verify_domain,
)
from app.tools.urls import parse_url

# Results that belong to the identified service (replaced when a re-check finds a better one).
SERVICE_TOOLS = {
    "lookup_service",
    "lookup_procedure",
    "verify_channel",
    "match_advisories",
    "check_sender_identity",
}
LINK_TOOLS = (verify_domain, detect_lookalike, check_web_risk)
Call = tuple[Callable[..., dict[str, Any]], tuple[Any, ...]]
log = logging.getLogger(__name__)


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
    phone_numbers: list[str] = field(default_factory=list)
    signals: dict[str, bool] = field(default_factory=dict)  # pressure_tactics, asks_for_secrets
    amount_lkr: float | None = None  # amount the message demands, if any
    institution: str = ""  # institution the message claims to be from
    other_methods: list[str] = field(default_factory=list)  # other payment methods offered
    link_only: bool = False  # just website address(es), no request (app.engine.signals)


# ---------- what to run ----------


def _service_detail_calls(claims: Claims, service_id: str) -> list[Call]:
    """Checks that need the identified service; independent of each other."""
    calls: list[Call] = [(lookup_procedure, (service_id,))]
    if claims.urls:
        calls += [(verify_channel, (service_id, claims.method, u)) for u in claims.urls]
    else:
        calls.append((verify_channel, (service_id, claims.method)))
    # Every other way the message offers to pay is checked too: a legitimate method must not
    # hide a second, unauthorised one ("...or transfer to our officer's account").
    for m in dict.fromkeys(claims.other_methods):
        if m != claims.method:
            calls.append((verify_channel, (service_id, m)))
    calls.append((match_advisories, (service_id, claims.summary)))
    if claims.sender or claims.claims_to_be_confirmation:
        calls.append((check_sender_identity, (service_id, claims.sender)))
    return calls


def _link_calls(claims: Claims) -> list[Call]:
    calls: list[Call] = [(tool, (u,)) for u in claims.urls for tool in LINK_TOOLS]
    if claims.urls or claims.sender or claims.phone_numbers:
        calls.append((check_active_campaigns, (claims.urls, claims.sender, claims.phone_numbers)))
    if claims.institution and claims.urls:  # both modes: compare the links with the claim
        calls.append((lookup_institution, (claims.institution,)))
    return calls


def _other_methods(claims: Claims) -> list[str]:
    return [m for m in dict.fromkeys(claims.other_methods) if m != claims.method]


# Argument names per tool, so a failed check records what it was checking (and a retry with
# the same input can be recognised).
_ARGS = {
    "lookup_service": ("query",),
    "lookup_procedure": ("service_id",),
    "verify_channel": ("service_id", "method", "url"),
    "match_advisories": ("service_id", "summary"),
    "check_sender_identity": ("service_id", "sender"),
    "verify_domain": ("url",),
    "detect_lookalike": ("url",),
    "check_web_risk": ("url",),
    "check_active_campaigns": ("urls", "sender", "phone_numbers"),
    "lookup_institution": ("query",),
}


def safe_call(fn: Callable[..., dict[str, Any]], *args: Any) -> dict[str, Any]:
    """Run one tool. If it raises, record a failed check (never a negative finding)."""
    try:
        return fn(*args)
    except Exception:  # one broken check must not stop the others
        log.exception("check %s failed", fn.__name__)
        failed = {
            "tool": fn.__name__,
            "status": "check_failed",
            "summary": "This check could not be completed, so its evidence is missing.",
            **dict(zip(_ARGS.get(fn.__name__, ()), args, strict=False)),
        }
        parsed = parse_url(failed["url"]) if isinstance(failed.get("url"), str) else None
        if parsed:
            failed["host"] = parsed.host
        return failed


def required_checks(claims: Claims, service_matched: bool) -> dict[str, int]:
    """How many results each essential check must produce for these claims."""
    need = {"lookup_service": 1}
    if claims.urls:
        for tool in LINK_TOOLS:
            need[tool.__name__] = len(claims.urls)
    if claims.urls or claims.sender or claims.phone_numbers:
        need["check_active_campaigns"] = 1
    if claims.institution and claims.urls:
        need["lookup_institution"] = 1
    if service_matched:
        need["lookup_procedure"] = 1
        need["verify_channel"] = max(1, len(claims.urls)) + len(_other_methods(claims))
        need["match_advisories"] = 1
        if claims.sender or claims.claims_to_be_confirmation:
            need["check_sender_identity"] = 1
    return need


def coverage(claims: Claims, results: list[dict[str, Any]]) -> dict[str, list[str]]:
    """Which essential checks completed, failed or are missing (for the result and tests)."""
    service = next((r for r in results if r.get("tool") == "lookup_service"), None)
    need = required_checks(claims, bool(service and service.get("status") == "matched"))
    completed, failed, missing = [], [], []
    for tool, count in need.items():
        got = [r for r in results if r.get("tool") == tool]
        ok = [r for r in got if r.get("status") != "check_failed"]
        completed += [tool] * min(len(ok), count)
        failed += [tool] * (len(got) - len(ok))
        missing += [tool] * max(0, count - len(got))
    return {"completed": completed, "failed": failed, "missing": missing}


def _matched_service_id(service: dict[str, Any]) -> str:
    return service["service"]["id"] if service["status"] == "matched" else ""


def _keep(results: list[dict[str, Any]]) -> list[dict[str, Any]]:
    # check_active_campaigns says "radar_idle" when no campaign is approved yet: nothing to show
    return [r for r in results if r.get("status") != "radar_idle"]


def with_freshness(results: list[dict[str, Any]], today: str = "") -> list[dict[str, Any]]:
    """Add one check_freshness result covering every evidence ID (replacing any earlier one)."""
    results = [r for r in results if r.get("tool") != "check_freshness"]
    evidence = evidence_ids_in(results)
    return results + [check_freshness(evidence, today=today)] if evidence else results


# ---------- one by one ----------


def service_checks(claims: Claims) -> list[dict[str, Any]]:
    service = safe_call(lookup_service, claims.service_query)
    service_id = _matched_service_id(service)
    calls = _service_detail_calls(claims, service_id) if service_id else []
    return [service] + [safe_call(fn, *args) for fn, args in calls]


def link_checks(claims: Claims) -> list[dict[str, Any]]:
    """Link checks, keeping "radar_idle" so coverage sees the campaign check ran."""
    return [safe_call(fn, *args) for fn, args in _link_calls(claims)]


def run_checks_with_coverage(
    claims: Claims, today: str = ""
) -> tuple[list[dict[str, Any]], dict[str, list[str]]]:
    raw = service_checks(claims) + link_checks(claims)
    return with_freshness(_keep(raw), today=today), coverage(claims, raw)


def run_checks(claims: Claims, today: str = "") -> list[dict[str, Any]]:
    return run_checks_with_coverage(claims, today)[0]


# ---------- in parallel ----------


async def _run_together(calls: list[Call]) -> list[dict[str, Any]]:
    """Run blocking tool calls on worker threads at the same time; keep their order."""
    return list(
        await asyncio.gather(*(asyncio.to_thread(safe_call, fn, *args) for fn, args in calls))
    )


async def service_checks_parallel(claims: Claims) -> list[dict[str, Any]]:
    service = await asyncio.to_thread(safe_call, lookup_service, claims.service_query)
    service_id = _matched_service_id(service)
    if not service_id:
        return [service]
    return [service] + _keep(await _run_together(_service_detail_calls(claims, service_id)))


async def link_checks_parallel(claims: Claims) -> list[dict[str, Any]]:
    """Link checks. Keeps "radar_idle" (the campaign check ran; nothing approved yet) so the
    coverage record shows it ran; callers drop it before display and decision."""
    return await _run_together(_link_calls(claims))


async def run_checks_parallel(claims: Claims, today: str = "") -> list[dict[str, Any]]:
    services, links = await asyncio.gather(
        service_checks_parallel(claims), link_checks_parallel(claims)
    )
    return with_freshness(_keep(services + links), today=today)


def investigate(
    claims: Claims, today: str = "", accept_unverified_evidence: bool | None = None
) -> tuple[Verdict, list[dict[str, Any]]]:
    results, covered = run_checks_with_coverage(claims, today=today)
    verdict = decide(
        results,
        user_already_acted=claims.user_already_acted,
        message_signals=claims.signals,
        amount_lkr=claims.amount_lkr,
        accept_unverified_evidence=accept_unverified_evidence,
        link_only=claims.link_only,
        urls=claims.urls,
        missing_checks=covered["missing"],
    )
    return verdict, results
