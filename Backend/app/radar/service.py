"""Running the Campaign Radar in the background, and resuming it when an admin decides.

`schedule_case(result)` is called when a citizen's investigation finishes. It saves an
anonymised case and starts the radar workflow as a background task, so the citizen never
waits for it. A workflow that proposes a campaign pauses at its human-approval step;
`review_campaign` resumes it with the admin's decision.
"""

import asyncio
import hashlib
import json
import logging
import uuid
from dataclasses import dataclass
from typing import Any

from google.adk.runners import InMemoryRunner
from google.genai import types

from app.config import settings
from app.radar.store import Campaign, Case, get_radar_store, now, store_of, use_radar_store
from app.radar.workflow import interrupt_id, radar_workflow
from app.safety.input_checks import scrub_personal

log = logging.getLogger(__name__)
RECORDED_OUTCOMES = {"high_risk", "unverified"}
REQUEST_INPUT = "adk_request_input"


@dataclass
class _Paused:
    runner: InMemoryRunner
    session_id: str
    invocation_id: str


_paused: dict[str, _Paused] = {}  # campaign id -> workflow waiting for approval
_lock = asyncio.Lock()  # one analysis at a time, so two cases never propose the same campaign
_tasks: set[asyncio.Task] = set()


def case_from_result(result: dict[str, Any]) -> Case | None:
    """Anonymised fingerprint of a finished investigation (None if there is nothing to match)."""
    outcome = result.get("verdict", {}).get("outcome", "")
    if outcome not in RECORDED_OUTCOMES:
        return None
    claims = result.get("claims", {})
    tools = result.get("tool_results", [])
    hosts = [
        r["host"]
        for r in tools
        if r.get("tool") == "verify_domain" and r.get("host") and r["status"] != "official_host"
    ]
    service = next(
        (r for r in tools if r.get("tool") == "lookup_service" and r["status"] == "matched"), None
    )
    case = Case(
        outcome=outcome,
        service_id=service["service"]["id"] if service else "",
        hosts=list(dict.fromkeys(hosts)),
        sender=(claims.get("sender") or "")[:60],
        phones=[p[:30] for p in claims.get("phone_numbers", [])][:5],
        tactics=list(dict.fromkeys(t["tactic"] for t in result.get("manipulation", []))),
        # Gemini's neutral one-line summary, with personal details removed before storing.
        summary=scrub_personal(claims.get("summary") or "")[:200],
    )
    if not (case.hosts or case.sender or case.phones):
        return None
    return case


async def analyse(case_id: str) -> dict[str, Any]:
    """Run the radar workflow for one case. Returns its result (and pauses for approval)."""
    async with _lock:
        runner = InMemoryRunner(node=radar_workflow, app_name="campaign_radar")
        session = await runner.session_service.create_session(
            app_name="campaign_radar",
            user_id="radar",
            session_id=uuid.uuid4().hex,
            state={"case_id": case_id},
        )
        start = types.Content(role="user", parts=[types.Part(text="Analyse the new case.")])
        paused_on = None
        async for event in runner.run_async(
            user_id="radar", session_id=session.id, new_message=start
        ):
            for call in event.get_function_calls():
                if call.name == REQUEST_INPUT:
                    paused_on = event.invocation_id
        state = (
            await runner.session_service.get_session(
                app_name="campaign_radar", user_id="radar", session_id=session.id
            )
        ).state
        if paused_on and state.get("campaign_id"):
            _paused[state["campaign_id"]] = _Paused(runner, session.id, paused_on)
            return {"action": "awaiting_approval", "campaign_id": state["campaign_id"]}
        return state.get("radar_result", {"action": "none"})


def schedule_case(result: dict[str, Any], source_key: str = "", reporter_key: str = "") -> Case | None:
    """Record a finished investigation and analyse it in the background. A report already
    recorded (same source_key) is not recorded or analysed again."""
    if not settings.radar_enabled:
        return None
    case = case_from_result(result)
    if case is None:
        return None
    case.source_key = source_key
    case.reporter_key = reporter_key
    stored = get_radar_store().add_case(case)
    if stored.id != case.id:
        return stored  # duplicate submission: counted once
    task = asyncio.create_task(_analyse_quietly(case.id))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
    return case


async def _analyse_quietly(case_id: str) -> None:
    try:
        outcome = await analyse(case_id)
        log.info("radar %s: %s", case_id, outcome)
    except Exception:
        log.exception("radar failed for %s", case_id)


async def review_campaign(campaign_id: str, approve: bool, note: str = "") -> Campaign | None:
    """Apply an admin's decision: resume the paused workflow, or update directly after a
    restart (the paused workflow lives in memory)."""
    store = store_of(campaign_id)
    if store is None:
        return None
    async with _lock:
        with use_radar_store(store):
            camp = store.get_campaign(campaign_id)
            if camp is None or camp.status != "pending":
                return None
            return await _review(store, campaign_id, approve, note)


def warning_revision(warning: dict[str, str]) -> str:
    payload = json.dumps(warning, sort_keys=True, ensure_ascii=False).encode()
    return hashlib.sha256(payload).hexdigest()


async def edit_warning(campaign_id: str, warning: dict[str, str] | None, revision: str = "") -> Campaign | None:
    """Save a private draft or explicitly approve the exact reviewed draft."""
    store = store_of(campaign_id)
    if store is None:
        return None
    async with _lock:
        camp = store.get_campaign(campaign_id)
        if not camp or camp.status != "approved":
            return None
        if warning is not None:
            camp.pending_warning = warning
        elif camp.pending_warning and revision == warning_revision(camp.pending_warning):
            camp.warning = camp.pending_warning
            camp.pending_warning = None
            camp.reviewed_at = now()
        else:
            return None
        return store.update_campaign(camp)


async def _review(store, campaign_id: str, approve: bool, note: str) -> Campaign | None:
    camp = store.get_campaign(campaign_id)
    paused = _paused.pop(campaign_id, None)
    if paused is None:
        camp.status = "approved" if approve else "rejected"
        camp.reviewed_at = now()
        camp.review_note = note[:300]
        return store.update_campaign(camp)
    answer = types.Content(
        role="user",
        parts=[
            types.Part(
                function_response=types.FunctionResponse(
                    id=interrupt_id(campaign_id),
                    name=REQUEST_INPUT,
                    response={"result": {"approve": approve, "note": note}},
                )
            )
        ],
    )
    async for _ in paused.runner.run_async(
        user_id="radar",
        session_id=paused.session_id,
        new_message=answer,
        invocation_id=paused.invocation_id,
    ):
        pass
    return store.get_campaign(campaign_id)


def forget_paused(campaign_id: str) -> None:
    """Drop a paused approval workflow (its campaign was removed, e.g. by a demo reset)."""
    _paused.pop(campaign_id, None)


async def wait_for_background() -> None:
    """Let running radar analyses finish (tests and shutdown)."""
    while _tasks:
        await asyncio.gather(*list(_tasks), return_exceptions=True)
