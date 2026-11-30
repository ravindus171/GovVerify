"""Google Web Risk lookup. Optional: without a key the tool reports "unavailable"."""

from typing import Any

import httpx

from app.config import settings
from app.tools.common import result

WEB_RISK_URL = "https://webrisk.googleapis.com/v1/uris:search"
THREAT_TYPES = ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE"]


def check_web_risk(url: str) -> dict[str, Any]:
    """Check a link against Google Web Risk's list of known malicious sites.

    Args:
        url: The full link from the message.

    Returns:
        status "threat_found" (with threat types), "no_threat_found" or "unavailable".
        "no_threat_found" never means the link is safe: new scam sites are often not listed yet.
    """
    return {**_check(url), "url": url}


def _check(url: str) -> dict[str, Any]:
    if not settings.web_risk_api_key:
        return result(
            "check_web_risk",
            "unavailable",
            "Web Risk check is not configured; tell the citizen this check was not run.",
        )
    params = [("uri", url), ("key", settings.web_risk_api_key)]
    params += [("threatTypes", t) for t in THREAT_TYPES]
    try:
        resp = httpx.get(WEB_RISK_URL, params=params, timeout=settings.web_risk_timeout_seconds)
        resp.raise_for_status()
        threat = resp.json().get("threat")
    except (httpx.HTTPError, ValueError) as exc:
        return result(
            "check_web_risk",
            "unavailable",
            "Web Risk check failed; tell the citizen this check was not run.",
            error=type(exc).__name__,
        )
    if threat:
        return result(
            "check_web_risk",
            "threat_found",
            "Google Web Risk lists this link as dangerous.",
            threat_types=threat.get("threatTypes", []),
        )
    return result(
        "check_web_risk",
        "no_threat_found",
        "Not on Google Web Risk lists. This is NOT proof the link is safe.",
    )
