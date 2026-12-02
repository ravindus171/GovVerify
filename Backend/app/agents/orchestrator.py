"""End-to-end investigation: extract -> investigate -> rule engine -> explain.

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
import re
from collections.abc import AsyncIterator
from typing import Any, Literal

from app.agents.extractor import ExtractedClaims, basic_extract, extract_claims
from app.agents.helper import explain, template_explanation
from app.agents.investigator import investigate_with_agent
from app.agents.llm import AIUnavailableError
from app.config import settings
from app.engine.pipeline import Claims, run_checks
from app.engine.rules import decide, evidence_ids_in
from app.safety.input_checks import clean_text
from app.safety.output_guard import check_explanation
from app.tools import check_freshness, get_guidance
from app.tools.qr import decode_qr
from app.tools.urls import parse_url

log = logging.getLogger(__name__)
Mode = Literal["fast", "agent"]
CONFIRMATION_WORDS = re.compile(
    r"\b(confirmation|receipt|payment (was )?successful|successfully paid)\b", re.IGNORECASE
)


def to_pipeline_claims(c: ExtractedClaims, service_hint: str = "") -> Claims:
    return Claims(
        service_query=service_hint or c.service_query or c.institution_claimed or c.summary,
        method=c.method,
        urls=c.urls,
        summary=c.summary,
        user_already_acted=c.user_already_acted,
        sender=c.sender,
        claims_to_be_confirmation=c.claims_to_be_confirmation,
        signals={
            "pressure_tactics": c.pressure_tactics,
            "asks_for_secrets": c.asks_for_secrets,
            "contains_instructions_to_ai": c.contains_instructions_to_ai,
        },
    )


def _merge_qr(extracted: ExtractedClaims, payloads: list[str]) -> ExtractedClaims:
    """Make sure every decoded QR link is investigated, exactly as encoded."""
    urls = list(extracted.urls)
    for q in payloads:
        if parse_url(q) and "." in q and q not in urls:
            urls.append(q)
    method = "qr_code" if extracted.method in {"other", "message_link"} else extracted.method
    return extracted.model_copy(update={"urls": urls, "method": method})


def _ai_error(step: str, exc: Exception) -> dict[str, Any]:
    """Shown when the no-AI backup is switched off (ALLOW_NO_AI_FALLBACK=false)."""
    log.error("Gemini failed at %s: %s", step, exc)
    return {"type": "error", "step": step, "message": f"Gemini failed: {exc}"}


def guidance_items(scenarios: list[str]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for scenario in scenarios:
        res = get_guidance(scenario)
        for g in res.get("guidance", []):
            items.append({k: g[k] for k in ("id", "scenario", "action", "url", "phone", "email")})
    return items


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
    # ---------- 1. extract ----------
    yield {"type": "step", "step": "extract", "status": "started"}
    ai_ok = True
    # Safety: remove hidden characters and mask card / NIC / OTP numbers before anything else.
    cleaned, cleaned_note = clean_text(text), clean_text(citizen_note)
    text, citizen_note = cleaned.text, cleaned_note.text
    masked = sorted(set(cleaned.masked + cleaned_note.masked))
    if masked:
        yield {
            "type": "notice",
            "message": "Sensitive numbers were removed from your message before checking: "
            + ", ".join(masked)
            + ". Never share OTPs, PINs or card details.",
        }
    # QR codes are decoded in code so their links are read exactly.
    qr_payloads = decode_qr(image) if image else []
    if qr_payloads:
        yield {"type": "qr", "payloads": qr_payloads}
        qr_lines = [f"QR code contains: {q}" for q in qr_payloads]
        text = "\n".join([text, *qr_lines]).strip()
    try:
        extracted = await extract_claims(text, image, mime_type, citizen_note)
    except (AIUnavailableError, ValueError) as exc:
        if not settings.allow_no_ai_fallback:  # testing: show the real Gemini error
            yield _ai_error("extract", exc)
            yield {"type": "done", "result": None}
            return
        log.warning("extract fell back to regex: %s", exc)
        ai_ok = False
        if not text:
            yield {
                "type": "notice",
                "message": "The AI service is unavailable, so the image could not be read. "
                "Please paste the message text instead.",
            }
            yield {"type": "done", "result": None}
            return
        extracted = basic_extract(text, citizen_note)
        yield {
            "type": "notice",
            "message": "The AI service is unavailable. A basic check was used instead.",
        }
    if qr_payloads:
        extracted = _merge_qr(extracted, qr_payloads)
    yield {"type": "claims", "claims": extracted.model_dump()}
    yield {"type": "step", "step": "extract", "status": "done"}

    # ---------- 2. investigate ----------
    claims = to_pipeline_claims(extracted, service_hint)
    claims.signals["hidden_characters"] = cleaned.hidden_characters
    # Safety net: a confirmation/receipt always gets the sender check, even if Gemini missed it.
    if CONFIRMATION_WORDS.search(f"{text} {citizen_note}"):
        claims.claims_to_be_confirmation = True
    yield {"type": "step", "step": "investigate", "status": "started", "mode": mode}
    results: list[dict[str, Any]] = []
    if mode == "agent" and ai_ok:
        try:
            agent_claims = (
                extracted.model_copy(update={"service_query": clean_text(service_hint).text})
                if service_hint else extracted
            )
            results = await investigate_with_agent(agent_claims)
            ev = evidence_ids_in(results)
            if ev:
                results.append(check_freshness(ev))
        except AIUnavailableError as exc:
            if not settings.allow_no_ai_fallback:
                yield _ai_error("investigate", exc)
                yield {"type": "done", "result": None}
                return
            log.warning("agent mode failed, using fast checks: %s", exc)
            yield {"type": "notice", "message": "Switched to standard checks."}
            results = []
    if not results:
        results = run_checks(claims)
    for r in results:
        yield {"type": "tool", "tool": r["tool"], "status": r["status"], "summary": r["summary"]}
    yield {"type": "step", "step": "investigate", "status": "done"}

    # ---------- 3. decide (rule engine, no AI) ----------
    verdict = decide(
        results,
        user_already_acted=claims.user_already_acted,
        message_signals=claims.signals,
    )
    service = next((r for r in results if r["tool"] == "lookup_service"), None)
    service_found = bool(service and service["status"] == "matched")
    if verdict.outcome != "high_risk" and not service_found and not service_hint:
        yield {
            "type": "clarification_needed",
            "question": extracted.clarification_question
            or "Which government service is this message about?",
            "candidates": (service or {}).get("candidates", []),
        }
    yield {"type": "step", "step": "decide", "status": "done"}
    yield {"type": "verdict", "verdict": verdict.model_dump()}

    # ---------- 4. explain ----------
    guidance = guidance_items(verdict.guidance_scenarios)
    explanation, source = template_explanation(verdict, guidance), "template"
    if explain_result and ai_ok:
        yield {"type": "step", "step": "explain", "status": "started"}
        try:
            text_out = await explain(verdict, guidance, extracted.language)
            problems = check_explanation(
                text_out,
                verdict.outcome,
                reasons=[r.message for r in verdict.reasons],
                disclosures=verdict.disclosures,
                guidance=guidance,
                urls=extracted.urls,
            )
            if problems:  # Gemini drifted from the verdict or invented a contact
                log.warning("explanation rejected by output guard: %s", problems)
                yield {"type": "notice", "message": "A standard explanation is shown."}
                source = "template_guarded"
            else:
                explanation, source = text_out, "gemini"
        except AIUnavailableError as exc:
            if not settings.allow_no_ai_fallback:
                yield _ai_error("explain", exc)
                yield {"type": "done", "result": None}
                return
            log.warning("explain fell back to template: %s", exc)
        yield {"type": "step", "step": "explain", "status": "done"}
    yield {"type": "explanation", "text": explanation, "source": source}

    yield {
        "type": "done",
        "result": {
            "claims": extracted.model_dump(),
            "verdict": verdict.model_dump(),
            "guidance": guidance,
            "explanation": explanation,
            "explanation_source": source,
            "tool_results": results,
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
