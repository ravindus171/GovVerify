"""Clean citizen input before it reaches Gemini or the store.

- Hidden characters (zero-width, right-to-left overrides) are removed, because scammers use
  them to disguise links, e.g. "gov<zero-width>pay.lk". Their presence is reported.
- Card numbers, NIC numbers and OTP codes are masked: GovVerify never needs them, and they
  should not be sent to Gemini or kept in memory.
- Uploaded images are checked by their real file signature, not just the declared type.
- Tag-like text that could break out of our prompt wrappers is neutralised.
"""

import re
from dataclasses import dataclass, field

# Always invisible / direction-changing: never needed in a message.
_ALWAYS_HIDDEN = re.compile(r"[\u200b\u2060\ufeff\u00ad\u202a-\u202e\u2066-\u2069]")
# Zero-width (non-)joiners are normal inside Sinhala/Tamil words, so only remove them
# between Latin characters (where they disguise links and words).
_JOINER_IN_LATIN = re.compile(r"(?<=[\x21-\x7e])[\u200c\u200d]+(?=[\x21-\x7e])")

_CARD_CANDIDATE = re.compile(r"(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)")
_NIC = re.compile(r"(?<![\dA-Za-z])(?:\d{9}[VvXx]|(?:19|20)\d{10})(?![\dA-Za-z])")
_OTP = re.compile(r"(?i)\b(otp|one[- ]time (?:password|code)|pin|cvv|cvc)(\W{0,3})(\d{3,8})\b")

_PROMPT_TAGS = re.compile(
    r"</?\s*(message|citizen_note|context|question|claims)\b[^>]*>", re.IGNORECASE
)

_IMAGE_SIGNATURES = {
    "image/png": lambda b: b.startswith(b"\x89PNG\r\n\x1a\n"),
    "image/jpeg": lambda b: b.startswith(b"\xff\xd8\xff"),
    "image/webp": lambda b: len(b) > 12 and b[:4] == b"RIFF" and b[8:12] == b"WEBP",
}


@dataclass
class CleanText:
    text: str
    hidden_characters: bool = False
    masked: list[str] = field(default_factory=list)  # kinds masked: card, nic, otp


def _luhn_ok(digits: str) -> bool:
    total, double = 0, False
    for ch in reversed(digits):
        d = int(ch)
        if double:
            d = d * 2 - 9 if d > 4 else d * 2
        total += d
        double = not double
    return total % 10 == 0


def clean_text(text: str) -> CleanText:
    if not text:
        return CleanText(text="")
    stripped = _JOINER_IN_LATIN.sub("", _ALWAYS_HIDDEN.sub("", text))
    result = CleanText(text=stripped, hidden_characters=stripped != text)

    def mask_card(m: re.Match) -> str:
        digits = re.sub(r"\D", "", m.group(0))
        if 13 <= len(digits) <= 19 and _luhn_ok(digits):
            result.masked.append("card")
            return "[card number removed]"
        return m.group(0)

    def mask_nic(m: re.Match) -> str:
        result.masked.append("nic")
        return "[NIC removed]"

    def mask_otp(m: re.Match) -> str:
        result.masked.append("otp")
        return f"{m.group(1)}{m.group(2)}[code removed]"

    out = _CARD_CANDIDATE.sub(mask_card, result.text)
    out = _NIC.sub(mask_nic, out)
    out = _OTP.sub(mask_otp, out)
    result.text = out
    result.masked = sorted(set(result.masked))
    return result


_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_LONG_NUMBER = re.compile(r"\+?\d[\d\s-]{6,}\d")  # phone, account or reference numbers
_SALUTATION = re.compile(
    r"(?i)\b(dear|hi|hello|mr\.?|mrs\.?|ms\.?|miss)\s+[A-Z][\w.-]*(?:\s+[A-Z][\w.-]*)?"
)


def scrub_personal(text: str) -> str:
    """Remove personal details from text that is stored or shown to others (Radar summaries):
    card, NIC and OTP numbers, email addresses, phone/account numbers and addressed names."""
    out = clean_text(text).text
    out = _EMAIL.sub("[email removed]", out)
    out = _LONG_NUMBER.sub("[number removed]", out)
    return _SALUTATION.sub(lambda m: m.group(1) + " [name removed]", out)


def neutralise_tags(text: str) -> str:
    """Stop message text from closing or opening our prompt wrapper tags."""
    return _PROMPT_TAGS.sub(lambda m: m.group(0).replace("<", "‹").replace(">", "›"), text)


def detect_image_type(data: bytes) -> str | None:
    """Real image type from the file's first bytes, or None if not PNG/JPEG/WebP."""
    for mime, check in _IMAGE_SIGNATURES.items():
        if check(data):
            return mime
    return None
