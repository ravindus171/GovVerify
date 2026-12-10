"""The multi-agent workflow with a fake Gemini: graph order, agent isolation, agent mode tools.

These run the real Reader / Investigator / Helper agents inside the ADK workflow; only the model
is replaced, so no quota is used.
"""

import json
from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from pathlib import Path
from typing import ClassVar

import pytest
from google.adk.models.base_llm import BaseLlm
from google.adk.models.llm_request import LlmRequest
from google.adk.models.llm_response import LlmResponse
from google.genai import types

from app.agents import llm, orchestrator
from app.agents.workflow import govverify_workflow
from app.config import settings
from app.data.repository import JSONRepository
from app.tools.common import use_repository
from tests.helpers import make_approved_dataset

FIXTURES = Path(__file__).resolve().parent.parent / "fixtures"
RAW = "Pay your traffic fine at https://fine-payment.example now. my OTP: 482913"
CLAIMS = {
    "language": "en",
    "service_query": "traffic fine payment",
    "institution_claimed": "Sri Lanka Police",
    "method": "message_link",
    "urls": ["https://fine-payment.example"],
    "phone_numbers": [],
    "amount_lkr": None,
    "pressure_tactics": True,
    "asks_for_secrets": False,
    "user_already_acted": False,
    "summary": "Asks to pay a traffic fine through a link.",
    "needs_clarification": False,
    "clarification_question": "",
    "contains_instructions_to_ai": False,
}


def texts(contents: list[types.Content]) -> str:
    return "\n".join(p.text for c in contents for p in (c.parts or []) if p.text)


class FakeGemini(BaseLlm):
    """Answers like each agent would, and records what every agent was sent."""

    calls: ClassVar[list[dict]] = []
    claims: ClassVar[dict] = CLAIMS
    review: ClassVar[dict] = {"enough": True, "reason": "Enough.", "requests": []}

    async def generate_content_async(
        self, llm_request: LlmRequest, stream: bool = False
    ) -> AsyncGenerator[LlmResponse, None]:
        instruction = str(llm_request.config.system_instruction or "")
        agent = "reader" if llm_request.config.response_schema else "other"
        if llm_request.tools_dict:
            agent = "investigator"
        elif "You review the evidence" in instruction:
            agent = "reviewer"
        elif "verdict_label" in texts(llm_request.contents):
            agent = "explainer"
        FakeGemini.calls.append({"agent": agent, "contents": list(llm_request.contents)})
        if agent == "reader":
            part = types.Part(text=json.dumps(FakeGemini.claims))
        elif agent == "reviewer":
            part = types.Part(text=json.dumps(FakeGemini.review))
        elif agent == "investigator":
            answered = any(p.function_response for c in llm_request.contents for p in c.parts)
            part = (
                types.Part(text="Used lookup_service.")
                if answered
                else types.Part.from_function_call(
                    name="lookup_service", args={"query": "traffic fine"}
                )
            )
        else:
            part = types.Part(text="High risk\n\nWhy:\n- The link is not an official channel.")
        yield LlmResponse(content=types.Content(role="model", parts=[part]))


@pytest.fixture(autouse=True)
def fake_gemini(monkeypatch, tmp_path):
    FakeGemini.calls = []
    FakeGemini.claims = CLAIMS
    FakeGemini.review = {"enough": True, "reason": "Enough.", "requests": []}

    async def no_wait(*args, **kwargs):
        return None

    monkeypatch.setattr(settings, "google_api_key", "test-key")
    monkeypatch.setattr(settings, "allow_no_ai_fallback", False)
    monkeypatch.setattr(settings, "web_risk_api_key", "")
    monkeypatch.setattr(llm, "make_model", lambda name: FakeGemini(model=name))
    monkeypatch.setattr(llm, "pace_model_call", no_wait)
    data = make_approved_dataset(tmp_path, datetime.now(UTC).date().isoformat())  # fresh
    with use_repository(JSONRepository(data, include_pending=False)):
        yield


def test_graph_runs_the_agents_in_order():
    edges = [(e.from_node.name, e.to_node.name, e.route) for e in govverify_workflow.graph.edges]
    assert edges == [
        ("__START__", "intake", None),
        ("intake", "reader", None),
        ("reader", "link_checks", None),  # essential checks in parallel, in both modes
        ("reader", "service_checks", None),
        ("link_checks", "gather", None),
        ("service_checks", "gather", None),
        ("gather", "investigator", None),  # detailed mode: explores what is still open
        ("investigator", "reviewer", None),
        ("reviewer", "recheck", "recheck"),  # Evidence Reviewer loop
        ("reviewer", "rule_engine", "enough"),
        ("recheck", "reviewer", None),
        ("rule_engine", "helper", None),
    ]


async def test_agents_see_only_the_input_their_step_prepares():
    png = (FIXTURES / "synthetic_message.png").read_bytes()
    result = await orchestrator.investigate(text=RAW, image=png)

    assert result["verdict"]["outcome"] == "high_risk"
    assert result["explanation_source"] == "gemini"
    by_agent = {c["agent"]: c["contents"] for c in FakeGemini.calls}
    assert set(by_agent) == {"reader", "explainer"}  # fast mode: 2 Gemini calls

    reader = by_agent["reader"]
    assert len(reader) == 1  # one turn: the cleaned message + the screenshot, nothing else
    assert "[code removed]" in texts(reader) and "482913" not in texts(reader)
    assert any(p.inline_data for p in reader[0].parts)

    explainer = texts(by_agent["explainer"])
    assert "verdict_label" in explainer
    assert "fine-payment.example now" not in explainer  # never the raw message
    for call in FakeGemini.calls:
        assert "Check the message in state" not in texts(call["contents"])


async def test_agent_mode_records_the_investigators_tool_calls():
    result = await orchestrator.investigate(text=RAW, mode="agent")
    tools = {r["tool"] for r in result["tool_results"]}
    # The essential checks ran in code first; the agent only explored on top of them.
    assert {"lookup_service", "lookup_procedure", "verify_channel", "check_web_risk"} <= tools
    assert result["mode"] == "agent"
    assert [f["tool"] for f in result["exploration"]["findings"]] == ["lookup_service"]
    investigator = [c for c in FakeGemini.calls if c["agent"] == "investigator"]
    assert len(investigator) == 2  # the tool call, then the closing line
    sent = texts(investigator[0]["contents"])
    assert '"service_query": "traffic fine payment"' in sent
    assert "open_questions" in sent and "incomplete_evidence" in sent
    assert "lookup_institution" in tools  # the claimed institution: an essential check now
    assert "482913" not in sent


async def test_timeline_events_arrive_in_order():
    events = [e async for e in orchestrator.investigate_stream(text=RAW)]
    steps = [(e["step"], e["status"]) for e in events if e["type"] == "step"]
    assert steps == [
        ("extract", "started"),
        ("extract", "done"),
        ("investigate", "started"),
        ("investigate", "done"),
        ("review", "started"),
        ("review", "done"),
        ("decide", "done"),
        ("explain", "started"),
        ("explain", "done"),
    ]
    kinds = [e["type"] for e in events]
    assert kinds.index("notice") < kinds.index("claims") < kinds.index("verdict")
    assert kinds[-2:] == ["explanation", "done"]


async def test_manipulation_quotes_are_checked_against_the_message():
    FakeGemini.claims = CLAIMS | {
        "manipulation": [
            {"tactic": "urgency", "quote": "NOW"},  # case differs: still found
            {"tactic": "threat", "quote": "your licence will be suspended"},  # not in message
            {"tactic": "authority", "quote": "Pay your  traffic fine"},  # extra space
        ]
    }
    result = await orchestrator.investigate(text=RAW)

    tactics = {t["tactic"]: t for t in result["manipulation"]}
    assert set(tactics) == {"urgency", "authority"}  # the invented quote was dropped
    cleaned = RAW.replace("482913", "[code removed]")
    for t in tactics.values():
        assert cleaned[t["start"] : t["end"]] == t["quote"]
        assert t["explanation"]["en"] and t["label"]["si"] and t["source"] == "message"
    codes = {r["code"]: r for r in result["verdict"]["reasons"]}
    assert codes["manipulation_tactics"]["severity"] == "warning"
    assert "pressure_tactics" not in codes  # replaced by the detailed tactics


async def test_reviewer_requests_a_recheck_that_finds_the_service():
    FakeGemini.claims = CLAIMS | {"service_query": "zzqx unknown", "institution_claimed": ""}
    FakeGemini.review = {
        "enough": False,
        "reason": "Try the service named in the summary.",
        "requests": [{"check": "lookup_service", "value": "traffic fine payment"}],
    }
    events = [e async for e in orchestrator.investigate_stream(text=RAW)]
    result = events[-1]["result"]

    reviews = [e for e in events if e["type"] == "review"]
    assert [r["enough"] for r in reviews] == [False, True]  # recheck, then enough (no gaps)
    assert reviews[0]["gaps"] == ["service_not_identified"]
    services = [r for r in result["tool_results"] if r["tool"] == "lookup_service"]
    assert [s["status"] for s in services] == ["matched"]  # the failed search was replaced
    assert result["review"]["rounds"] == 1
    assert result["review"]["searches_tried"] == ["traffic fine payment"]
    assert not [e for e in events if e["type"] == "clarification_needed"]

    reviewer = [c for c in FakeGemini.calls if c["agent"] == "reviewer"]
    assert len(reviewer) == 1  # the second review found no gaps: no Gemini call
    sent = texts(reviewer[0]["contents"])
    assert "service_not_identified" in sent
    assert "482913" not in sent and "fine-payment.example now" not in sent  # no raw message


async def test_reviewer_asks_the_citizen_when_checks_cannot_help():
    FakeGemini.claims = CLAIMS | {"service_query": "zzqx unknown", "institution_claimed": ""}
    FakeGemini.review = {
        "enough": False,
        "reason": "Only the citizen knows the service.",
        "requests": [{"check": "ask_citizen", "value": "Which service is this about?"}],
    }
    events = [e async for e in orchestrator.investigate_stream(text=RAW)]
    asked = [e for e in events if e["type"] == "clarification_needed"]
    assert asked and asked[0]["question"] == "Which service is this about?"
    assert asked[0]["field"] == "service"
    assert len([c for c in FakeGemini.calls if c["agent"] == "reviewer"]) == 1


async def test_reviewer_rounds_are_capped(monkeypatch):
    FakeGemini.claims = CLAIMS | {"service_query": "zzqx unknown", "institution_claimed": ""}
    tries = iter(["qqq one", "qqq two", "qqq three"])

    def next_try():
        return {
            "enough": False,
            "reason": "Try again.",
            "requests": [{"check": "lookup_service", "value": next(tries)}],
        }

    calls = []
    original = FakeGemini.generate_content_async

    async def generate(self, llm_request, stream=False):
        instruction = str(llm_request.config.system_instruction or "")
        if "You review the evidence" in instruction:
            calls.append(1)
            yield LlmResponse(
                content=types.Content(role="model", parts=[types.Part(text=json.dumps(next_try()))])
            )
        else:
            async for r in original(self, llm_request, stream):
                yield r

    monkeypatch.setattr(FakeGemini, "generate_content_async", generate)
    monkeypatch.setattr(settings, "review_max_rounds", 5)
    result = await orchestrator.investigate(text=RAW)
    # Two failed searches close the "service" gap (find_gaps stops after 2 tries).
    assert result["review"]["searches_tried"] == ["qqq one", "qqq two"]
    assert len(calls) == 2
