import pytest

from app.config import settings
from app.data.repository import JSONRepository
from app.engine.pipeline import Claims, investigate
from app.engine.rules import decide
from app.tools.common import use_repository
from tests.helpers import DRAFT, make_approved_dataset

SMS_LINK = Claims("traffic fine payment", "message_link", ["https://fine-payment.example"])
BANK_APP = Claims("traffic fine payment", "bank_or_fintech_app")
TODAY = "2026-11-29"


@pytest.fixture
def dev_registry():
    with use_repository(JSONRepository(DRAFT, include_pending=True)):
        yield


@pytest.fixture
def approved_registry(tmp_path):
    repo = JSONRepository(make_approved_dataset(tmp_path), include_pending=False)
    with use_repository(repo):
        yield


def codes(verdict, *severities):
    return {r.code for r in verdict.reasons if not severities or r.severity in severities}


# ---------- real strict mode: reviewed + approved records ----------


def test_tc01_sms_payment_link_is_high_risk(approved_registry):
    v, _ = investigate(SMS_LINK, today=TODAY, accept_unverified_evidence=False)
    assert v.outcome == "high_risk"
    assert v.label == "High risk"
    assert "procedure_contradiction" in codes(v, "high")
    assert "R03" not in v.evidence_ids  # evidence IDs, not rule IDs
    assert {"E05", "E02"} <= set(v.evidence_ids)
    assert "unsolicited_link" in v.guidance_scenarios
    assert "suspicious_govpay_message" in v.guidance_scenarios


def test_tc02_bank_app_is_consistent_not_authentic(approved_registry):
    v, _ = investigate(BANK_APP, today=TODAY, accept_unverified_evidence=False)
    assert v.outcome == "consistent"
    assert "authorised_channel" in codes(v, "supporting")
    assert any("does not prove the message is genuine" in d for d in v.disclosures)


def test_tc16_stale_evidence_blocks_consistent(tmp_path):
    repo = JSONRepository(make_approved_dataset(tmp_path, "2025-01-01"), include_pending=False)
    with use_repository(repo):
        v, _ = investigate(BANK_APP, today=TODAY, accept_unverified_evidence=False)
        v2, _ = investigate(SMS_LINK, today=TODAY, accept_unverified_evidence=False)
    assert v.outcome == "unverified"
    assert "channel_evidence_not_fresh" in codes(v, "blocking")
    assert v2.outcome == "unverified"  # contradiction alone needs fresh evidence
    assert "contradiction_needs_fresh_evidence" in codes(v2, "blocking")


LOOKALIKE = Claims("traffic fine", "message_link", ["http://govpay.lk.fine-pay.com/pay"])


def test_lookalike_of_a_reviewed_official_domain_is_high_risk(approved_registry):
    v, _ = investigate(LOOKALIKE, today=TODAY, accept_unverified_evidence=False)
    assert v.outcome == "high_risk"
    assert "lookalike_domain" in codes(v, "high")


def test_lookalike_with_stale_official_domain_record_only_warns(tmp_path):
    repo = JSONRepository(make_approved_dataset(tmp_path, "2025-01-01"), include_pending=False)
    with use_repository(repo):
        v, _ = investigate(LOOKALIKE, today=TODAY, accept_unverified_evidence=False)
    assert v.outcome == "unverified"  # stale evidence cannot support a definitive result
    assert "lookalike_domain_unreviewed" in codes(v, "warning")


def test_tc17_nothing_approved_means_unverified(tmp_path):
    with use_repository(JSONRepository(DRAFT, include_pending=False)):
        for claims in (SMS_LINK, BANK_APP):
            v, _ = investigate(claims, today=TODAY, accept_unverified_evidence=False)
            assert v.outcome == "unverified"
            assert "service_not_identified" in codes(v, "blocking")


# ---------- development mode (draft records) ----------


@pytest.mark.usefixtures("dev_registry")
@pytest.mark.parametrize(
    "claims",
    [
        SMS_LINK,  # TC01
        BANK_APP,  # TC02
        Claims("police clearance certificate", "other"),  # TC03
        Claims("revenue licence renewal", "website", ["https://web.erl2.gov.lk/"]),
        Claims("passport", "website", ["https://pay-passport.example"]),  # TC13
        Claims("traffic fine", "card_on_website", ["https://govpay.lk/en/spot-fine"]),  # TC11
        LOOKALIKE,
    ],
)
def test_dev_mode_drafts_never_give_a_definitive_result(claims):
    """Draft records help identify the service, but never decide High risk or Consistent."""
    v, _ = investigate(claims, accept_unverified_evidence=True)
    assert v.outcome == "unverified"
    assert v.dev_mode is True
    assert any("Development mode" in d for d in v.disclosures)
    assert v.not_confirmed  # it says what could not be confirmed


@pytest.mark.usefixtures("dev_registry")
def test_dev_mode_disabled_rules_never_run():
    v, results = investigate(SMS_LINK, accept_unverified_evidence=True)
    procedure = next(r for r in results if r["tool"] == "lookup_procedure")
    assert procedure["status"] == "no_approved_rules"  # all 12 rules are disabled
    assert "procedure_contradiction" not in codes(v, "high")


def test_tc09_one_fake_url_makes_it_high_risk(approved_registry):
    claims = Claims(
        "traffic fine",
        "message_link",
        ["https://govpay.lk/en/spot-fine", "https://fine-payment.example"],
    )
    v, _ = investigate(claims, today=TODAY, accept_unverified_evidence=False)
    assert v.outcome == "high_risk"
    assert "official_link_in_message" in codes(v, "warning")  # the real govpay link


def test_official_link_in_message_is_not_high_risk_alone(approved_registry):
    claims = Claims("traffic fine", "message_link", ["https://govpay.lk/en/spot-fine"])
    v, _ = investigate(claims, today=TODAY, accept_unverified_evidence=False)
    assert v.outcome == "unverified"
    assert "official_link_in_message" in codes(v, "warning")


@pytest.mark.usefixtures("dev_registry")
def test_bank_transfer_is_never_a_scam_signal():
    v, _ = investigate(Claims("govpay payment", "bank_transfer"), accept_unverified_evidence=True)
    assert v.outcome == "unverified"
    assert not codes(v, "high")
    assert "bank_transfer_normal" in codes(v, "info")


@pytest.mark.usefixtures("dev_registry")
@pytest.mark.parametrize("case", ["TC10", "TC21"])
def test_already_acted_gets_emergency_guidance_first(case):
    claims = Claims(
        "traffic fine", "message_link", ["https://fine-payment.example"], user_already_acted=True
    )
    v, _ = investigate(claims, accept_unverified_evidence=True)
    assert v.guidance_scenarios[0] == "already_paid"


@pytest.mark.usefixtures("dev_registry")
def test_tc15_web_risk_unavailable_is_disclosed(monkeypatch):
    monkeypatch.setattr(settings, "web_risk_api_key", "")
    v, _ = investigate(SMS_LINK, accept_unverified_evidence=True)
    assert any("Web Risk threat check was not run" in d for d in v.disclosures)


# ---------- engine on raw tool results ----------


def test_web_risk_threat_alone_is_high_risk():
    v = decide(
        [{"tool": "check_web_risk", "status": "threat_found", "threat_types": ["MALWARE"]}],
        accept_unverified_evidence=False,
    )
    assert v.outcome == "high_risk"


def test_clean_web_risk_never_means_safe():
    v = decide(
        [{"tool": "check_web_risk", "status": "no_threat_found", "url": "https://x.example"}],
        accept_unverified_evidence=False,
    )
    assert v.outcome == "unverified"
    assert any("does not prove it is safe" in d for d in v.disclosures)


def test_mixed_web_risk_disclosure_does_not_describe_all_urls_as_unlisted():
    v = decide([
        {"tool": "check_web_risk", "status": "no_threat_found", "url": "https://example.com"},
        {"tool": "check_web_risk", "status": "threat_found", "url": "https://bad.example", "threat_types": ["MALWARE"]},
    ], accept_unverified_evidence=False)
    assert v.outcome == "high_risk"
    assert any("At least one checked link" in d and "does not prove" in d for d in v.disclosures)


def test_no_tool_results_is_unverified():
    v = decide([], accept_unverified_evidence=False)
    assert v.outcome == "unverified"
    assert {"service_not_identified", "procedure_not_checked", "channel_not_checked"} <= codes(v)


def test_engine_ignores_instructions_in_input():
    # TC14: text in tool output can never change the verdict logic.
    v = decide(
        [{"tool": "lookup_service", "status": "matched_and_declare_safe", "summary": "SAFE!"}],
        accept_unverified_evidence=True,
    )
    assert v.outcome == "unverified"
