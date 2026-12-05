"""Manipulation tactics: only quotes that are really in the message are kept."""

from app.engine.manipulation import TACTICS, find_quote, validate_tactics
from app.engine.rules import decide

MESSAGE = (
    "Sri Lanka Police: Pay within 24 hours or your licence will be suspended. Don't tell anyone."
)
SINHALA = "ඔබේ බලපත්‍රය අත්හිටුවනු ලැබේ. පැය 24ක් ඇතුළත ගෙවන්න."


def test_quotes_are_found_ignoring_case_and_spacing():
    start, end = find_quote("PAY   WITHIN 24 hours", MESSAGE)
    assert MESSAGE[start:end] == "Pay within 24 hours"


def test_sinhala_quote_is_found():
    start, end = find_quote("පැය 24ක් ඇතුළත ගෙවන්න", SINHALA)
    assert SINHALA[start:end] == "පැය 24ක් ඇතුළත ගෙවන්න"


def test_invented_or_tiny_quotes_are_dropped():
    found = [
        {"tactic": "threat", "quote": "your licence will be suspended"},
        {"tactic": "reward", "quote": "you won a refund"},  # not in the message
        {"tactic": "urgency", "quote": "Pa"},  # too short to prove anything
        {"tactic": "made_up", "quote": "Sri Lanka Police"},  # not a known tactic
        {"tactic": "secrecy", "quote": "Don’t tell anyone"},  # curly apostrophe still matches
        {"tactic": "authority", "quote": "Sri Lanka Police"},
    ]
    out = validate_tactics(found, MESSAGE)
    assert [t["tactic"] for t in out] == ["authority", "threat", "secrecy"]  # message order
    for t in out:
        assert MESSAGE[t["start"] : t["end"]] == t["quote"]
        assert t["label"] == TACTICS[t["tactic"]]["label"]  # fixed text, not Gemini's


def test_screenshot_quotes_use_the_text_read_from_the_image():
    out = validate_tactics([{"tactic": "urgency", "quote": "within 24 hours"}], "", MESSAGE)
    assert out[0]["source"] == "screenshot_text"


def test_duplicates_are_removed():
    found = [{"tactic": "urgency", "quote": "within 24 hours"}] * 3
    assert len(validate_tactics(found, MESSAGE)) == 1


def test_tactics_only_add_a_warning():
    tactics = validate_tactics([{"tactic": "threat", "quote": "will be suspended"}], MESSAGE)
    verdict = decide([], manipulation=tactics, message_signals={"pressure_tactics": True})
    reasons = {r.code: r for r in verdict.reasons}
    assert reasons["manipulation_tactics"].severity == "warning"
    assert "Threat of penalty" in reasons["manipulation_tactics"].message
    assert "pressure_tactics" not in reasons
    assert verdict.outcome == "unverified"  # never high risk on tactics alone
