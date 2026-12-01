"""AI layer tests. Gemini is mocked, so these use no quota."""

import pytest

from app.agents import llm, orchestrator
from app.agents.extractor import ExtractedClaims, basic_extract, build_extractor
from app.agents.helper import build_explainer, build_follow_up, template_explanation
from app.agents.investigator import build_investigator
from app.agents.llm import AgentRun, AIUnavailableError, make_model, run_agent
from app.config import settings
from app.data.repository import JSONRepository
from app.tools.common import use_repository


@pytest.fixture(autouse=True)
def dev_registry(monkeypatch):
    monkeypatch.setattr(settings, "dev_use_pending_records", True)
    monkeypatch.setattr(settings, "web_risk_api_key", "")
    monkeypatch.setattr(settings, "allow_no_ai_fallback", False)
    with use_repository(JSONRepository(settings.data_path, include_pending=True)):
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
        return f"[{language}] {verdict.label}"

    monkeypatch.setattr(orchestrator, "extract_claims", fake_extract)
    monkeypatch.setattr(orchestrator, "explain", fake_explain)
    return calls


async def collect(**kwargs):
    return [e async for e in orchestrator.investigate_stream(**kwargs)]


# ---------- agents build (no network) ----------


def test_agents_build():
    model = make_model("gemini-2.5-flash")
    assert build_extractor(model).output_schema is ExtractedClaims
    assert build_explainer(model).name == "explainer"
    assert len(build_follow_up(model).tools) == 3
    assert len(build_investigator(model).tools) == 10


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


async def test_agent_mode_uses_agent_tool_results(monkeypatch):
    fake_ai(monkeypatch)
    from app.tools import lookup_service, verify_domain

    async def fake_agent(extracted):
        return [lookup_service("traffic fine"), verify_domain("https://fine-payment.example")]

    monkeypatch.setattr(orchestrator, "investigate_with_agent", fake_agent)
    result = await orchestrator.investigate(text="x", mode="agent")
    tools = [r["tool"] for r in result["tool_results"]]
    assert tools == ["lookup_service", "verify_domain", "check_freshness"]
    assert result["mode"] == "agent"


async def test_agent_mode_failure_falls_back_to_fast_checks(monkeypatch):
    monkeypatch.setattr(settings, "allow_no_ai_fallback", True)
    fake_ai(monkeypatch)

    async def broken_agent(extracted):
        raise AIUnavailableError("429")

    monkeypatch.setattr(orchestrator, "investigate_with_agent", broken_agent)
    result = await orchestrator.investigate(text="x", mode="agent")
    assert "lookup_procedure" in [r["tool"] for r in result["tool_results"]]


# ---------- fallbacks and helpers ----------


def test_basic_extract():
    c = basic_extract("I already paid. Link was https://fine-payment.example/pay, send OTP")
    assert c.urls == ["https://fine-payment.example/pay"]
    assert c.method == "message_link"
    assert c.user_already_acted and c.asks_for_secrets


def test_template_explanation_has_guidance():
    from app.engine.pipeline import Claims, investigate

    verdict, _ = investigate(Claims("traffic fine", "message_link", ["https://x.example"]))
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


async def test_no_backup_agent_mode_error(monkeypatch):
    fake_ai(monkeypatch)

    async def broken_agent(extracted):
        raise AIUnavailableError("429")

    monkeypatch.setattr(orchestrator, "investigate_with_agent", broken_agent)
    events = await collect(text="x", mode="agent")
    assert [e["step"] for e in events if e["type"] == "error"] == ["investigate"]
