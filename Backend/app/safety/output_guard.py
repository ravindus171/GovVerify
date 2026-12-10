"""Check Gemini's text before a citizen sees it.

The rule engine's verdict is the truth. A Gemini explanation is rejected (and replaced by the
plain template) if it:
  - does not start with the verdict label, or names a different verdict at the top;
  - calls the message safe / genuine / legitimate, or tells the citizen to go ahead and pay;
  - contains a link, website, email or phone number that is not in the evidence it was given
    (an invented contact is dangerous).
"""

import json
import re
from typing import Any

from app.engine.models import OUTCOME_LABELS

_UNSAFE_CLAIMS = [
    (
        r"\b(?:is|are|looks|seems|appears)\s+(?:completely\s+|totally\s+|100%\s+)?"
        r"(?:safe|genuine|legitimate|legit|authentic|trustworthy)\b"
    ),
    r"\bsafe\s+to\s+(?:pay|click|open|use|proceed)\b",
    r"\byou\s+can\s+(?:safely\s+)?(?:pay|click|open|proceed|trust)\b",
    r"\bgo\s+ahead\s+(?:and\s+)?(?:pay|click)\b",
    r"\bnot\s+a\s+scam\b",
]
_UNSAFE_RE = re.compile("|".join(_UNSAFE_CLAIMS), re.IGNORECASE)
# "does not prove the message is genuine" repeats a disclosure; it is not a safety claim.
_NEGATED = re.compile(
    r"(?:\bnot\b|n't\b|\bnever\b|\bno\b|\bwhether\b|\bif\b)[^.!?\n]{0,40}$",
    re.IGNORECASE,
)


def unsafe_claim(text: str) -> str | None:
    """The first claim that something is safe/genuine, skipping negated ones."""
    for m in _UNSAFE_RE.finditer(text):
        if not _NEGATED.search(text[max(0, m.start() - 60) : m.start()]):
            return m.group(0)
    return None


_URL_RE = re.compile(r"(?:https?://|hxxps?://)[^\s<>()`'\"*]+", re.IGNORECASE)
_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_HOST_RE = re.compile(r"\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b", re.IGNORECASE)
_PHONE_RE = re.compile(r"(?<!\d)\+?\d[\d\s-]{6,}\d(?!\d)")
_FILE_EXTENSIONS = {"png", "jpg", "jpeg", "pdf", "py", "json"}


def _first_lines(text: str, n: int = 2) -> str:
    lines = [ln.strip(" *#>_-\t") for ln in text.splitlines() if ln.strip()]
    return " ".join(lines[:n]).lower()


def _references(text: str) -> set[str]:
    """Links, emails, hosts and phone numbers mentioned in a text (normalised)."""
    refs: set[str] = set()
    for url in _URL_RE.findall(text):
        refs.add(url.rstrip(".,;:").lower().replace("hxxp", "http").replace("[.]", "."))
    for email in _EMAIL_RE.findall(text):
        refs.add(email.lower())
    for host in _HOST_RE.findall(text.replace("[.]", ".")):
        if host.rsplit(".", 1)[-1].lower() not in _FILE_EXTENSIONS:
            refs.add(host.lower())
    for phone in _PHONE_RE.findall(text):
        refs.add(re.sub(r"\D", "", phone))
    return refs


def _allowed_text(*sources: Any) -> str:
    return json.dumps(sources, ensure_ascii=False, default=str).lower()


def unsupported_references(text: str, *sources: Any) -> list[str]:
    allowed = _allowed_text(*sources)
    allowed_digits = re.sub(r"\D", "", allowed)
    bad = []
    for ref in _references(text):
        if ref.isdigit():
            if ref not in allowed_digits:
                bad.append(ref)
        elif ref not in allowed:
            bad.append(ref)
    return sorted(bad)


def language_problems(text: str, language: str) -> list[str]:
    """Reject a missing target script or unrelated Indic script, not Latin names/URLs."""
    ranges = {"si": (0x0D80, 0x0DFF), "ta": (0x0B80, 0x0BFF)}
    if language not in ranges:
        return []
    low, high = ranges[language]
    if not any(low <= ord(char) <= high for char in text):
        return ["requested language script missing"]
    if any(0x0900 <= ord(char) <= 0x0DFF and not low <= ord(char) <= high for char in text):
        return ["unexpected Indic script in generated answer"]
    return []


def check_explanation(
    text: str,
    outcome: str,
    *,
    reasons: list[str],
    disclosures: list[str],
    guidance: list[dict[str, Any]],
    urls: list[str],
    language: str = "",
) -> list[str]:
    """Return a list of problems. Empty list = OK to show."""
    problems = language_problems(text, language)
    if not text.strip():
        return ["empty explanation"]
    top = _first_lines(text)
    label = OUTCOME_LABELS[outcome].lower()
    if label not in top:
        problems.append(f"does not start with the verdict label '{OUTCOME_LABELS[outcome]}'")
    for other, other_label in OUTCOME_LABELS.items():
        if other != outcome and other_label.lower() in top:
            problems.append(f"names a different verdict: '{other_label}'")
    if claim := unsafe_claim(text):
        problems.append(f"unsafe claim: '{claim}'")
    if bad := unsupported_references(text, reasons, disclosures, guidance, urls):
        problems.append(f"links or contacts not in the evidence: {', '.join(bad)}")
    return problems


def check_follow_up(answer: str, context: dict[str, Any]) -> list[str]:
    problems = language_problems(answer, context.get("language", ""))
    if not answer.strip():
        return ["empty answer"]
    if claim := unsafe_claim(answer):
        problems.append(f"unsafe claim: '{claim}'")
    if bad := unsupported_references(answer, context):
        problems.append(f"links or contacts not in the evidence: {', '.join(bad)}")
    return problems
