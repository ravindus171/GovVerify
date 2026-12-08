"""Report draft: a copy-paste message for CERT / GovPay. Built without AI, never sent."""

from typing import Any

from app.api.schemas import ReportDraft
from app.tools import get_guidance
from app.tools.urls import parse_url

GOVPAY_SERVICES = {"traffic", "govpay_general"}


def defang(url: str) -> str:
    """Make a link unclickable in reports: https://bad.example -> hxxps://bad[.]example"""
    return url.replace("http", "hxxp", 1).replace(".", "[.]")


def _recipients(result: dict[str, Any]) -> list[dict[str, str]]:
    service_id = next(
        (
            r["service"]["id"]
            for r in result.get("tool_results", [])
            if r.get("tool") == "lookup_service" and r.get("status") == "matched"
        ),
        "",
    )
    scenarios = ["financial_or_social_media_scam"]
    if service_id in GOVPAY_SERVICES:
        scenarios.insert(0, "suspicious_govpay_message")
    out = []
    for scenario in scenarios:
        for g in get_guidance(scenario).get("guidance", []):
            contact = g.get("email") or g.get("url")
            if contact:
                out.append(
                    {
                        "name": g["action"],
                        "type": "email" if g.get("email") else "web_form",
                        "contact": contact,
                    }
                )
    return out


def build_report(result: dict[str, Any], has_screenshot: bool = False) -> ReportDraft:
    """Draft report. `has_screenshot`: the citizen submitted a screenshot (never claim an
    attachment that does not exist)."""
    claims, verdict = result["claims"], result["verdict"]
    hosts = [p.host for p in map(parse_url, claims["urls"]) if p]
    subject = "Suspicious message report"
    if claims.get("institution_claimed"):
        subject += f": claims to be from {claims['institution_claimed']}"

    lines = [
        "Hello,",
        "",
        "I received the following suspicious message and would like to report it.",
        "",
        f"What the message asks: {claims['summary']}",
    ]
    if claims["urls"]:
        lines += ["", "Links in the message (made unclickable):"]
        lines += [f"- {defang(u)}" for u in claims["urls"]]
    if claims.get("phone_numbers"):
        lines += ["", "Phone numbers in the message:"]
        lines += [f"- {n}" for n in claims["phone_numbers"]]
    if claims.get("amount_lkr"):
        lines += ["", f"Amount demanded: LKR {claims['amount_lkr']:,.2f}"]
    lines += ["", f"GovVerify check result: {verdict['label']}"]
    findings = [r["message"] for r in verdict["reasons"] if r["severity"] in {"high", "warning"}]
    if findings:
        lines += ["Findings:"] + [f"- {m}" for m in findings[:5]]
    lines += [
        "",
        "I have attached a screenshot of the original message."
        if has_screenshot
        else "I can share the original message if you need it.",
        "",
        "Thank you.",
    ]
    recipients = _recipients(result)
    note = "Review before sending. "
    if has_screenshot:
        note += "Attach the screenshot yourself (GovVerify does not attach it), and remove"
    else:
        note += "Remove"
    note += " any personal details you don't want to share. GovVerify does not send this for you."
    if not recipients:
        note += (
            " No reviewed reporting contact is on record yet: find the official contact on the "
            "institution's own website."
        )
    return ReportDraft(
        recipients=recipients,
        subject=subject + (f" ({', '.join(hosts)})" if hosts else ""),
        body="\n".join(lines),
        note=note,
    )
