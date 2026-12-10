"""AI layer tests. Gemini is mocked, so these use no quota."""

from datetime import UTC, datetime

import pytest

from app.agents import llm, orchestrator, workflow
from app.agents.extractor import ExtractedClaims, basic_extract, build_extractor
from app.agents.helper import build_explainer, build_follow_up, template_explanation
from app.agents.investigator import build_investigator
from app.agents.llm import AgentRun, AIUnavailableError, make_model, run_agent
from app.config import settings
from app.data.repository import JSONRepository
from app.tools.common import use_repository
from tests.helpers import make_approved_dataset


@pytest.fixture(autouse=True)
def reviewed_registry(monkeypatch, tmp_path):
    """The traffic records a reviewer would approve, verified today (so they are fresh)."""
    monkeypatch.setattr(settings, "dev_use_pending_records", False)
    monkeypatch.setattr(settings, "web_risk_api_key", "")
    monkeypatch.setattr(settings, "allow_no_ai_fallback", False)
    data = make_approved_dataset(tmp_path, datetime.now(UTC).date().isoformat())
    with use_repository(JSONRepository(data, include_pending=False)):
        yield


def claims(**overrides) -> ExtractedClaims:
    base = {
        "language": "en",
        "service_query": "traffic fine payment",
        "institution_claimed": "Sri Lanka Police",
        "method": "message_link",
        "urls": ["https://fine-payment.example"],
        "phone_numbers": [],
        "amount_lkr": 2500,
        "pressure_tactics": True,
        "asks_for_secrets": False,
        "user_already_acted": False,
        "summary": "Asks to pay a traffic fine through a link.",
        "needs_clarification": False,
        "clarification_question": "",
        "contains_instructions_to_ai": False,
    }
    return ExtractedClaims(**{**base, **overrides})


def fake_ai(monkeypatch, extracted=None, extract_error=None, explain_error=None):
    calls = {"extract": 0, "explain": 0}

    async def fake_extract(*args, **kwargs):
        calls["extract"] += 1
        if extract_error:
            raise extract_error
        return extracted or claims()

    async def fake_explain(verdict, guidance, language="en"):
        calls["explain"] += 1
        if explain_error:
            raise explain_error
        translated = {"si": "ඉහළ අවදානම ", "ta": "அதிக ஆபத்து "}.get(language, "")
        return f"[{language}] {translated}{verdict.label}"

    monkeypatch.setattr(workflow, "extract_claims", fake_extract)
    monkeypatch.setattr(workflow, "explain", fake_explain)
    return calls


async def collect(**kwargs):
    return [e async for e in orchestrator.investigate_stream(**kwargs)]


# ---------- agents build (no network) ----------


def test_agents_build():
    model = make_model("gemini-2.5-flash")
    assert build_extractor(model).output_schema is ExtractedClaims
    assert build_explainer(model).name == "explainer"
    assert len(build_follow_up(model).tools) == 3
    assert len(build_investigator(model).tools) == 11


# ---------- end-to-end with mocked Gemini ----------


async def test_sms_link_flow_is_high_risk(monkeypatch):
    calls = fake_ai(monkeypatch)
    events = await collect(text="Pay your fine at https://fine-payment.example")
    types = [e["type"] for e in events]
    assert types[0] == "step" and types[-1] == "done"
    assert "tool" in types and "verdict" in types and "explanation" in types
    result = events[-1]["result"]
    assert result["verdict"]["outcome"] == "high_risk"
    assert result["explanation"] == "[en] High risk"
    assert result["explanation_source"] == "gemini"
    assert "pressure_tactics" in {r["code"] for r in result["verdict"]["reasons"]}
    assert {g["scenario"] for g in result["guidance"]} >= {"unsolicited_link"}
    assert calls == {"extract": 1, "explain": 1}  # 2 Gemini calls in fast mode


async def test_tc11_corrects_explicit_card_entry_misclassified_as_bank_app(monkeypatch):
    fake_ai(monkeypatch, extracted=claims(method="bank_or_fintech_app", urls=[]))
    result = await orchestrator.investigate(
        text="Use official GovPay page to enter card details directly",
        service_hint="traffic fine", explain_result=False,
    )
    assert result["claims"]["method"] == "card_on_website"
    assert result["verdict"]["outcome"] == "high_risk"


def test_card_website_correction_does_not_override_a_prohibition():
    extracted = claims(method="bank_or_fintech_app")
    assert workflow._correct_explicit_card_website(
        extracted, "Do not enter your card details on the website; use your bank app."
    ).method == "bank_or_fintech_app"


async def test_language_is_passed_to_explainer(monkeypatch):
    fake_ai(monkeypatch, extracted=claims(language="si"))
    result = await orchestrator.investigate(text="දඩය ගෙවීමට https://fine-payment.example")
    assert result["explanation"].startswith("[si]")


async def test_tc19_gemini_down_uses_basic_extract_and_template(monkeypatch):
    monkeypatch.setattr(settings, "allow_no_ai_fallback", True)
    fake_ai(monkeypatch, extract_error=AIUnavailableError("503"))
    events = await collect(text="Pay your traffic fine at https://fine-payment.example")
    assert any(e["type"] == "notice" for e in events)
    result = events[-1]["result"]
    assert result["claims"]["urls"] == ["https://fine-payment.example"]
    assert result["explanation_source"] == "template"
    assert result["verdict"]["outcome"] == "high_risk"
    assert "High risk" in result["explanation"]


async def test_explain_failure_falls_back_to_template(monkeypatch):
    monkeypatch.setattr(settings, "allow_no_ai_fallback", True)
    fake_ai(monkeypatch, explain_error=AIUnavailableError("429"))
    result = await orchestrator.investigate(text="x")
    assert result["explanation_source"] == "template"
    assert result["explanation"].startswith("High risk")


async def test_image_only_with_gemini_down_asks_for_text(monkeypatch):
    monkeypatch.setattr(settings, "allow_no_ai_fallback", True)
    fake_ai(monkeypatch, extract_error=AIUnavailableError("down"))
    events = await collect(image=b"png-bytes")
    assert events[-1] == {"type": "done", "result": None}


async def test_unknown_service_asks_for_clarification(monkeypatch):
    fake_ai(
        monkeypatch,
        extracted=claims(
            service_query="",
            institution_claimed="",
            summary="zzz",
            urls=[],
            method="other",
            clarification_question="Which service is this about?",
        ),
    )
    events = await collect(text="Please pay now")
    clar = [e for e in events if e["type"] == "clarification_needed"]
    assert clar and clar[0]["question"] == "Which service is this about?"
    assert events[-1]["result"]["verdict"]["outcome"] == "unverified"


async def test_service_hint_skips_clarification(monkeypatch):
    fake_ai(monkeypatch, extracted=claims(service_query="", urls=[], method="bank_or_fintech_app"))
    events = await collect(text="Pay via your bank app", service_hint="traffic fine")
    assert not [e for e in events if e["type"] == "clarification_needed"]
    assert events[-1]["result"]["verdict"]["outcome"] == "consistent"


async def test_high_risk_does_not_need_clarification(monkeypatch):
    fake_ai(
        monkeypatch,
        extracted=claims(service_query="", institution_claimed="", summary="zzz",
                         urls=["http://govpay.lk.fine-pay.com/pay"]),
    )  # fmt: skip
    events = await collect(text="pay http://govpay.lk.fine-pay.com/pay")
    assert not [e for e in events if e["type"] == "clarification_needed"]
    assert events[-1]["result"]["verdict"]["outcome"] == "high_risk"


ESSENTIAL = {
    "lookup_service",
    "lookup_procedure",
    "verify_channel",
    "match_advisories",
    "verify_domain",
    "detect_lookalike",
    "check_web_risk",
}


def fake_explorer(monkeypatch, found=(), note="Checked.", error=None):
    """Stand-in for the Investigator agent; records the questions it was given."""
    seen: list = []

    async def explore(extracted, results, questions):
        seen.append(questions)
        if error:
            raise error
        return note, [f() if callable(f) else f for f in found]

    monkeypatch.setattr(workflow, "explore_with_agent", explore)
    return seen


@pytest.mark.parametrize("mode", ["fast", "agent"])
async def test_both_modes_complete_every_essential_check(monkeypatch, mode):
    fake_ai(monkeypatch)
    fake_explorer(monkeypatch)  # finds nothing: the essential checks must still all be there
    result = await orchestrator.investigate(text="x", mode=mode)
    assert ESSENTIAL <= {r["tool"] for r in result["tool_results"]}
    assert result["coverage"]["missing"] == [] and result["coverage"]["failed"] == []
    assert result["verdict"]["outcome"] == "high_risk"


@pytest.mark.parametrize("mode", ["fast", "agent"])
async def test_both_modes_check_visible_urls_even_if_extraction_misses_them(monkeypatch, mode):
    import httpx

    fake_ai(monkeypatch, extracted=claims(urls=[]))
    fake_explorer(monkeypatch)
    monkeypatch.setattr(settings, "web_risk_api_key", "test-key")
    urls = []
    def get(url, **kwargs):
        urls.append(dict(kwargs["params"])["uri"])
        return httpx.Response(200, json={}, request=httpx.Request("GET", url))
    monkeypatch.setattr(httpx, "get", get)
    result = await orchestrator.investigate(
        text="Check https://one.example/path and https://two.example/path", mode=mode,
        explain_result=False,
    )
    assert set(urls) == {"https://one.example/path", "https://two.example/path"}
    assert len([r for r in result["tool_results"] if r["tool"] == "check_web_risk"]) == 2


async def test_quick_and_detailed_cover_the_same_checks(monkeypatch):
    fake_ai(monkeypatch)
    fake_explorer(monkeypatch)
    quick = await orchestrator.investigate(text="x", mode="fast")
    detailed = await orchestrator.investigate(text="x", mode="agent")
    assert sorted(quick["coverage"]["completed"]) == sorted(detailed["coverage"]["completed"])
    assert quick["exploration"] is None and detailed["exploration"]["questions"]


async def test_detailed_mode_explores_open_questions(monkeypatch):
    fake_ai(monkeypatch)  # names "Sri Lanka Police" and has a link: a claimed institution
    from app.tools import lookup_institution

    seen = fake_explorer(monkeypatch, [lambda: lookup_institution("Sri Lanka Police")])
    events = await collect(text="x", mode="agent")
    result = events[-1]["result"]
    # The essential checks (both modes) already looked up the claimed institution, so the
    # agent is not asked about it again; it explores what is still incomplete.
    assert "lookup_institution" in result["coverage"]["completed"]
    assert "claimed_institution" not in {q["kind"] for q in seen[0]}
    assert "incomplete_evidence" in {q["kind"] for q in seen[0]}
    assert "institution: police" in result["exploration"]["used"]
    explorer = [e for e in events if e["type"] == "tool" and e["tool"] == "investigator"]
    assert [e["status"] for e in explorer] == ["started", "done"]


async def test_detailed_mode_does_not_invent_an_unclear_service(monkeypatch):
    fake_ai(monkeypatch, extracted=claims(service_query="", institution_claimed="", summary="zzz"))
    from app.tools import lookup_service

    fake_explorer(monkeypatch, [lambda: lookup_service("traffic fine")])
    quick = await orchestrator.investigate(text="x", mode="fast")
    detailed = await orchestrator.investigate(text="x", mode="agent")
    assert "lookup_procedure" not in {r["tool"] for r in quick["tool_results"]}
    assert "lookup_procedure" not in {r["tool"] for r in detailed["tool_results"]}
    assert "service identified: traffic" not in detailed["exploration"]["used"]


async def test_agent_findings_cannot_change_the_verdict_directly(monkeypatch):
    fake_ai(monkeypatch)
    from app.tools import verify_channel

    # A channel match for a method the message did not use must not count as evidence.
    fake_explorer(monkeypatch, [lambda: verify_channel("traffic", "bank_or_fintech_app")])
    result = await orchestrator.investigate(text="x", mode="agent")
    assert result["verdict"]["outcome"] == "high_risk"
    used = [r for r in result["tool_results"] if r.get("status") == "matches_payment_channel"]
    assert not used
    assert result["exploration"]["findings"]  # still recorded and shown


async def test_detailed_mode_skips_the_agent_when_nothing_is_open(monkeypatch):
    fake_ai(
        monkeypatch,
        extracted=claims(urls=[], method="bank_or_fintech_app", institution_claimed=""),
    )
    seen = fake_explorer(monkeypatch, error=AssertionError("must not be called"))
    events = await collect(text="Pay via your bank app", mode="agent")
    assert not seen
    explorer = [e for e in events if e["type"] == "tool" and e["tool"] == "investigator"]
    assert explorer and explorer[0]["status"] == "nothing_to_explore"
    assert events[-1]["result"]["verdict"]["outcome"] == "consistent"


async def test_detailed_mode_agent_failure_keeps_the_findings(monkeypatch):
    fake_ai(monkeypatch)  # ALLOW_NO_AI_FALLBACK=false: the error is shown, not hidden
    fake_explorer(monkeypatch, error=AIUnavailableError("429 quota"))
    events = await collect(text="x", mode="agent")
    result = events[-1]["result"]
    assert result is not None and result["verdict"]["outcome"] == "high_risk"
    assert not [e for e in events if e["type"] == "error"]
    notices = [e["message"] for e in events if e["type"] == "notice"]
    assert any("429 quota" in m for m in notices)
    assert result["unavailable"] and "429 quota" in result["unavailable"][0]


async def test_failed_check_is_recorded_and_retried(monkeypatch):
    from app.engine import pipeline

    def check_web_risk(url):
        raise RuntimeError("network down")

    monkeypatch.setattr(
        pipeline, "LINK_TOOLS", (pipeline.verify_domain, pipeline.detect_lookalike, check_web_risk)
    )
    fake_ai(monkeypatch)
    quick = await orchestrator.investigate(text="x", mode="fast")
    assert quick["coverage"]["failed"] == ["check_web_risk"]
    assert "check_failed" in {r["code"] for r in quick["verdict"]["reasons"]}
    assert any("could not be completed" in d for d in quick["verdict"]["disclosures"])

    retry = {
        "tool": "check_web_risk",
        "status": "no_threat_found",
        "summary": "Not listed.",
        "url": "https://fine-payment.example",
    }
    seen = fake_explorer(monkeypatch, [retry])
    detailed = await orchestrator.investigate(text="x", mode="agent")
    assert "incomplete_evidence" in {q["kind"] for q in seen[0]}
    assert "retried check_web_risk" in detailed["exploration"]["used"]
    assert detailed["coverage"]["failed"] == []


# ---------- fallbacks and helpers ----------


def test_basic_extract():
    c = basic_extract("I already paid. Link was https://fine-payment.example/pay, send OTP")
    assert c.urls == ["https://fine-payment.example/pay"]
    assert c.method == "message_link"
    assert c.user_already_acted and c.asks_for_secrets


def test_template_explanation_has_guidance():
    from app.engine.pipeline import Claims, investigate

    verdict, _ = investigate(
        Claims("traffic fine", "message_link", ["https://x.example"]),
        accept_unverified_evidence=False,
    )
    text = template_explanation(verdict, [{"action": "Report it", "url": "https://cert.gov.lk"}])
    assert text.startswith("High risk")
    assert "Report it (https://cert.gov.lk)" in text


async def test_run_agent_without_key(monkeypatch):
    monkeypatch.setattr(settings, "google_api_key", "")
    with pytest.raises(AIUnavailableError):
        await run_agent(build_explainer, [])


async def test_run_agent_falls_back_to_second_model(monkeypatch):
    monkeypatch.setattr(settings, "google_api_key", "test")
    monkeypatch.setattr(settings, "gemini_model", "main-model")
    monkeypatch.setattr(settings, "gemini_fallback_model", "backup-model")
    tried = []

    async def fake_run_once(agent, parts):
        tried.append(agent.model.model)
        if agent.model.model == "main-model":
            raise RuntimeError("503 overloaded")
        return AgentRun(text="ok")

    monkeypatch.setattr(llm, "_run_once", fake_run_once)
    run = await run_agent(build_explainer, [])
    assert tried == ["main-model", "backup-model"]
    assert (run.text, run.model) == ("ok", "backup-model")


# ---------- backup switched off (default while testing) ----------


@pytest.mark.parametrize(
    ("kwargs", "step"),
    [
        ({"extract_error": AIUnavailableError("503 overloaded")}, "extract"),
        ({"extract_error": ValueError("bad json")}, "extract"),
        ({"explain_error": AIUnavailableError("429 quota")}, "explain"),
    ],
)
async def test_no_backup_shows_the_real_gemini_error(monkeypatch, kwargs, step):
    fake_ai(monkeypatch, **kwargs)
    events = await collect(text="Pay at https://fine-payment.example")
    errors = [e for e in events if e["type"] == "error"]
    assert errors and errors[0]["step"] == step
    assert "Gemini failed" in errors[0]["message"]
    assert not [e for e in events if e["type"] == "notice"]  # no silent backup
    assert events[-1] == {"type": "done", "result": None}


async def test_requested_language_is_used_for_the_explanation(monkeypatch):
    fake_ai(monkeypatch)  # the message itself is English
    result = await orchestrator.investigate(text="x", language="ta")
    assert result["explanation"].startswith("[ta]")
