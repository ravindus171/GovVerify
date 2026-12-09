"""Running ADK agents: model setup, retries and the fallback model.

Inside the GovVerify workflow (app/agents/workflow.py) an agent runs as a child of the current
workflow node, so it shows up in the agent graph. Outside it (follow-up chat, scripts) it runs
on its own runner. Either way the agent sees only the input given here, never the raw session.
"""

import json
import logging
import uuid
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Any

from google.adk.agents import LlmAgent
from google.adk.models import Gemini
from google.adk.runners import InMemoryRunner
from google.genai import types

from app.config import settings
from app.safety.rate_limit import pace_model_call

log = logging.getLogger(__name__)

AgentFactory = Callable[[Gemini], LlmAgent]

# The workflow node currently running (set by app/agents/workflow.py).
_node_ctx: ContextVar[Any] = ContextVar("govverify_node_ctx", default=None)


@contextmanager
def inside_node(ctx: Any) -> Iterator[None]:
    """Agents run while this is active become children of the workflow node `ctx`."""
    token = _node_ctx.set(ctx)
    try:
        yield
    finally:
        _node_ctx.reset(token)


class AIUnavailableError(RuntimeError):
    """Gemini could not be reached (both main and fallback model failed)."""


def make_model(name: str) -> Gemini:
    return Gemini(
        model=name,
        retry_options=types.HttpRetryOptions(
            attempts=settings.gemini_retry_attempts,
            initial_delay=2.0,
            max_delay=20.0,
            http_status_codes=[429, 500, 503, 504],
        ),
    )


@dataclass
class AgentRun:
    text: str
    tool_calls: list[dict[str, Any]] = field(default_factory=list)  # {"name", "args"}
    tool_results: list[dict[str, Any]] = field(default_factory=list)  # tool return values
    model: str = ""


async def _run_once(agent: LlmAgent, parts: list[types.Part]) -> AgentRun:
    runner = InMemoryRunner(agent=agent, app_name="govverify")
    session = await runner.session_service.create_session(
        app_name="govverify", user_id="citizen", session_id=uuid.uuid4().hex
    )
    run = AgentRun(text="")
    message = types.Content(role="user", parts=parts)
    async for event in runner.run_async(
        user_id="citizen", session_id=session.id, new_message=message
    ):
        for call in event.get_function_calls():
            run.tool_calls.append({"name": call.name, "args": dict(call.args or {})})
        for resp in event.get_function_responses():
            if isinstance(resp.response, dict):
                run.tool_results.append(resp.response)
        if event.is_final_response() and event.content and event.content.parts:
            run.text = "".join(p.text or "" for p in event.content.parts if not p.thought)
    return run


async def _run_in_node(ctx: Any, agent: LlmAgent, parts: list[types.Part]) -> AgentRun:
    """Run `agent` as a child node of the current workflow node."""
    run = AgentRun(text="")

    def record_tool(tool, args, tool_context, tool_response):
        run.tool_calls.append({"name": tool.name, "args": dict(args or {})})
        if isinstance(tool_response, dict):
            run.tool_results.append(tool_response)

    agent.after_tool_callback = record_tool
    agent.include_contents = "none"  # never the session history or the raw user message
    if all(p.text is not None for p in parts):
        node_input = "\n".join(p.text for p in parts)
    else:  # images: ADK ignores Content node inputs, so set the first turn directly
        node_input = "(see attached content)"

        def give_input(callback_context, llm_request):
            if llm_request.contents:
                llm_request.contents[0] = types.Content(role="user", parts=parts)

        agent.before_model_callback = [pace_model_call, give_input]
    out = await ctx.run_node(agent, node_input=node_input)
    run.text = out if isinstance(out, str) else json.dumps(out, ensure_ascii=False)
    return run


async def run_agent(factory: AgentFactory, parts: list[types.Part]) -> AgentRun:
    """Run an agent on the main model, then the fallback model if the main one fails."""
    if not settings.google_api_key:
        raise AIUnavailableError("GOOGLE_API_KEY is not set")
    models = list(dict.fromkeys([settings.gemini_model, settings.gemini_fallback_model]))
    last_error: Exception | None = None
    for name in filter(None, models):
        try:
            agent = factory(make_model(name))
            agent.before_model_callback = pace_model_call  # queue under the per-minute limit
            ctx = _node_ctx.get()
            run = await (_run_in_node(ctx, agent, parts) if ctx else _run_once(agent, parts))
            run.model = name
            return run
        except Exception as exc:  # noqa: BLE001 - any model/network error falls through
            log.warning("Gemini model %s failed (%s)", name, type(exc).__name__)
            last_error = exc
    raise AIUnavailableError(safe_error(last_error)) from last_error


def safe_error(exc: Exception | None, limit: int = 300) -> str:
    """Short error text with the API key removed, safe to show in the UI."""
    text = str(exc or "unknown error")
    for secret in (settings.google_api_key, settings.web_risk_api_key):
        if secret:
            text = text.replace(secret, "***")
    return text if len(text) <= limit else text[: limit - 3] + "..."


def text_part(text: str) -> types.Part:
    return types.Part(text=text)


def image_part(data: bytes, mime_type: str) -> types.Part:
    return types.Part.from_bytes(data=data, mime_type=mime_type)
