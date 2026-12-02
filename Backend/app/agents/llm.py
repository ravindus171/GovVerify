"""Running ADK agents: model setup, retries and the fallback model."""

import logging
import uuid
from collections.abc import Callable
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
            run = await _run_once(agent, parts)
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
