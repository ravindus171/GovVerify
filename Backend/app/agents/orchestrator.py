"""Runs the GovVerify multi-agent workflow (app/agents/workflow.py) and streams its progress.

`investigate_stream` yields progress events (the API sends them over SSE for the live timeline):
    {"type": "step", "step": "extract" | "investigate" | "decide" | "explain", "status": ...}
    {"type": "qr", "payloads": [...]}           (QR codes decoded from the image)
    {"type": "claims", "claims": {...}}
    {"type": "tool", "tool": ..., "status": ..., "summary": ...}
    {"type": "notice", "message": ...}           (no-AI backup used; ALLOW_NO_AI_FALLBACK=true)
    {"type": "error", "step": ..., "message": ...} (Gemini failed; ALLOW_NO_AI_FALLBACK=false)
    {"type": "clarification_needed", "question": ..., "candidates": [...]}
    {"type": "verdict", "verdict": {...}}
    {"type": "explanation", "text": ..., "source": "gemini" | "template" | "template_guarded"}
    {"type": "done", "result": {...}}
"""

import logging
import uuid
from collections.abc import AsyncIterator
from typing import Any, Literal

from google.adk.runners import InMemoryRunner
from google.genai import types

from app.agents import workflow
from app.agents.llm import AIUnavailableError  # noqa: F401 - re-exported for callers
from app.agents.workflow import STEP_OF, StepFailed, StopInvestigation

log = logging.getLogger(__name__)
Mode = Literal["fast", "agent"]

# Shown when the next workflow step starts (the step's own events arrive when it finishes).
STARTS_AFTER = {"reader": "investigate", "rule_engine": "explain"}
NEXT_NODE = {
    "intake": "reader",
    "reader": "investigator",
    "investigator": "rule_engine",
    "rule_engine": "helper",
}


def _node_name(event: Any) -> str:
    """Top-level workflow step that produced `event` ('' for agents inside a step)."""
    path = getattr(getattr(event, "node_info", None), "path", "") or ""
    parts = path.split("/")
    return parts[1].split("@")[0] if len(parts) == 2 else ""


async def investigate_stream(
    text: str = "",
    image: bytes | None = None,
    mime_type: str = "image/png",
    *,
    service_hint: str = "",
    citizen_note: str = "",
    mode: Mode = "fast",
    explain_result: bool = True,
) -> AsyncIterator[dict[str, Any]]:
    runner = InMemoryRunner(node=workflow.govverify_workflow, app_name="govverify")
    session = await runner.session_service.create_session(
        app_name="govverify",
        user_id="citizen",
        session_id=uuid.uuid4().hex,
        state={
            "input": {
                "text": text,
                "image": image,
                "mime_type": mime_type,
                "citizen_note": citizen_note,
            },
            "service_hint": service_hint.strip(),
            "mode": mode,
            "explain": explain_result,
        },
    )
    yield {"type": "step", "step": "extract", "status": "started"}
    state: dict[str, Any] = {}
    sent = 0
    current = "extract"
    # The agents never see this message: each step gives its agent only the input it prepares.
    start = types.Content(role="user", parts=[types.Part(text="Check the message in state.")])
    try:
        async for event in runner.run_async(
            user_id="citizen", session_id=session.id, new_message=start
        ):
            name = _node_name(event)
            if not name:
                continue
            state.update(event.actions.state_delta if event.actions else {})
            timeline = state.get("timeline", [])
            for item in timeline[sent:]:
                yield item
            sent = len(timeline)
            current = STEP_OF.get(NEXT_NODE.get(name, ""), current)
            nxt = STARTS_AFTER.get(name)
            if nxt == "explain" and not (explain_result and state.get("ai_ok")):
                nxt = None
            if nxt:
                step = {"type": "step", "step": nxt, "status": "started"}
                yield step | ({"mode": mode} if nxt == "investigate" else {})
    except StepFailed as exc:
        yield {"type": "error", "step": exc.step, "message": str(exc)}
        yield {"type": "done", "result": None}
        return
    except StopInvestigation as exc:
        yield {"type": "notice", "message": str(exc)}
        yield {"type": "done", "result": None}
        return
    except Exception as exc:
        log.exception("workflow failed at %s", current)
        yield {"type": "error", "step": current, "message": f"Check failed: {exc}"}
        yield {"type": "done", "result": None}
        return

    yield {
        "type": "done",
        "result": {
            "claims": state["claims"],
            "verdict": state["verdict"],
            "guidance": state["guidance"],
            "explanation": state["explanation"],
            "explanation_source": state["explanation_source"],
            "tool_results": state["tool_results"],
            "mode": mode,
        },
    }


async def investigate(text: str = "", image: bytes | None = None, **kwargs) -> dict[str, Any]:
    """Run the whole investigation and return the final result (no streaming)."""
    final: dict[str, Any] | None = None
    async for event in investigate_stream(text, image, **kwargs):
        if event["type"] == "done":
            final = event["result"]
    return final or {}
