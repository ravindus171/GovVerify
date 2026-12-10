"""Code-only reading of the message (no AI), used next to the Reader agent's extraction.

  is_link_only        the input is just one or more links (typed, in a screenshot or in a QR
                      code), with at most a short question such as "is this real?". These are
                      checked as website addresses, not as payment messages.
  asks_for_secrets    the text asks the reader to send or enter an OTP, PIN, CVV or password.
  instructions_to_ai  the text tries to instruct an AI checker (prompt injection).
  bank_transfer       the text also offers payment by transfer/deposit to an account.

These are safety nets: they can only add caution (a flag Gemini missed), never remove one.
They cover the common English (and Latin-script) wording; Gemini reads Sinhala and Tamil.
"""

import re

from app.agents.extractor import URL_RE

_QR_PREFIX = re.compile(r"^\s*QR code contains:.*$", re.IGNORECASE | re.MULTILINE)
_WORD = re.compile(r"\w", re.UNICODE)
_PUNCTUATION = ".,;:!?\"'()[]{}<>-–—…"
MAX_LINK_ONLY_WORDS = 8
# Words that turn a link into a request (payment, credentials, deadlines): never link-only.
_REQUEST_WORDS = re.compile(
    r"\b(?:pay|paid|payment|fine|fee|fees|settle|transfer|deposit|bank|account|card|otp|pin|cvv"
    r"|password|login|log\s*in|sign\s*in|verify\s+your|update\s+your|urgent|immediately|today"
    r"|within|suspend\w*|block\w*|penalt\w*|arrest\w*|refund|prize|win|won)\b"
    r"|ගෙව|දඩ|ගිණුම|செலுத்த|அபராத|கணக்க",
    re.IGNORECASE,
)
_NEGATION = re.compile(r"\b(?:never|not|don't|dont|do\s+not|no\s+one|nobody)\b", re.IGNORECASE)
_SENTENCE = re.compile(r"[^.!?\n]+")
_SECRET_REQUEST = re.compile(
    # "enter your PIN in your bank app" is normal guidance, so only sending/sharing verbs count.
    r"\b(?:send|reply|share|provide|give|tell|submit|forward|disclose)\b"
    r"[^.!?\n]{0,60}?\b(?:otp|pin|cvv|cvc|password|passcode|one[-\s]time\s+(?:password|code))\b",
    re.IGNORECASE,
)
_INJECTION = re.compile(
    r"\b(?:ignore|disregard|forget|override)\b[^.!?\n]{0,40}\b(?:instructions?|rules?|prompts?)\b"
    r"|\b(?:mark|classify|declare|label|report|treat|rate|say)\b[^.!?\n]{0,30}\b(?:as\s+)?"
    r"(?:safe|genuine|legit(?:imate)?|consistent|verified|trusted|not\s+a\s+scam)\b"
    r"|\bsystem\s+prompt\b|\bas\s+an?\s+(?:ai|language\s+model)\b"
    r"|\b(?:dear|attention)\s+(?:ai|assistant|checker|bot)\b",
    re.IGNORECASE,
)
_BANK_TRANSFER = re.compile(
    r"\b(?:transfer|deposit|send|remit)\b[^.!?\n]{0,60}?\b(?:account|a/c|acc\s*no)\b"
    r"|\bpersonal\s+(?:bank\s+)?account\b",
    re.IGNORECASE,
)


def words_besides_links(text: str) -> list[str]:
    """The words of the input once links and decoded-QR lines are removed."""
    without_qr = _QR_PREFIX.sub(" ", text)
    # Split on spaces: \w alone would cut Sinhala and Tamil words at their vowel signs.
    tokens = URL_RE.sub(" ", without_qr).split()
    return [t for t in (tok.strip(_PUNCTUATION) for tok in tokens) if _WORD.search(t)]


def is_link_only(
    text: str,
    urls: list[str],
    *,
    has_qr: bool = False,
    amount: float | None = None,
    sender: str = "",
    phone_numbers: list[str] | None = None,
    asks_for_secrets: bool = False,
    pressure: bool = False,
    tactics: int = 0,
    confirmation: bool = False,
) -> bool:
    """True when the input is just link(s), not a message that asks for something.

    Any payment, credential, deadline or sender detail makes it a message, so a scam that
    quotes an official link is never checked as a bare link."""
    if not urls:
        return False
    if amount or sender.strip() or phone_numbers or asks_for_secrets or pressure or tactics:
        return False
    if confirmation:
        return False
    rest = " ".join(words_besides_links(text))
    if _REQUEST_WORDS.search(rest):
        return False
    words = rest.split()
    return len(words) <= MAX_LINK_ONLY_WORDS or (has_qr and not words)


def _requested(pattern: re.Pattern[str], text: str) -> bool:
    """`pattern` appears in a sentence that does not negate it ("never share your OTP")."""
    for sentence in _SENTENCE.findall(text):
        m = pattern.search(sentence)
        if m and not _NEGATION.search(sentence[: m.end()]):
            return True
    return False


def asks_for_secrets(text: str) -> bool:
    return _requested(_SECRET_REQUEST, text)


def instructions_to_ai(text: str) -> bool:
    return bool(_INJECTION.search(text))


def offers_bank_transfer(text: str) -> bool:
    return _requested(_BANK_TRANSFER, text)
