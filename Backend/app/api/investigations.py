"""Investigation endpoints: start, live events (SSE), result, clarify, follow-up, report draft."""

import json
from collections.abc import AsyncIterator
from typing import Literal

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    Header,
    HTTPException,
    Query,
    Request,
    UploadFile,
)
from fastapi.responses import StreamingResponse

from app.agents.helper import follow_up
from app.agents.llm import AIUnavailableError
from app.api.report import build_report
from app.api.schemas import (
    IMAGE_TYPES,
    MAX_IMAGE_BYTES,
    MAX_TEXT_CHARS,
    ClarifyRequest,
    FollowUpRequest,
    FollowUpResponse,
    InvestigationCreated,
    InvestigationState,
    ReportDraft,
    ReportDraftRequest,
)
from app.api.store import Investigation, store
from app.safety.input_checks import detect_image_type
from app.safety.output_guard import check_follow_up
from app.safety.rate_limit import limit_requests

router = APIRouter(prefix="/api", tags=["investigations"])
KEEPALIVE_SECONDS = 15


def _get(investigation_id: str) -> Investigation:
    inv = store.get(investigation_id)
    if inv is None:
        raise HTTPException(404, "Investigation not found (it may have expired).")
    return inv


def _state(inv: Investigation) -> InvestigationState:
    clarification = next(
        (
            e
            for e in reversed(inv.events)
            if e["type"] == "clarification_needed" and e["run"] == inv.run
        ),
        None,
    )
    return InvestigationState(
        id=inv.id,
        status=inv.status,
        run=inv.run,
        error=inv.error,
        clarification=(
            {"question": clarification["question"], "candidates": clarification["candidates"]}
            if clarification and inv.status == "needs_clarification"
            else None
        ),
        result=inv.result,
    )


def _created(inv: Investigation, wait: bool) -> InvestigationCreated:
    return InvestigationCreated(
        id=inv.id,
        status=inv.status,
        events_url=f"/api/investigations/{inv.id}/events",
        result_url=f"/api/investigations/{inv.id}/result",
        result=inv.result if wait else None,
    )


@router.post(
    "/investigate",
    response_model=InvestigationCreated,
    status_code=202,
    dependencies=[Depends(limit_requests)],
)
async def start_investigation(
    text: str = Form("", description="The suspicious message text."),
    image: UploadFile | None = File(None, description="Screenshot (PNG, JPEG or WebP)."),
    mode: Literal["fast", "agent"] = Form("fast"),
    service_hint: str = Form("", max_length=300),
    citizen_note: str = Form("", max_length=1000, description="e.g. 'I already paid'"),
    wait: bool = Query(False, description="Wait and return the result in this response."),
) -> InvestigationCreated:
    """Start an investigation. Send multipart/form-data with `text` and/or `image`.

    Then either open `events_url` (Server-Sent Events) for the live timeline, or poll
    `result_url`. With `?wait=true` the result comes back directly in this response.
    """
    text = text.strip()
    if len(text) > MAX_TEXT_CHARS:
        raise HTTPException(413, f"Message is too long (max {MAX_TEXT_CHARS} characters).")
    data, mime = None, "image/png"
    if image is not None and image.filename:
        mime = (image.content_type or "").lower()
        if mime not in IMAGE_TYPES:
            raise HTTPException(415, "Image must be PNG, JPEG or WebP.")
        data = await image.read(MAX_IMAGE_BYTES + 1)
        if len(data) > MAX_IMAGE_BYTES:
            raise HTTPException(413, "Image is too large (max 5 MB).")
        real = detect_image_type(data)  # trust the file's bytes, not its declared type
        if real is None:
            raise HTTPException(415, "The file is not a valid PNG, JPEG or WebP image.")
        mime = real
    if not text and not data:
        raise HTTPException(422, "Send the message text, a screenshot, or both.")

    inv = store.create(
        text=text,
        image=data,
        mime_type=mime,
        mode=mode,
        citizen_note=citizen_note.strip(),
        service_hint=service_hint.strip(),
    )
    if wait:
        await store.execute(inv)
    else:
        store.start(inv)
    return _created(inv, wait)


@router.get("/investigations/{investigation_id}/events")
async def investigation_events(
    investigation_id: str,
    request: Request,
    after: int = Query(-1, description="Only events with seq greater than this."),
    last_event_id: str | None = Header(None),
) -> StreamingResponse:
    """Live timeline as Server-Sent Events. Replays past events first, then streams new ones.

    Each message has `event: <type>` and JSON `data` (see app/agents/orchestrator.py).
    The stream ends after the `status` event. Reconnect with `?after=<last seq>`.
    """
    inv = _get(investigation_id)
    if last_event_id and last_event_id.isdigit():
        after = max(after, int(last_event_id))

    async def stream() -> AsyncIterator[str]:
        sent = after
        while True:
            for event in inv.events[sent + 1 :]:
                payload = json.dumps(event, ensure_ascii=False, default=str)
                yield f"id: {event['seq']}\nevent: {event['type']}\ndata: {payload}\n\n"
                sent = event["seq"]
            if inv.finished and sent >= len(inv.events) - 1:
                return
            if await request.is_disconnected():
                return
            if not await inv.wait_for_events(sent + 1, KEEPALIVE_SECONDS):
                yield ": keepalive\n\n"

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/investigations/{investigation_id}/result", response_model=InvestigationState)
async def investigation_result(investigation_id: str) -> InvestigationState:
    """Current status, and the full result once finished."""
    return _state(_get(investigation_id))


@router.post(
    "/investigations/{investigation_id}/clarify",
    response_model=InvestigationCreated,
    status_code=202,
    dependencies=[Depends(limit_requests)],
)
async def clarify(
    investigation_id: str, body: ClarifyRequest, wait: bool = Query(False)
) -> InvestigationCreated:
    """Answer the clarification question (which service, or the sender shown on the message)
    and re-run the investigation."""
    inv = _get(investigation_id)
    if inv.status == "running":
        raise HTTPException(409, "The investigation is still running.")
    asked = next((e for e in reversed(inv.events) if e["type"] == "clarification_needed"), {})
    if asked.get("field") == "sender":
        note = f"Sender shown on the message: {body.answer.strip()}"
        inv.citizen_note = f"{inv.citizen_note}\n{note}".strip()
    else:
        inv.service_hint = body.answer.strip()
    inv.status = "running"
    if wait:
        await store.execute(inv)
    else:
        store.start(inv)
    return _created(inv, wait)


@router.post(
    "/investigations/{investigation_id}/follow-up",
    response_model=FollowUpResponse,
    dependencies=[Depends(limit_requests)],
)
async def investigation_follow_up(investigation_id: str, body: FollowUpRequest) -> FollowUpResponse:
    """Ask the helper a question about a finished investigation. The verdict never changes."""
    inv = _get(investigation_id)
    if not inv.result:
        raise HTTPException(409, "The investigation has no result yet.")
    r = inv.result
    context = {
        "verdict": r["verdict"]["label"],
        "reasons": [x["message"] for x in r["verdict"]["reasons"] if x["severity"] != "info"],
        "disclosures": r["verdict"]["disclosures"],
        "message_summary": r["claims"]["summary"],
        "urls": r["claims"]["urls"],
        "language": r["claims"]["language"],
        "guidance": r["guidance"],
        "explanation": r["explanation"],
    }
    try:
        answer = await follow_up(body.question, context)
    except AIUnavailableError as exc:
        raise HTTPException(503, f"The AI helper is unavailable: {exc}") from exc
    if check_follow_up(answer, context):  # unsafe claim or invented contact
        answer = (
            "I can't answer that reliably. Please follow the steps shown with your result, "
            "and contact the official service directly using details you find yourself."
        )
    return FollowUpResponse(answer=answer)


@router.post("/report-draft", response_model=ReportDraft)
async def report_draft(body: ReportDraftRequest) -> ReportDraft:
    """Draft a report to the right authority. Never sent automatically."""
    inv = _get(body.investigation_id)
    if not inv.result:
        raise HTTPException(409, "The investigation has no result yet.")
    return build_report(inv.result)
