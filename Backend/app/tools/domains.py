"""Domain checks: is the host one seen in official sources, and does it imitate one?"""

import unicodedata
from typing import Any

from rapidfuzz import fuzz

from app.tools.common import evidence_refs, repo, result
from app.tools.urls import ParsedUrl, parse_url

# Characters scammers swap in to look like letters.
_HOMOGLYPHS = [("rn", "m"), ("vv", "w"), ("0", "o"), ("1", "l"), ("3", "e"), ("5", "s"), ("@", "a")]
MIN_BRAND_LENGTH = 5  # shorter labels (gov, ceb, cmc) are too generic to match on
TYPO_THRESHOLD = 80


def _official_brands() -> dict[str, tuple[str, str]]:
    """Registrable label -> (registered domain, institution id) for every observed host."""
    brands: dict[str, tuple[str, str]] = {}
    for inst in repo().list_institutions():
        for host in inst.observed_hosts:
            p = parse_url(host)
            if p and len(p.domain) >= MIN_BRAND_LENGTH:
                brands[p.domain] = (p.registered_domain, inst.id)
    return brands


def _institution_record(institution_id: str) -> dict[str, Any]:
    """Review status and evidence of the institution record behind a domain finding, so the
    rule engine can tell reviewed records from drafts."""
    inst = repo().get_institution(institution_id)
    if inst is None:
        return {"institution_review_status": "missing", "evidence": []}
    return {"institution_review_status": inst.review_status, "evidence": evidence_refs(inst)}


def _skeleton(label: str) -> str:
    try:
        label = label.encode().decode("idna") if label.startswith("xn--") else label
    except UnicodeError:
        pass
    # Drop accents so "gövpay" compares as "govpay".
    label = "".join(c for c in unicodedata.normalize("NFKD", label) if not unicodedata.combining(c))
    label = label.lower().replace("-", "").replace("_", "")
    for fake, real in _HOMOGLYPHS:
        label = label.replace(fake, real)
    return label


def _url_flags(p: ParsedUrl) -> list[str]:
    flags = []
    if not p.is_https:
        flags.append("not_https")
    if p.is_ip:
        flags.append("ip_address_host")
    if p.has_punycode:
        flags.append("punycode_host")
    if p.is_shortener:
        flags.append("url_shortener")
    if p.host.count(".") >= 4:
        flags.append("many_subdomains")
    if p.has_embedded_url:
        flags.append("embedded_url")
    return flags


def verify_domain(url: str) -> dict[str, Any]:
    """Check whether a link's host was seen in official government sources.

    Args:
        url: The full link or host from the message.

    Returns:
        status "official_host" (host belongs to an institution's observed hosts),
        "unknown_host", or "invalid_url"; plus flags such as not_https, url_shortener,
        punycode_host, ip_address_host. An official host does not prove that a specific page
        is authorised for payment, and an unknown host is not proof of fraud by itself.
    """
    p = parse_url(url)
    if p is None:
        return result(
            "verify_domain", "invalid_url", f"Could not read a host from '{url}'.", url=url
        )
    details = {
        "url": url,
        "host": p.host,
        "registered_domain": p.registered_domain,
        "scheme": p.scheme,
        "flags": _url_flags(p),
    }
    inst = repo().find_institution_by_host(p.host)
    if inst:
        return result(
            "verify_domain",
            "official_host",
            f"{p.host} is a host observed in {inst.name} sources.",
            institution_id=inst.id,
            **details,
            **_institution_record(inst.id),
        )
    return result(
        "verify_domain",
        "unknown_host",
        f"{p.host} is not among hosts observed in official sources.",
        **details,
    )


def detect_lookalike(url: str) -> dict[str, Any]:
    """Check whether a link's domain imitates an official government domain.

    Args:
        url: The full link or host from the message.

    Returns:
        status "lookalike" with the imitated domain and technique (homoglyph, typo,
        brand_in_subdomain, brand_in_domain, different_suffix), "official", "no_lookalike",
        "no_reference_domains" or "invalid_url".
    """
    p = parse_url(url)
    if p is None:
        return result("detect_lookalike", "invalid_url", f"Could not read a host from '{url}'.")
    if repo().find_institution_by_host(p.host):
        return result("detect_lookalike", "official", f"{p.host} is an observed official host.")
    brands = _official_brands()
    if not brands:
        return result(
            "detect_lookalike", "no_reference_domains", "No approved official domains to compare."
        )

    candidate = _skeleton(p.domain)
    sub_labels = [_skeleton(s) for s in p.subdomain.split(".") if s]
    best: dict[str, Any] | None = None

    for brand, (official, inst_id) in brands.items():
        hit = None
        if p.domain == brand:
            hit = ("different_suffix", 100)  # govpay.com vs govpay.lk
        elif candidate == brand:
            hit = ("homoglyph", 100)  # g0vpay.lk
        elif brand in sub_labels:
            hit = ("brand_in_subdomain", 95)  # govpay.lk.fine-pay.com
        elif brand in candidate:
            hit = ("brand_in_domain", 90)  # govpay-lk.com, govpaysl.com
        else:
            score = fuzz.ratio(candidate, brand)
            if score >= TYPO_THRESHOLD:
                hit = ("typo", round(score))  # govpya.lk
        if hit and (best is None or hit[1] > best["score"]):
            best = {
                "technique": hit[0],
                "score": hit[1],
                "imitates": official,
                "institution_id": inst_id,
            }

    if best:
        return result(
            "detect_lookalike",
            "lookalike",
            f"{p.host} looks like an imitation of {best['imitates']} ({best['technique']}).",
            host=p.host,
            **best,
            **_institution_record(best["institution_id"]),
        )
    return result(
        "detect_lookalike",
        "no_lookalike",
        f"{p.host} does not resemble a known official domain.",
        host=p.host,
    )
