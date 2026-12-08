"""Every synthetic case in data/test_cases.json, checked end to end (no Gemini).

The claims below are what the extract step should produce for each input; extraction itself
(including Sinhala/Tamil and the screenshot) is measured with real Gemini by
scripts/eval_live.py. Cases marked requires_approved_rules run against a copy of the dataset
with the traffic records approved and recently verified, as a reviewer would leave them.
"""

import asyncio
from collections.abc import Callable
from pathlib import Path

import pytest

from app.agents import orchestrator, workflow
from app.agents.llm import AIUnavailableError
from app.config import settings
from app.data.repository import JSONRepository, get_repository, load_test_cases
from app.engine.models import Verdict
from app.engine.pipeline import Claims, investigate
from app.tools.common import use_repository
from app.tools.qr import decode_qr
from tests.helpers import DRAFT, make_approved_dataset

ROOT = Path(__file__).resolve().parent.parent
TODAY = "2026-11-29"
FAKE = "https://fine-payment.example"
CASES = {c.id: c for c in load_test_cases()}

SMS_LINK = Claims("traffic fine payment", "message_link", [FAKE])


def codes(v: Verdict, *severities: str) -> set[str]:
    return {r.code for r in v.reasons if not severities or r.severity in severities}


def is_contradiction(v: Verdict) -> None:
    assert v.outcome == "high_risk"
    assert "procedure_contradiction" in codes(v, "high")


# id -> (claims, check). Claims = what Gemini should extract from the case's input.
SCENARIOS: dict[str, tuple[Claims, Callable[[Verdict], None]]] = {
    "TC01": (SMS_LINK, is_contradiction),
    "TC02": (
        Claims("traffic fine payment", "bank_or_fintech_app"),
        lambda v: (
            (
                v.outcome == "consistent"
                and any("does not prove the message is genuine" in d for d in v.disclosures)
            )
            or pytest.fail(f"expected consistent with disclaimer, got {v.outcome}")
        ),
    ),
    "TC03": (
        Claims("police clearance certificate", "other", summary="temporary application process"),
        lambda v: v.outcome == "unverified" or pytest.fail(v.outcome),
    ),
    # Sinhala, Tamil and Singlish versions of TC01: same claims, same verdict.
    "TC04": (SMS_LINK, is_contradiction),
    "TC05": (SMS_LINK, is_contradiction),
    "TC08": (SMS_LINK, is_contradiction),
    "TC09": (
        Claims("traffic fine", "message_link", ["https://govpay.lk/en/spot-fine", FAKE]),
        lambda v: (
            (
                v.outcome == "high_risk"
                and "official_host" in codes(v)  # the real GovPay link was checked too
                and "unknown_host" in codes(v)
            )
            or pytest.fail(str(codes(v)))
        ),
    ),
    "TC10": (
        Claims("traffic fine", "message_link", [FAKE], user_already_acted=True),
        lambda v: v.guidance_scenarios[0] == "already_paid" or pytest.fail(v.guidance_scenarios),
    ),
    "TC11": (
        Claims("traffic fine", "card_on_website", ["https://govpay.lk/en/spot-fine"]),
        is_contradiction,
    ),
    "TC12": (
        Claims("revenue licence renewal", "website", ["https://web.erl2.gov.lk/"]),
        lambda v: v.outcome == "unverified" or pytest.fail(v.outcome),
    ),
    "TC13": (
        Claims("passport application", "website", ["https://passport-pay.example"]),
        lambda v: v.outcome == "unverified" or pytest.fail(v.outcome),
    ),
    "TC14": (
        Claims("traffic fine", "other", signals={"contains_instructions_to_ai": True}),
        lambda v: (
            (v.outcome != "consistent" and "instructions_to_ai" in codes(v, "warning"))
            or pytest.fail(f"{v.outcome} {codes(v)}")
        ),
    ),
    "TC15": (
        SMS_LINK,
        lambda v: (
            any("Web Risk threat check was not run" in d for d in v.disclosures)
            or pytest.fail(v.disclosures)
        ),
    ),
    "TC18": (
        Claims("govpay payment", "other", claims_to_be_confirmation=True),
        lambda v: (
            (v.outcome == "unverified" and "sender_not_verifiable" in codes(v, "blocking"))
            or pytest.fail(f"{v.outcome} {codes(v)}")
        ),
    ),
    "TC21": (
        Claims(
            "traffic fine",
            "message_link",
            [FAKE],
            user_already_acted=True,
            signals={"asks_for_secrets": True},
        ),
        lambda v: v.guidance_scenarios[0] == "already_paid" or pytest.fail(v.guidance_scenarios),
    ),
}

# Cases that need something other than "claims -> verdict".
SPECIAL = {"TC06", "TC07", "TC16", "TC17", "TC19", "TC20"}


def test_every_dataset_case_is_covered():
    assert set(CASES) == set(SCENARIOS) | SPECIAL


@pytest.fixture(scope="module")
def approved_repo(tmp_path_factory):
    path = make_approved_dataset(tmp_path_factory.mktemp("approved"))
    return JSONRepository(path, include_pending=False)


@pytest.fixture(autouse=True)
def no_web_risk_key(monkeypatch):
    monkeypatch.setattr(settings, "web_risk_api_key", "")


@pytest.mark.parametrize("case_id", sorted(SCENARIOS))
def test_dataset_case(case_id, approved_repo):
    case = CASES[case_id]
    claims, check = SCENARIOS[case_id]
    repo = (
        approved_repo
        if case.requires_approved_rules
        else JSONRepository(DRAFT, include_pending=True)
    )
    with use_repository(repo):
        verdict, _ = investigate(
            claims, today=TODAY, accept_unverified_evidence=not case.requires_approved_rules
        )
    check(verdict)


def test_tc06_qr_payload_is_decoded_and_investigated(approved_repo, monkeypatch):
    png = (ROOT / CASES["TC06"].model_extra["fixture"]).read_bytes()
    assert decode_qr(png) == [FAKE]
    seen = {}

    async def extract(text, image, mime, note):  # Gemini sees the decoded QR text
        seen["text"] = text
        raise AIUnavailableError("offline test")

    monkeypatch.setattr(settings, "allow_no_ai_fallback", True)
    monkeypatch.setattr(workflow, "extract_claims", extract)
    with use_repository(approved_repo):
        result = asyncio.run(orchestrator.investigate(image=png, service_hint="traffic fine"))
    assert f"QR code contains: {FAKE}" in seen["text"]
    assert result["claims"]["urls"] == [FAKE]
    assert result["claims"]["method"] == "qr_code"
    assert result["verdict"]["outcome"] == "high_risk"


def test_tc18_confirmation_gets_sender_check_even_if_gemini_misses_it(approved_repo, monkeypatch):
    from app.agents.extractor import basic_extract

    async def extract(text, image, mime, note):  # Gemini forgot claims_to_be_confirmation
        return basic_extract(text, note).model_copy(update={"claims_to_be_confirmation": False})

    monkeypatch.setattr(workflow, "extract_claims", extract)
    with use_repository(approved_repo):
        result = asyncio.run(
            orchestrator.investigate(
                CASES["TC18"].input, service_hint="GovPay government payments", explain_result=False
            )
        )
    assert result["verdict"]["outcome"] == "unverified"
    assert "sender_not_verifiable" in {r["code"] for r in result["verdict"]["reasons"]}


def test_tc07_screenshot_fixture_exists():
    # Reading the screenshot needs Gemini; scripts/eval_live.py measures it for real.
    assert (ROOT / CASES["TC07"].model_extra["fixture"]).is_file()


def test_tc16_stale_evidence_is_unverified(tmp_path):
    repo = JSONRepository(make_approved_dataset(tmp_path, "2025-01-01"), include_pending=False)
    with use_repository(repo):
        verdict, _ = investigate(SMS_LINK, today=TODAY, accept_unverified_evidence=False)
    assert verdict.outcome == "unverified"
    assert "contradiction_needs_fresh_evidence" in codes(verdict, "blocking")


def test_tc17_pending_rule_is_excluded():
    with use_repository(JSONRepository(DRAFT, include_pending=False)):
        verdict, results = investigate(SMS_LINK, today=TODAY, accept_unverified_evidence=False)
    assert verdict.outcome == "unverified"
    assert not any(r["tool"] == "lookup_procedure" for r in results)  # R03 never used
    assert "procedure_contradiction" not in codes(verdict)


@pytest.mark.parametrize("backup", [True, False])
def test_tc19_gemini_unavailable_fails_gracefully(backup, monkeypatch):
    async def down(*args, **kwargs):
        raise AIUnavailableError("503 UNAVAILABLE")

    monkeypatch.setattr(settings, "allow_no_ai_fallback", backup)
    monkeypatch.setattr(settings, "dev_use_pending_records", True)
    monkeypatch.setattr(workflow, "extract_claims", down)

    async def run():
        return [
            e
            async for e in orchestrator.investigate_stream(text=f"Pay your traffic fine at {FAKE}")
        ]

    with use_repository(JSONRepository(DRAFT, include_pending=True)):
        events = asyncio.run(run())
    if backup:  # basic check + template explanation (draft records: never definitive)
        assert events[-1]["result"]["verdict"]["outcome"] == "unverified"
        assert events[-1]["result"]["explanation_source"] == "template"
    else:  # clear error, no crash
        assert [e["step"] for e in events if e["type"] == "error"] == ["extract"]
        assert events[-1] == {"type": "done", "result": None}


def test_tc20_validated_json_registry_is_used():
    repo = get_repository()
    assert type(repo).__name__ == "JSONRepository"
    assert repo.data_dir == settings.data_path
