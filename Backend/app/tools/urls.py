"""URL parsing used by the domain tools. Works offline (bundled public-suffix list)."""

import ipaddress
import re
from dataclasses import dataclass
from urllib.parse import unquote, urlsplit

import tldextract

_extract = tldextract.TLDExtract(suffix_list_urls=())  # never download the suffix list

URL_SHORTENERS = {
    "bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "cutt.ly", "rb.gy", "ow.ly",
    "shorturl.at", "tiny.cc", "s.id", "rebrand.ly", "t.ly",
}  # fmt: skip
# A parameter whose value is a host, e.g. ?url=www.scam.example or &next=//scam.example
_EMBEDDED_HOST = re.compile(r"(?:[?&=]|^)(?:www\.|//)[a-z0-9-]+\.[a-z]{2,}")


@dataclass(frozen=True)
class ParsedUrl:
    raw: str
    scheme: str
    host: str  # lower-case, no port, punycode kept as-is
    path: str
    subdomain: str
    domain: str  # registrable label, e.g. "govpay"
    suffix: str  # e.g. "lk", "gov.lk"
    registered_domain: str  # e.g. "govpay.lk"
    is_ip: bool
    has_punycode: bool
    is_shortener: bool
    query: str = ""

    @property
    def is_https(self) -> bool:
        return self.scheme == "https"

    @property
    def has_embedded_url(self) -> bool:
        """Another web address inside the path or query (an open-redirect pattern), e.g.
        https://official.lk/out?to=https://scam.example. The page may send you elsewhere."""
        rest = unquote(f"{self.path}?{self.query}").lower()
        return "://" in rest or bool(_EMBEDDED_HOST.search(rest))


def parse_url(url: str) -> ParsedUrl | None:
    raw = url.strip()
    if not raw:
        return None
    text = raw if "://" in raw else "http://" + raw
    try:
        parts = urlsplit(text)
        host = (parts.hostname or "").lower().rstrip(".")
    except ValueError:
        return None
    if not host or " " in host:
        return None

    try:
        ipaddress.ip_address(host)
        is_ip = True
    except ValueError:
        is_ip = False

    ext = _extract(host)
    subdomain, domain, suffix = ext.subdomain, ext.domain, ext.suffix
    if is_ip:
        subdomain, domain, suffix = "", host, ""
    elif not suffix:  # unknown TLD such as ".example": treat the last label as the suffix
        labels = host.split(".")
        suffix = labels[-1] if len(labels) > 1 else ""
        domain = labels[-2] if len(labels) > 1 else labels[0]
        subdomain = ".".join(labels[:-2])
    registered = f"{domain}.{suffix}" if suffix else domain

    return ParsedUrl(
        raw=raw,
        scheme=parts.scheme.lower(),
        host=host,
        path=parts.path or "/",
        subdomain=subdomain,
        domain=domain,
        suffix=suffix,
        registered_domain=registered,
        is_ip=is_ip,
        has_punycode="xn--" in host,
        is_shortener=registered in URL_SHORTENERS,
        query=parts.query,
    )
