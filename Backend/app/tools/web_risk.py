"""Google Web Risk lookup. Optional: without a key the tool reports "unavailable"."""

import logging
from typing import Any
from urllib.parse import urlsplit

import httpx

from app.config import settings
from app.tools.common import result

WEB_RISK_URL = "https://webrisk.googleapis.com/v1/uris:search"
THREAT_TYPES = ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE"]
logging.getLogger("httpx").setLevel(logging.WARNING)  # lookup URLs can contain private data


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
    candidate = url.strip()
    candidate = candidate if "://" in candidate else "http://" + candidate
    try:
        parsed = urlsplit(candidate)
        valid = (parsed.scheme in {"http", "https"} and bool(parsed.hostname)
                 and "." in parsed.hostname and not parsed.username and not parsed.password
                 and not any(c.isspace() for c in candidate) and parsed.port != 0)
    except ValueError:
        valid = False
    if not valid:
        return result("check_web_risk", "not_applicable", "No valid web URL to check.")
    if not settings.web_risk_api_key.strip():
        return result(
            "check_web_risk",
            "unavailable",
            "Web Risk check is not configured; tell the citizen this check was not run.",
        )
    params = [("uri", candidate)]
    params += [("threatTypes", t) for t in THREAT_TYPES]
    try:
        for attempt in range(2):
            try:
                resp = httpx.get(WEB_RISK_URL, params=params,
                                 headers={"x-goog-api-key": settings.web_risk_api_key},
                                 timeout=settings.web_risk_timeout_seconds)
                resp.raise_for_status()
                break
            except (httpx.TimeoutException, httpx.NetworkError, httpx.HTTPStatusError) as exc:
                retryable = not isinstance(exc, httpx.HTTPStatusError) or exc.response.status_code in {429, 500, 502, 503, 504}
                if attempt or not retryable:
                    raise
        payload = resp.json()
        if not isinstance(payload, dict):
            raise TypeError("Invalid Web Risk response")
        threat = payload.get("threat")
        if "threat" in payload and (not isinstance(threat, dict) or not isinstance(threat.get("threatTypes"), list)
                                   or not threat["threatTypes"] or not all(isinstance(t, str) and t in THREAT_TYPES for t in threat["threatTypes"])):
            raise TypeError("Invalid Web Risk threat")
    except (httpx.HTTPError, ValueError, TypeError) as exc:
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
