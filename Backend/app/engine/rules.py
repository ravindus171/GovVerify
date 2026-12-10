"""Deterministic rule engine: tool results in, verdict out. No AI here.

Order of decisions:
  1. HIGH RISK   if any strong signal: Web Risk threat, lookalike domain, or a procedure
                 contradiction backed by fresh evidence (e.g. an SMS payment link for a
                 service that is only paid through bank apps).
  2. CONSISTENT  only if everything lines up and nothing conflicts:
                 - a message: service identified, documented procedure with nothing
                   unresolved, every offered method matches an authorised payment channel,
                   every link is an official host, and the evidence is freshly verified;
                 - a link on its own (link_only: just a website address, no request): every
                   link is a reviewed official host with fresh evidence, imitates nothing and
                   has no risky URL pattern. That says the address is official, nothing more.
                 Any conflicting sign (a request for an OTP/PIN, a link from a different
                 institution, an unknown second link, a sender mismatch, text instructing an
                 AI...) blocks it, however much else matches.
  3. UNVERIFIED  everything else (missing, pending, stale, unresolved, unknown or conflicting).
A clean Web Risk result never makes anything "safe". Every link must have its own completed
domain check: a missing result is never read as "all links are official".

Only reviewed (approved) registry records with freshly verified evidence can support a
definitive result (High risk from the registry, or Consistent). Draft records, stale or
never-verified evidence, failed checks and missing information keep the result Unverified;
missing information is never treated as proof of safety or of fraud.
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
    "embedded_url": "The link contains another web address, so it may redirect you elsewhere.",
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


# Warnings that contradict positive evidence: with any of these, a match with official records
# cannot make the result Consistent. (Manipulation tactics and scam advisories are not here:
# genuine notices also mention deadlines and official names.)
CONFLICT_CODES = {
    "asks_for_secrets",
    "instructions_to_ai",
    "hidden_characters",
    "lookalike_domain_unreviewed",
    "active_scam_campaign",
    "unknown_host",
    "sender_mismatch",
    "link_institution_mismatch",
    "amount_differs_from_fee",
    *(f"url_{flag}" for flag in URL_FLAG_MESSAGES),
}
# Checks about a payment procedure; not applicable when only a website address is checked.
PROCEDURE_CODES = {
    "service_not_identified",
    "procedure_not_checked",
    "unresolved_procedure",
    "no_procedure_on_record",
    "channel_not_checked",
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

    def __init__(self, tool_results: list[dict[str, Any]]) -> None:
        self.by_tool: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for res in tool_results:
            if isinstance(res, dict) and "tool" in res:
                self.by_tool[res["tool"]].append(res)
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
        """Evidence IDs that are not approved and freshly verified (or were never checked).

        Development mode does not change this: draft evidence never supports a definitive
        result."""
        return [eid for eid in ids if self.freshness.get(eid, "unchecked") != "fresh"]

    def reviewed(self, review_status: str | None, ids: list[str]) -> bool:
        """An approved record whose evidence is all freshly verified."""
        return review_status == "approved" and bool(ids) and not self.stale_ids(ids)


def decide(
    tool_results: list[dict[str, Any]],
    *,
    user_already_acted: bool = False,
    message_signals: dict[str, bool] | None = None,
    manipulation: list[dict[str, Any]] | None = None,
    amount_lkr: float | None = None,
    accept_unverified_evidence: bool | None = None,
    link_only: bool = False,
    urls: list[str] | None = None,
    missing_checks: list[str] | None = None,
) -> Verdict:
    """Turn tool results into a verdict.

    Args:
        tool_results: Results returned by the app.tools functions, in any order.
        user_already_acted: The citizen says they already paid or shared OTP/card details.
        message_signals: Flags from the extract step: pressure_tactics, asks_for_secrets,
            contains_instructions_to_ai. They add warnings but never decide alone.
        manipulation: Manipulation tactics whose quotes were found in the message
            (app.engine.manipulation). A warning only, never a verdict on its own.
        amount_lkr: The amount the message demands. Compared only with a reviewed fee whose
            charge type and conditions are known; otherwise reported as not compared.
        accept_unverified_evidence: Whether draft records were used (DEV_USE_PENDING_RECORDS);
            only adds a disclosure. Draft evidence never supports a definitive result.
        link_only: The input is only website address(es) with no request (decided in code,
            app.engine.signals.is_link_only): the address is checked, not a payment procedure.
        urls: Every link found in the input. Each must have its own domain check result.
        missing_checks: Essential checks that should have run but did not (pipeline.coverage).
    """
    dev = (
        settings.dev_use_pending_records
        if accept_unverified_evidence is None
        else accept_unverified_evidence
    )
    f = _Facts(tool_results)
    reasons: list[Reason] = []

    def add(code: str, severity: str, message: str, tool: str = "", ids=None) -> None:
        if link_only and code in PROCEDURE_CODES:
            return  # a website address on its own has no payment procedure to check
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
        if lk["status"] != "lookalike":
            continue
        ids = evidence_ids_in(lk)
        technique = lk["technique"].replace("_", " ")
        if f.reviewed(lk.get("institution_review_status"), ids):
            add(
                "lookalike_domain",
                "high",
                f"{lk['host']} imitates the official domain {lk['imitates']} ({technique}).",
                "detect_lookalike",
                ids,
            )
        else:  # the official-domain record is a draft: a strong warning, not a verdict
            add(
                "lookalike_domain_unreviewed",
                "warning",
                f"{lk['host']} looks like an imitation of {lk['imitates']} ({technique}). "
                "The official-domain record is not yet reviewed, so this cannot decide alone.",
                "detect_lookalike",
                ids,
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
        drafts = [r["id"] for r in contradictions if r.get("review_status") != "approved"]
        if drafts:
            add(
                "contradiction_needs_review",
                "blocking",
                f"This looks like it contradicts official procedure ({rule_ids}), but the "
                f"rule(s) {', '.join(drafts)} are not yet reviewed.",
                "lookup_procedure",
                ids,
            )
        elif stale:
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
            if (c.get("channel") or {}).get("review_status") != "approved":
                add(
                    "channel_record_not_reviewed",
                    "blocking",
                    "The channel matches a draft record that is not yet reviewed.",
                    "verify_channel",
                    ids,
                )
            elif stale:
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
            ids = evidence_ids_in(d)
            if f.reviewed(d.get("institution_review_status"), ids):
                add("official_host", "supporting", d["summary"], "verify_domain", ids)
            else:
                add(
                    "host_record_not_reviewed",
                    "blocking",
                    f"{d['host']} appears in draft official-source records that are not yet "
                    "reviewed or freshly verified.",
                    "verify_domain",
                    ids,
                )
        elif d["status"] == "invalid_url":
            add("invalid_url", "blocking", d["summary"], "verify_domain")

    # The link belongs to a different institution than the one the message claims to be.
    claimed = {
        r["institution"]["id"]
        for r in f.all("lookup_institution")
        if r["status"] == "found" and r.get("institution") and r.get("matched_by") != "host"
    }
    for d in f.all("verify_domain"):
        owner = d.get("institution_id")
        if claimed and d["status"] == "official_host" and owner and owner not in claimed:
            add(
                "link_institution_mismatch",
                "warning",
                f"{d['host']} belongs to a different institution than the one the message "
                "claims to be from.",
                "lookup_institution",
            )

    # Checks that failed or could not run: their evidence is missing, not negative.
    for r in tool_results:
        if isinstance(r, dict) and r.get("status") == "check_failed":
            add(
                "check_failed",
                "blocking",
                f"A check could not be completed ({r.get('tool', 'unknown')}), so its evidence "
                "is missing.",
                r.get("tool", ""),
            )

    _amount_reasons(f, amount_lkr, add)

    # Every link needs its own completed domain check (an empty set must not pass as "all").
    domains = f.all("verify_domain")
    for url in dict.fromkeys(urls or []):
        if not any(_same_link(url, d) for d in domains):
            add(
                "link_not_checked",
                "blocking",
                f"The link {url} could not be checked, so it cannot be confirmed.",
                "verify_domain",
            )
    if missing_checks:
        add(
            "check_missing",
            "blocking",
            "Some essential checks did not run: " + ", ".join(sorted(set(missing_checks))) + ".",
        )

    supporting = {r.code for r in reasons if r.severity == "supporting"}
    conflicts = [r for r in reasons if r.code in CONFLICT_CODES]
    if conflicts and supporting & {"authorised_channel", "official_host"}:
        add(
            "conflicting_signals",
            "blocking",
            "Parts of this match official records, but other signs conflict with them, so it "
            "cannot be confirmed: " + " ".join(dict.fromkeys(r.message for r in conflicts)),
        )

    # ---------- outcome ----------
    blocked = any(r.severity == "blocking" for r in reasons) or bool(conflicts)
    every_link_official = bool(domains) and all(d["status"] == "official_host" for d in domains)
    if link_only:  # the address itself: official, reviewed, imitating nothing
        positive = every_link_official and _no_imitation(f)
    else:  # a message: an authorised channel, and every link (if any) official
        positive = "authorised_channel" in supporting and (
            every_link_official or not (domains or urls)
        )
    if any(r.severity == "high" for r in reasons):
        outcome = "high_risk"
    elif positive and not blocked:
        outcome = "consistent"
    else:
        outcome = "unverified"

    return Verdict(
        outcome=outcome,
        label=OUTCOME_LABELS[outcome],
        reasons=reasons,
        not_confirmed=list(dict.fromkeys(r.message for r in reasons if r.severity == "blocking")),
        disclosures=_disclosures(f, outcome, dev, amount_lkr, link_only),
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


def _same_link(url: str, result: dict[str, Any]) -> bool:
    """`result` (a verify_domain result, or a failed one) is about this link."""
    if result.get("url") == url:
        return True
    p = parse_url(url)
    return bool(p) and result.get("host") == p.host


def _no_imitation(f: _Facts) -> bool:
    """Every link's look-alike check ran and found it to be the official host itself."""
    looks = f.all("detect_lookalike")
    return bool(looks) and all(lk["status"] == "official" for lk in looks)


def _host_is_official(url: str, domain_status: dict[str, str]) -> bool:
    p = parse_url(url) if url else None
    return bool(p) and domain_status.get(p.host) == "official_host"


def _uses_drafts(f: _Facts) -> bool:
    """Some record or source behind these results is not approved (only possible in
    development mode)."""

    def walk(obj: Any) -> bool:
        if isinstance(obj, dict):
            for key, value in obj.items():
                if key.endswith("review_status") and value not in (None, "approved"):
                    return True
                if walk(value):
                    return True
        elif isinstance(obj, list):
            return any(walk(x) for x in obj)
        return False

    return any(walk(r) for rs in f.by_tool.values() for r in rs)


def _comparable_fees(f: _Facts) -> list[dict[str, Any]]:
    """Reviewed fees that state the full amount for this service with no open conditions.

    Other fees (e.g. a LKR 15 bank convenience charge, or a fee for citizens abroad) say
    nothing about the amount a message demands, so they are never compared."""
    procedure = f.first("lookup_procedure") or {}
    return [
        fee
        for fee in procedure.get("fees", [])
        if fee.get("charge_type") == "full_amount"
        and not fee.get("conditions")
        and fee.get("amount_lkr") is not None
        and f.reviewed(fee.get("review_status"), evidence_ids_in(fee))
    ]


def _amount_reasons(f: _Facts, amount: float | None, add) -> None:
    if not amount:
        return
    fees = _comparable_fees(f)
    if not fees:
        return  # reported as a disclosure: not compared
    if any(abs(fee["amount_lkr"] - amount) < 0.5 for fee in fees):
        add(
            "amount_matches_fee",
            "info",
            f"LKR {amount:,.2f} matches the reviewed official fee. A matching amount does not "
            "prove the message is genuine.",
            "lookup_procedure",
            evidence_ids_in(fees),
        )
    else:
        official = ", ".join(f"LKR {fee['amount_lkr']:,.2f}" for fee in fees)
        add(
            "amount_differs_from_fee",
            "warning",
            f"The message asks for LKR {amount:,.2f}, but the reviewed official fee is {official}.",
            "lookup_procedure",
            evidence_ids_in(fees),
        )


def _disclosures(
    f: _Facts, outcome: str, dev: bool, amount: float | None = None, link_only: bool = False
) -> list[str]:
    out = []
    if link_only:
        out.append(
            "This was checked as a website address only: whether the domain belongs to a "
            "government institution in official sources. It does not check any message, request "
            "or payment that came with it, and an official domain does not make every page safe."
        )
    if amount and not _comparable_fees(f):
        out.append(
            f"The amount in the message (LKR {amount:,.2f}) was not compared: GovVerify has no "
            "reviewed official amount for this charge."
        )
    failed = sorted(
        {r["tool"] for rs in f.by_tool.values() for r in rs if r.get("status") == "check_failed"}
    )
    if failed:
        out.append("Some checks could not be completed: " + ", ".join(failed) + ".")
    has_links = bool(f.all("verify_domain"))
    web = f.all("check_web_risk")
    if any(w["status"] == "unavailable" for w in web) or (has_links and not web):
        out.append("The Google Web Risk threat check was not run for this link.")
    if any(w["status"] == "no_threat_found" for w in web):
        out.append("At least one checked link is not on Google Web Risk lists, but that does not prove it is safe.")
    if outcome == "consistent":
        out.append(
            "Consistent with official information does not prove the message is genuine. "
            "Open the official app or website yourself instead of using links in messages."
        )
    if dev and _uses_drafts(f):
        out.append(
            "Development mode: draft records that are not yet reviewed were used to identify "
            "the service. They cannot support a definitive result."
        )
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
