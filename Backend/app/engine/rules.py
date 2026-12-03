"""Deterministic rule engine: tool results in, verdict out. No AI here.

Order of decisions:
  1. HIGH RISK   if any strong signal: Web Risk threat, lookalike domain, or a procedure
                 contradiction backed by fresh evidence (e.g. an SMS payment link for a
                 service that is only paid through bank apps).
  2. CONSISTENT  only if everything lines up: service identified, documented procedure with
                 nothing unresolved, method matches an authorised payment channel, every link
                 is an official host, and the channel's evidence is freshly verified.
  3. UNVERIFIED  everything else (missing, pending, stale, unresolved or unknown).
A clean Web Risk result never makes anything "safe".
"""

from collections import defaultdict
from typing import Any

from app.config import settings
from app.engine.models import OUTCOME_LABELS, CheckSummary, Reason, Verdict
from app.tools.urls import parse_url

WEB_PAYMENT_METHODS = {"message_link", "website", "card_on_website", "qr_code"}
URL_FLAG_MESSAGES = {
    "not_https": "The link does not use a secure (https) connection.",
    "url_shortener": "The link uses a URL shortener that hides the real destination.",
    "ip_address_host": "The link points to a raw IP address instead of a named website.",
    "punycode_host": "The link uses special characters that can imitate normal letters.",
    "many_subdomains": "The link has an unusually long chain of subdomains.",
}
GOVPAY_SERVICES = {"traffic", "govpay_general"}
SIGNAL_WARNINGS = {
    "pressure_tactics": (
        "pressure_tactics",
        "The message uses threats or deadlines to rush you, a common scam tactic.",
    ),
    "asks_for_secrets": (
        "asks_for_secrets",
        "The message asks for an OTP, PIN, CVV or card details. Never share these.",
    ),
    "hidden_characters": (
        "hidden_characters",
        "The message contains hidden characters, which can be used to disguise links.",
    ),
    "contains_instructions_to_ai": (
        "instructions_to_ai",
        "The message contains text trying to instruct an AI checker. It was ignored.",
    ),
}


def evidence_ids_in(obj: Any) -> list[str]:
    """Collect every evidence ID nested anywhere inside a tool result."""
    found: list[str] = []
    if isinstance(obj, dict):
        for key, value in obj.items():
            if key == "evidence" and isinstance(value, list):
                found += [e["id"] for e in value if isinstance(e, dict) and "id" in e]
            else:
                found += evidence_ids_in(value)
    elif isinstance(obj, list):
        for item in obj:
            found += evidence_ids_in(item)
    return list(dict.fromkeys(found))


class _Facts:
    """Tool results grouped by tool name."""

    def __init__(self, tool_results: list[dict[str, Any]], accept_unverified: bool) -> None:
        self.by_tool: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for res in tool_results:
            if isinstance(res, dict) and "tool" in res:
                self.by_tool[res["tool"]].append(res)
        self.accept_unverified = accept_unverified
        self.freshness: dict[str, str] = {}
        for res in self.by_tool["check_freshness"]:
            for src in res.get("sources", []):
                self.freshness[src["id"]] = src["state"]

    def first(self, tool: str) -> dict[str, Any] | None:
        items = self.by_tool.get(tool)
        return items[0] if items else None

    def all(self, tool: str) -> list[dict[str, Any]]:
        return self.by_tool.get(tool, [])

    def stale_ids(self, ids: list[str]) -> list[str]:
        """Evidence IDs that are not freshly verified (or were never checked)."""
        bad = []
        for eid in ids:
            state = self.freshness.get(eid, "unchecked")
            if state == "fresh":
                continue
            if self.accept_unverified and state in {"never_verified", "unchecked"}:
                continue  # dev mode: draft evidence allowed
            bad.append(eid)
        return bad


def decide(
    tool_results: list[dict[str, Any]],
    *,
    user_already_acted: bool = False,
    message_signals: dict[str, bool] | None = None,
    manipulation: list[dict[str, Any]] | None = None,
    accept_unverified_evidence: bool | None = None,
) -> Verdict:
    """Turn tool results into a verdict.

    Args:
        tool_results: Results returned by the app.tools functions, in any order.
        user_already_acted: The citizen says they already paid or shared OTP/card details.
        message_signals: Flags from the extract step: pressure_tactics, asks_for_secrets,
            contains_instructions_to_ai. They add warnings but never decide alone.
        manipulation: Manipulation tactics whose quotes were found in the message
            (app.engine.manipulation). A warning only, never a verdict on its own.
        accept_unverified_evidence: Allow never-verified evidence (development only).
            Defaults to the DEV_USE_PENDING_RECORDS setting.
    """
    dev = (
        settings.dev_use_pending_records
        if accept_unverified_evidence is None
        else accept_unverified_evidence
    )
    f = _Facts(tool_results, accept_unverified=dev)
    reasons: list[Reason] = []

    def add(code: str, severity: str, message: str, tool: str = "", ids=None) -> None:
        reasons.append(
            Reason(code=code, severity=severity, message=message, tool=tool, evidence_ids=ids or [])
        )

    # ---------- 1. strong signals ----------
    for w in f.all("check_web_risk"):
        if w["status"] == "threat_found":
            types = ", ".join(w.get("threat_types", [])) or "dangerous"
            add(
                "web_risk_threat",
                "high",
                f"Google Web Risk lists this link as {types}.",
                "check_web_risk",
            )

    for lk in f.all("detect_lookalike"):
        if lk["status"] == "lookalike":
            add(
                "lookalike_domain",
                "high",
                f"{lk['host']} imitates the official domain {lk['imitates']} "
                f"({lk['technique'].replace('_', ' ')}).",
                "detect_lookalike",
            )

    for camp in f.all("check_active_campaigns"):
        if camp["status"] != "campaign_match":
            continue
        top = max(camp["campaigns"], key=lambda c: c["report_count"])
        matched = sorted({m for c in camp["campaigns"] for m in c["matched_on"]})
        # A link host from an admin-approved campaign is a confirmed scam site. Sender IDs and
        # phone numbers can be spoofed, so on their own they only warn.
        severity = "high" if "host" in matched else "warning"
        add(
            "active_scam_campaign",
            severity,
            f"This matches an active scam campaign reported to GovVerify {top['report_count']} "
            f"times ({top['title']}; same {', '.join(matched)}).",
            "check_active_campaigns",
        )

    domain_status = {d.get("host"): d["status"] for d in f.all("verify_domain")}
    procedure = f.first("lookup_procedure")
    contradictions = procedure.get("contradictions", []) if procedure else []
    for ch in f.all("verify_channel"):
        if not (
            ch["status"] == "not_listed"
            and ch.get("payment_channels_are_app_only")
            and ch.get("method") in WEB_PAYMENT_METHODS
            and contradictions
        ):
            continue
        host_official = _host_is_official(ch.get("url", ""), domain_status)
        if host_official and ch["method"] != "card_on_website":
            add(
                "official_link_in_message",
                "warning",
                "The link points to an official website, but official guidance says to pay by "
                "opening your bank or payment app yourself, not through a message link.",
                "verify_channel",
            )
            continue
        ids = evidence_ids_in(contradictions)
        stale = f.stale_ids(ids)
        rule_ids = ", ".join(r["id"] for r in contradictions)
        if stale:
            add(
                "contradiction_needs_fresh_evidence",
                "blocking",
                f"This looks like it contradicts official procedure ({rule_ids}), but the "
                f"evidence ({', '.join(stale)}) is not freshly verified.",
                "lookup_procedure",
                ids,
            )
        else:
            add(
                "procedure_contradiction",
                "high",
                "Official sources say this service is paid only through independently opened "
                f"bank or payment apps, not through links or web forms like this ({rule_ids}).",
                "lookup_procedure",
                ids,
            )

    # ---------- 2. warnings ----------
    signals = message_signals or {}
    tactics = list(dict.fromkeys(t["label"]["en"] for t in manipulation or []))
    for key, (code, message) in SIGNAL_WARNINGS.items():
        if key == "pressure_tactics" and tactics:
            continue  # the detailed tactics below replace the general pressure warning
        if signals.get(key):
            add(code, "warning", message, "extract")
    if tactics:
        add(
            "manipulation_tactics",
            "warning",
            "The message uses manipulation tactics to push you to act: " + ", ".join(tactics) + ".",
            "extract",
        )
    for d in f.all("verify_domain"):
        if d["status"] == "unknown_host":
            add(
                "unknown_host",
                "warning",
                f"{d['host']} is not a website seen in official sources.",
                "verify_domain",
            )
        for flag in d.get("flags", []):
            if flag in URL_FLAG_MESSAGES:
                add(f"url_{flag}", "warning", URL_FLAG_MESSAGES[flag], "verify_domain")

    adv = f.first("match_advisories")
    if adv and adv["status"] == "advisory_match":
        add(
            "scam_advisory",
            "warning",
            "Official scam warnings exist for this service: "
            + " ".join(a["summary"] for a in adv.get("advisories", [])),
            "match_advisories",
            evidence_ids_in(adv.get("advisories", [])),
        )

    # ---------- 3. what a "consistent" result needs ----------
    service = f.first("lookup_service")
    service_id = None
    if service is None or service["status"] != "matched":
        status = service["status"] if service else "not_checked"
        add(
            "service_not_identified",
            "blocking",
            f"The government service could not be identified ({status}).",
            "lookup_service",
        )
    else:
        service_id = service["service"]["id"]

    if procedure is None:
        add(
            "procedure_not_checked",
            "blocking",
            "The official procedure was not checked.",
            "lookup_procedure",
        )
    elif procedure["status"] == "unresolved_points":
        add(
            "unresolved_procedure",
            "blocking",
            "Official sources leave parts of this procedure unresolved: "
            + " ".join(u["claim"] for u in procedure.get("unresolved", [])),
            "lookup_procedure",
            evidence_ids_in(procedure.get("unresolved", [])),
        )
    elif procedure["status"] != "documented":
        add(
            "no_procedure_on_record",
            "blocking",
            procedure.get("summary", "No documented procedure."),
            "lookup_procedure",
        )

    channels = f.all("verify_channel")
    matched = [c for c in channels if c["status"] == "matches_payment_channel"]
    if not channels:
        add(
            "channel_not_checked",
            "blocking",
            "The payment or application channel was not checked.",
            "verify_channel",
        )
    for c in channels:
        if c["status"] == "matches_payment_channel":
            ids = evidence_ids_in(c)
            stale = f.stale_ids(ids)
            if stale:
                add(
                    "channel_evidence_not_fresh",
                    "blocking",
                    f"The channel matches official records, but the evidence ({', '.join(stale)})"
                    " is not freshly verified.",
                    "verify_channel",
                    ids,
                )
            else:
                add(
                    "authorised_channel",
                    "supporting",
                    c.get("summary", "Matches a documented payment channel."),
                    "verify_channel",
                    ids,
                )
        elif c["status"] == "matches_discovery_reference":
            add(
                "discovery_reference_only",
                "blocking",
                "The link matches a published reference page, which does not prove payment "
                "there is authorised.",
                "verify_channel",
                evidence_ids_in(c),
            )
        elif c["status"] == "not_listed":
            add("channel_not_listed", "blocking", c.get("summary", ""), "verify_channel")
            if c.get("method") == "bank_transfer":
                add(
                    "bank_transfer_normal",
                    "info",
                    "Bank transfers are a normal payment method and are not a scam sign alone.",
                    "verify_channel",
                )
        else:
            add("channel_unchecked", "blocking", c.get("summary", ""), "verify_channel")

    for s in f.all("check_sender_identity"):
        if s["status"] == "identifier_unavailable":
            add(
                "sender_not_verifiable",
                "blocking",
                s["summary"],
                "check_sender_identity",
                evidence_ids_in(s.get("identities", [])),
            )
        elif s["status"] == "sender_mismatch":
            add("sender_mismatch", "warning", s["summary"], "check_sender_identity")
        elif s["status"] == "sender_matches":
            add("sender_matches", "info", s["summary"], "check_sender_identity")

    for d in f.all("verify_domain"):
        if d["status"] == "official_host":
            add("official_host", "supporting", d["summary"], "verify_domain")
        elif d["status"] == "invalid_url":
            add("invalid_url", "blocking", d["summary"], "verify_domain")

    # ---------- outcome ----------
    if any(r.severity == "high" for r in reasons):
        outcome = "high_risk"
    elif (
        matched
        and not any(r.severity == "blocking" for r in reasons)
        and all(d["status"] == "official_host" for d in f.all("verify_domain"))
    ):
        outcome = "consistent"
    else:
        outcome = "unverified"

    return Verdict(
        outcome=outcome,
        label=OUTCOME_LABELS[outcome],
        reasons=reasons,
        disclosures=_disclosures(f, outcome, dev),
        guidance_scenarios=_guidance(
            f, outcome, service_id, user_already_acted, bool(signals.get("asks_for_secrets"))
        ),
        checks=[
            CheckSummary(tool=r["tool"], status=r["status"], summary=r.get("summary", ""))
            for r in tool_results
            if isinstance(r, dict) and "tool" in r
        ],
        evidence_ids=list(dict.fromkeys(i for r in reasons for i in r.evidence_ids)),
        dev_mode=dev,
    )


def _host_is_official(url: str, domain_status: dict[str, str]) -> bool:
    p = parse_url(url) if url else None
    return bool(p) and domain_status.get(p.host) == "official_host"


def _disclosures(f: _Facts, outcome: str, dev: bool) -> list[str]:
    out = []
    has_links = bool(f.all("verify_domain"))
    web = f.all("check_web_risk")
    if any(w["status"] == "unavailable" for w in web) or (has_links and not web):
        out.append("The Google Web Risk threat check was not run for this link.")
    if any(w["status"] == "no_threat_found" for w in web):
        out.append("The link is not on Google Web Risk lists, but that does not prove it is safe.")
    if outcome == "consistent":
        out.append(
            "Consistent with official information does not prove the message is genuine. "
            "Open the official app or website yourself instead of using links in messages."
        )
    if dev:
        out.append("Development mode: draft records that are not yet reviewed were used.")
    return out


def _guidance(
    f: _Facts, outcome: str, service_id: str | None, acted: bool, asks_secrets: bool = False
) -> list[str]:
    scenarios = []
    if acted:
        scenarios += ["already_paid", "financial_or_social_media_scam"]
    has_links = bool(f.all("verify_domain"))
    if outcome in {"high_risk", "unverified"} and (has_links or asks_secrets):
        scenarios.append("unsolicited_link")
    if outcome == "high_risk":
        imitates_govpay = any(lk.get("imitates") == "govpay.lk" for lk in f.all("detect_lookalike"))
        if service_id in GOVPAY_SERVICES or imitates_govpay:
            scenarios.append("suspicious_govpay_message")
        scenarios.append("financial_or_social_media_scam")
    return list(dict.fromkeys(scenarios))
