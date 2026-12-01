"""The GovVerify multi-agent workflow (Google ADK Workflow graph).

    START -> intake -> reader -> investigator -> rule_engine -> helper

    intake        no AI     cleans the message (hidden characters, OTP/card/NIC masking), reads QR codes
    reader        Gemini    Reader agent: pulls the claims out of the text / screenshot (any language)
    investigator  Gemini*   Investigator agent: runs the verification tools and collects evidence
                            (*"fast" mode runs the same tools in code, with no Gemini call)
    rule_engine   no AI     decides the verdict from the evidence; no AI can change it
    helper        Gemini    Helper agent: explains the verdict, checked by the output guard

The steps share one ADK session state: each writes its results there and the next reads them.
Each AI agent runs as a child of its step and sees only the input its step prepares, never the
raw message or another agent's output. Steps also add progress events to state["timeline"],
which app/agents/orchestrator.py streams to the live timeline.

Gemini failures: with ALLOW_NO_AI_FALLBACK=false a step raises StepFailed (shown as an error);
with true it falls back to a basic check / template explanation.
"""

import logging
import re
from typing import Any

from google.adk.agents.context import Context
from google.adk.workflow import START, Workflow, node

from app.agents.extractor import ExtractedClaims, basic_extract, extract_claims
from app.agents.helper import explain, template_explanation
from app.agents.investigator import investigate_with_agent
from app.agents.llm import AIUnavailableError, inside_node
from app.config import settings
from app.engine.models import Verdict
from app.engine.pipeline import Claims, run_checks
from app.engine.rules import decide, evidence_ids_in
from app.safety.input_checks import clean_text
from app.safety.output_guard import check_explanation
from app.tools import check_freshness, get_guidance
from app.tools.qr import decode_qr
from app.tools.urls import parse_url

log = logging.getLogger(__name__)

# Step names in the live timeline, per workflow node.
STEP_OF = {"intake": "extract", "reader": "extract", "investigator": "investigate"}
STEP_OF |= {"rule_engine": "decide", "helper": "explain"}
CONFIRMATION_WORDS = re.compile(
    r"\b(confirmation|receipt|payment (was )?successful|successfully paid)\b", re.IGNORECASE
)


class StepFailed(Exception):
    """Gemini failed and the no-AI backup is off: show the error and stop."""

    def __init__(self, step: str, message: str):
        super().__init__(message)
        self.step = step


class StopInvestigation(Exception):
    """Nothing more can be checked (e.g. only an image, and Gemini is down)."""


def emit(ctx: Context, event: dict[str, Any]) -> None:
    """Add a progress event to the shared timeline."""
    ctx.state["timeline"] = [*ctx.state.get("timeline", []), event]


def _failed(step: str, exc: Exception) -> StepFailed:
    log.error("Gemini failed at %s: %s", step, exc)
    return StepFailed(step, f"Gemini failed: {exc}")


# ---------- 1. intake (no AI) ----------


def _input_from_content(content: Any) -> dict[str, Any]:
    """`adk web`: take the message text and image from the chat message."""
    parts = getattr(content, "parts", None) or []
    text = "\n".join(p.text for p in parts if p.text)
    image = next((p.inline_data for p in parts if p.inline_data), None)
    return {
        "text": text,
        "image": image.data if image else None,
        "mime_type": image.mime_type if image else "image/png",
    }


@node
async def intake(ctx: Context, node_input: Any) -> None:
    raw = ctx.state.get("input") or _input_from_content(node_input)
    cleaned, cleaned_note = clean_text(raw.get("text", "")), clean_text(raw.get("citizen_note", ""))
    text = cleaned.text
    masked = sorted(set(cleaned.masked + cleaned_note.masked))
    if masked:
        emit(
            ctx,
            {
                "type": "notice",
                "message": "Sensitive numbers were removed from your message before checking: "
                + ", ".join(masked)
                + ". Never share OTPs, PINs or card details.",
            },
        )
    image = raw.get("image")
    qr = decode_qr(image) if image else []  # read in code, so links are exact
    if qr:
        emit(ctx, {"type": "qr", "payloads": qr})
        text = "\n".join([text, *(f"QR code contains: {q}" for q in qr)]).strip()
    ctx.state["message"] = {
        "text": text,
        "citizen_note": cleaned_note.text,
        "image": image,
        "mime_type": raw.get("mime_type", "image/png"),
        "qr": qr,
        "hidden_characters": cleaned.hidden_characters,
    }


# ---------- 2. reader (Reader agent) ----------


def _merge_qr(extracted: ExtractedClaims, payloads: list[str]) -> ExtractedClaims:
    """Make sure every decoded QR link is investigated, exactly as encoded."""
    urls = list(extracted.urls)
    for q in payloads:
        if parse_url(q) and "." in q and q not in urls:
            urls.append(q)
    method = "qr_code" if extracted.method in {"other", "message_link"} else extracted.method
    return extracted.model_copy(update={"urls": urls, "method": method})


@node(rerun_on_resume=True)
async def reader(ctx: Context) -> None:
    msg = ctx.state["message"]
    ai_ok = True
    try:
        with inside_node(ctx):
            extracted = await extract_claims(
                msg["text"], msg["image"], msg["mime_type"], msg["citizen_note"]
            )
    except (AIUnavailableError, ValueError) as exc:
        if not settings.allow_no_ai_fallback:  # testing: show the real Gemini error
            raise _failed("extract", exc) from exc
        log.warning("extract fell back to regex: %s", exc)
        if not msg["text"]:
            raise StopInvestigation(
                "The AI service is unavailable, so the image could not be read. "
                "Please paste the message text instead."
            ) from exc
        ai_ok = False
        extracted = basic_extract(msg["text"], msg["citizen_note"])
        emit(
            ctx,
            {"type": "notice", "message": "The AI service is unavailable. A basic check was used."},
        )
    if msg["qr"]:
        extracted = _merge_qr(extracted, msg["qr"])
    ctx.state["claims"] = extracted.model_dump()
    ctx.state["ai_ok"] = ai_ok
    emit(ctx, {"type": "claims", "claims": extracted.model_dump()})
    emit(ctx, {"type": "step", "step": "extract", "status": "done"})


# ---------- 3. investigator (Investigator agent) ----------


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


def pipeline_claims(state: Any) -> Claims:
    extracted = ExtractedClaims.model_validate(state["claims"])
    claims = to_pipeline_claims(extracted, state.get("service_hint", ""))
    msg = state["message"]
    claims.signals["hidden_characters"] = msg["hidden_characters"]
    # Safety net: a confirmation/receipt always gets the sender check, even if Gemini missed it.
    if CONFIRMATION_WORDS.search(f"{msg['text']} {msg['citizen_note']}"):
        claims.claims_to_be_confirmation = True
    return claims


@node(rerun_on_resume=True)
async def investigator(ctx: Context) -> None:
    claims = pipeline_claims(ctx.state)
    results: list[dict[str, Any]] = []
    if ctx.state.get("mode") == "agent" and ctx.state["ai_ok"]:
        try:
            with inside_node(ctx):
                results = await investigate_with_agent(
                    ExtractedClaims.model_validate(ctx.state["claims"])
                )
            ev = evidence_ids_in(results)
            if ev:
                results.append(check_freshness(ev))
        except AIUnavailableError as exc:
            if not settings.allow_no_ai_fallback:
                raise _failed("investigate", exc) from exc
            log.warning("agent mode failed, using fast checks: %s", exc)
            emit(ctx, {"type": "notice", "message": "Switched to standard checks."})
            results = []
    if not results:
        results = run_checks(claims)
    ctx.state["tool_results"] = results
    for r in results:
        emit(
            ctx, {"type": "tool", "tool": r["tool"], "status": r["status"], "summary": r["summary"]}
        )
    emit(ctx, {"type": "step", "step": "investigate", "status": "done"})


# ---------- 4. rule engine (no AI) ----------


def guidance_items(scenarios: list[str]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for scenario in scenarios:
        res = get_guidance(scenario)
        for g in res.get("guidance", []):
            items.append({k: g[k] for k in ("id", "scenario", "action", "url", "phone", "email")})
    return items


@node
async def rule_engine(ctx: Context) -> None:
    claims = pipeline_claims(ctx.state)
    results = ctx.state["tool_results"]
    verdict = decide(
        results, user_already_acted=claims.user_already_acted, message_signals=claims.signals
    )
    service = next((r for r in results if r["tool"] == "lookup_service"), None)
    service_found = bool(service and service["status"] == "matched")
    if verdict.outcome != "high_risk" and not service_found and not ctx.state.get("service_hint"):
        emit(
            ctx,
            {
                "type": "clarification_needed",
                "question": ctx.state["claims"].get("clarification_question")
                or "Which government service is this message about?",
                "candidates": (service or {}).get("candidates", []),
            },
        )
    ctx.state["verdict"] = verdict.model_dump()
    ctx.state["guidance"] = guidance_items(verdict.guidance_scenarios)
    emit(ctx, {"type": "step", "step": "decide", "status": "done"})
    emit(ctx, {"type": "verdict", "verdict": verdict.model_dump()})


# ---------- 5. helper (Helper agent) ----------


@node(rerun_on_resume=True)
async def helper(ctx: Context) -> None:
    verdict = Verdict.model_validate(ctx.state["verdict"])
    guidance = ctx.state["guidance"]
    claims = ctx.state["claims"]
    explanation, source = template_explanation(verdict, guidance), "template"
    if ctx.state.get("explain", True) and ctx.state["ai_ok"]:
        try:
            with inside_node(ctx):
                text_out = await explain(verdict, guidance, claims["language"])
            problems = check_explanation(
                text_out,
                verdict.outcome,
                reasons=[r.message for r in verdict.reasons],
                disclosures=verdict.disclosures,
                guidance=guidance,
                urls=claims["urls"],
            )
            if problems:  # Gemini drifted from the verdict or invented a contact
                log.warning("explanation rejected by output guard: %s", problems)
                emit(ctx, {"type": "notice", "message": "A standard explanation is shown."})
                source = "template_guarded"
            else:
                explanation, source = text_out, "gemini"
        except AIUnavailableError as exc:
            if not settings.allow_no_ai_fallback:
                raise _failed("explain", exc) from exc
            log.warning("explain fell back to template: %s", exc)
        emit(ctx, {"type": "step", "step": "explain", "status": "done"})
    ctx.state["explanation"] = explanation
    ctx.state["explanation_source"] = source
    emit(ctx, {"type": "explanation", "text": explanation, "source": source})


# ---------- the graph ----------

govverify_workflow = Workflow(
    name="govverify",
    edges=[(START, intake, reader, investigator, rule_engine, helper)],
)
