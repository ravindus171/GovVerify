"""The multi-agent workflow with a fake Gemini: graph order, agent isolation, agent mode tools.

These run the real Reader / Investigator / Helper agents inside the ADK workflow; only the model
is replaced, so no quota is used.
"""

import json
from collections.abc import AsyncGenerator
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

    async def generate_content_async(
        self, llm_request: LlmRequest, stream: bool = False
    ) -> AsyncGenerator[LlmResponse, None]:
        agent = "reader" if llm_request.config.response_schema else "other"
        if llm_request.tools_dict:
            agent = "investigator"
        elif "verdict_label" in texts(llm_request.contents):
            agent = "explainer"
        FakeGemini.calls.append({"agent": agent, "contents": list(llm_request.contents)})
        if agent == "reader":
            part = types.Part(text=json.dumps(CLAIMS))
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
def fake_gemini(monkeypatch):
    FakeGemini.calls = []

    async def no_wait(*args, **kwargs):
        return None

    monkeypatch.setattr(settings, "google_api_key", "test-key")
    monkeypatch.setattr(settings, "allow_no_ai_fallback", False)
    monkeypatch.setattr(settings, "web_risk_api_key", "")
    monkeypatch.setattr(llm, "make_model", lambda name: FakeGemini(model=name))
    monkeypatch.setattr(llm, "pace_model_call", no_wait)
    with use_repository(JSONRepository(settings.data_path, include_pending=True)):
        yield


def test_graph_runs_the_agents_in_order():
    edges = [(e.from_node.name, e.to_node.name) for e in govverify_workflow.graph.edges]
    assert edges == [
        ("__START__", "intake"),
        ("intake", "reader"),
        ("reader", "investigator"),
        ("investigator", "rule_engine"),
        ("rule_engine", "helper"),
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
    tools = [r["tool"] for r in result["tool_results"]]
    assert tools == ["lookup_service", "check_freshness"]
    assert result["mode"] == "agent"
    investigator = [c for c in FakeGemini.calls if c["agent"] == "investigator"]
    assert len(investigator) == 2  # the tool call, then the closing line
    assert '"service_query": "traffic fine payment"' in texts(investigator[0]["contents"])
    assert "482913" not in texts(investigator[0]["contents"])


async def test_timeline_events_arrive_in_order():
    events = [e async for e in orchestrator.investigate_stream(text=RAW)]
    steps = [(e["step"], e["status"]) for e in events if e["type"] == "step"]
    assert steps == [
        ("extract", "started"),
        ("extract", "done"),
        ("investigate", "started"),
        ("investigate", "done"),
        ("decide", "done"),
        ("explain", "started"),
        ("explain", "done"),
    ]
    kinds = [e["type"] for e in events]
    assert kinds.index("notice") < kinds.index("claims") < kinds.index("verdict")
    assert kinds[-2:] == ["explanation", "done"]
