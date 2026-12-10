"""Runs the GovVerify multi-agent workflow (app/agents/workflow.py) and streams its progress.

`investigate_stream` yields progress events (the API sends them over SSE for the live timeline):
    {"type": "step", "step": "extract" | "investigate" | "review" | "decide" | "explain",
     "status": "started" | "done"}       ("investigate" started also has "mode", "parallel"
                                          and "adaptive": detailed mode explores open questions)
    {"type": "qr", "payloads": [...]}           (QR codes decoded from the image)
    {"type": "claims", "claims": {...}}
    {"type": "manipulation", "tactics": [...]}  (tactics whose quotes are in the message)
    {"type": "tool", "tool": ..., "status": ..., "summary": ...}
        (tool "investigator": detailed-mode exploration; status "started", "done" or
         "nothing_to_explore")
    {"type": "review", "round": n, "enough": bool, "reason": ..., "gaps"?, "requests"?}
    {"type": "notice", "message": ...}   (no-AI backup used, or an evidence-adding agent failed)
    {"type": "error", "step": ..., "message": ...} (Gemini failed; ALLOW_NO_AI_FALLBACK=false)
    {"type": "clarification_needed", "field": "service" | "sender", "question": ...,
     "candidates": [...]}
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


def _node_name(event: Any) -> str:
    """Top-level workflow step that produced `event` ('' for agents inside a step)."""
    path = getattr(getattr(event, "node_info", None), "path", "") or ""
    parts = path.split("/")
    return parts[1].split("@")[0] if len(parts) == 2 else ""


def _started_after(name: str, state: dict[str, Any], mode: str, explain: bool) -> list[dict]:
    """Step events to show once workflow step `name` finishes (a step's own events arrive
    only when it ends, so the next step's "started" is announced here)."""
    if name == "reader":
        return [
            {
                "type": "step",
                "step": "investigate",
                "status": "started",
                "mode": mode,
                "parallel": True,  # the essential checks run in parallel in both modes
                "adaptive": mode == "agent" and bool(state.get("ai_ok")),
            }
        ]
    if name == "investigator":
        return [
            {"type": "step", "step": "investigate", "status": "done"},
            {"type": "step", "step": "review", "status": "started"},
        ]
    if name == "rule_engine" and explain and state.get("ai_ok"):
        return [{"type": "step", "step": "explain", "status": "started"}]
    return []


async def investigate_stream(
    text: str = "",
    image: bytes | None = None,
    mime_type: str = "image/png",
    *,
    service_hint: str = "",
    citizen_note: str = "",
    mode: Mode = "fast",
    explain_result: bool = True,
    language: str = "",
    masked: list[str] | None = None,
    hidden_characters: bool = False,
) -> AsyncIterator[dict[str, Any]]:
    """`language`: the citizen's requested language (en/si/ta) for the explanation; empty means
    the message's language. `masked`: kinds of numbers the API already masked."""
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
                "masked": masked or [],
                "hidden_characters": hidden_characters,
            },
            "service_hint": service_hint.strip(),
            "mode": mode,
            "explain": explain_result,
            "language": language if language in {"en", "si", "ta"} else "",
        },
    )
    yield {"type": "step", "step": "extract", "status": "started"}
    state: dict[str, Any] = {}
    sent: dict[str, int] = {}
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
            delta = event.actions.state_delta if event.actions else {}
            state.update(delta)
            for key in [k for k in delta if k.startswith("timeline:")]:
                for item in state[key][sent.get(key, 0) :]:
                    yield item
                sent[key] = len(state[key])
            current = STEP_OF.get(name, current)
            for step in _started_after(name, state, mode, explain_result):
                current = step["step"]
                yield step
    except StepFailed as exc:
        yield {"type": "error", "step": exc.step, "message": str(exc)}
        yield {"type": "done", "result": None}
        return
    except StopInvestigation as exc:
        yield {"type": "notice", "message": str(exc)}
        yield {"type": "done", "result": None}
        return
    except Exception:
        log.exception("workflow failed at %s", current)  # details stay in the server log
        yield {
            "type": "error",
            "step": current,
            "message": "The check could not be completed because of a server error. "
            "Please try again.",
        }
        yield {"type": "done", "result": None}
        return

    yield {
        "type": "done",
        "result": {
            "claims": state["claims"],
            "manipulation": state.get("manipulation", []),
            "verdict": state["verdict"],
            "guidance": state["guidance"],
            "explanation": state["explanation"],
            "explanation_source": state["explanation_source"],
            "tool_results": state["tool_results"],
            "review": {
                "rounds": state.get("review_rounds", 0),
                "searches_tried": state.get("review_tried", []),
                "question": state.get("review_question"),
            },
            "mode": mode,
            # "link": only website address(es), checked as addresses; "message": everything else.
            "input_kind": "link" if state.get("link_only") else "message",
            # Essential checks: completed, failed (evidence missing) and missing.
            "coverage": state.get("coverage", {}),
            # Detailed mode only: open questions, the investigator's note and findings.
            "exploration": state.get("exploration"),
            # Agents that could not run (their error); findings collected so far were kept.
            "unavailable": state.get("unavailable", []),
        },
    }


async def investigate(text: str = "", image: bytes | None = None, **kwargs) -> dict[str, Any]:
    """Run the whole investigation and return the final result (no streaming)."""
    final: dict[str, Any] | None = None
    async for event in investigate_stream(text, image, **kwargs):
        if event["type"] == "done":
            final = event["result"]
    return final or {}
