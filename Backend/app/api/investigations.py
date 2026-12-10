"""Investigation endpoints: start, live events (SSE), result, clarify, follow-up, report draft."""

import hashlib
import hmac
import io
import json
import secrets
import unicodedata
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
from PIL import Image, UnidentifiedImageError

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
from app.safety.input_checks import clean_text, detect_image_type
from app.safety.output_guard import check_follow_up
from app.safety.rate_limit import client_key, limit_requests
from app.tools.qr import MAX_PIXELS

router = APIRouter(prefix="/api", tags=["investigations"])
KEEPALIVE_SECONDS = 15
_REPORTER_SECRET = secrets.token_bytes(32)  # ephemeral; never persist an address or secret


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
    request: Request,
    text: str = Form("", description="The suspicious message text."),
    image: UploadFile | None = File(None, description="Screenshot (PNG, JPEG or WebP)."),
    mode: Literal["fast", "agent"] = Form("fast"),
    service_hint: str = Form("", max_length=300),
    citizen_note: str = Form("", max_length=1000, description="e.g. 'I already paid'"),
    language: Literal["", "en", "si", "ta"] = Form(
        "", description="Language for the explanation. Empty: the message's own language."
    ),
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
        try:
            with Image.open(io.BytesIO(data)) as decoded:
                if decoded.width * decoded.height > MAX_PIXELS:
                    raise HTTPException(413, "Image dimensions are too large.")
                decoded.verify()
        except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as exc:
            raise HTTPException(415, "The image could not be decoded safely.") from exc
        mime = real
    if not text and not data:
        raise HTTPException(422, "Send the message text, a screenshot, or both.")

    # Store only the masked text (no OTP, card or NIC numbers), never the raw submission.
    cleaned, note, hint = (
        clean_text(text), clean_text(citizen_note.strip()), clean_text(service_hint.strip())
    )
    image_digest = hashlib.sha256(data or b"").hexdigest()
    normalised_text = " ".join(unicodedata.normalize("NFKC", cleaned.text).casefold().split())
    client = client_key(request)
    reporter_key = (
        hmac.new(_REPORTER_SECRET, client.encode(), hashlib.sha256).hexdigest()
        if client != "unknown" else ""
    )
    parts = [client, normalised_text, image_digest]
    digest = hashlib.sha256("|".join(parts).encode()).hexdigest()[:24]
    inv = store.create(
        text=cleaned.text,
        image=data,
        mime_type=mime,
        mode=mode,
        citizen_note=note.text,
        service_hint=hint.text,
        language=language,
        masked=sorted(set(cleaned.masked + note.masked + hint.masked)),
        hidden_characters=(cleaned.hidden_characters or note.hidden_characters or hint.hidden_characters),
        source_key=digest,
        reporter_key=reporter_key,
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
    While nothing new happens, an `event: ping` (data {"type": "ping", "seq", "run"}) is sent
    every 15 seconds: listen for it to keep a client-side timeout alive.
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
            # Wait for the event after `sent` (index sent + 1, so sent + 2 events in total).
            if not await inv.wait_for_events(sent + 2, KEEPALIVE_SECONDS):
                # A named event (not a comment) so the browser sees it and can reset its
                # timeout while a long step (e.g. a queued Gemini call) is still running.
                # It has no id line, so it never changes the resume position.
                ping = json.dumps({"type": "ping", "seq": sent, "run": inv.run})
                yield f"event: ping\ndata: {ping}\n\n"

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
    if inv.status != "needs_clarification":
        raise HTTPException(409, "The investigation is not awaiting clarification.")
    asked = next((e for e in reversed(inv.events) if e["type"] == "clarification_needed" and e["run"] == inv.run), {})
    cleaned_answer = clean_text(body.answer.strip())
    answer = cleaned_answer.text
    if not answer:
        raise HTTPException(422, "The clarification answer must not be empty.")
    inv.masked = sorted(set(inv.masked + cleaned_answer.masked))
    inv.hidden_characters = inv.hidden_characters or cleaned_answer.hidden_characters
    if asked.get("field") == "sender":
        note = f"Sender shown on the message: {answer}"
        inv.citizen_note = f"{inv.citizen_note}\n{note}".strip()
    else:
        inv.service_hint = answer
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
    if inv.status != "completed" or not inv.result:
        raise HTTPException(409, "The investigation has no result yet.")
    r = inv.result
    context = {
        "verdict": r["verdict"]["label"],
        "reasons": [x["message"] for x in r["verdict"]["reasons"] if x["severity"] != "info"],
        "disclosures": r["verdict"]["disclosures"],
        "message_summary": r["claims"]["summary"],
        "urls": r["claims"]["urls"],
        "language": body.language or inv.language or r["claims"]["language"],
        "guidance": r["guidance"],
        "explanation": r["explanation"],
    }
    try:
        answer = await follow_up(clean_text(body.question).text, context)
    except AIUnavailableError as exc:
        raise HTTPException(503, f"The AI helper is unavailable: {exc}") from exc
    if check_follow_up(answer, context):  # unsafe claim or invented contact
        safe_answers = {
            "en": (
                "I can't answer that reliably. Please follow the steps shown with your result, "
                "and contact the official service directly using details you find yourself."
            ),
            "si": (
                "මට එයට විශ්වාසදායක පිළිතුරක් දිය නොහැක. ඔබේ ප්‍රතිඵලය සමඟ දක්වා ඇති පියවර "
                "අනුගමනය කරන්න. ඔබම සොයාගත් සම්බන්ධතා තොරතුරු භාවිත කර නිල සේවාව සෘජුව අමතන්න."
            ),
            "ta": (
                "நம்பகமான பதிலை என்னால் வழங்க முடியவில்லை. உங்கள் முடிவுடன் காட்டப்பட்டுள்ள "
                "படிகளைப் பின்பற்றுங்கள். நீங்களே கண்டறிந்த தொடர்பு விவரங்களைப் பயன்படுத்தி "
                "அதிகாரப்பூர்வ சேவையை நேரடியாகத் தொடர்புகொள்ளுங்கள்."
            ),
        }
        answer = safe_answers.get(context["language"], safe_answers["en"])
    return FollowUpResponse(answer=answer)


@router.post("/report-draft", response_model=ReportDraft)
async def report_draft(body: ReportDraftRequest) -> ReportDraft:
    """Draft a report to the right authority. Never sent automatically."""
    inv = _get(body.investigation_id)
    if not inv.result:
        raise HTTPException(409, "The investigation has no result yet.")
    return build_report(inv.result, has_screenshot=inv.image is not None)
