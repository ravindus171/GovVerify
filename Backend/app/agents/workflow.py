"""The GovVerify multi-agent workflow (Google ADK Workflow graph).

    START -> intake -> reader -> (link_checks ║ service_checks) -> gather -> investigator ─┐
                                                                                         v
               ┌──────────────── recheck <──"recheck"── reviewer <───────────────────────┘
               └──────────────────────────────────────> reviewer ──"enough"──> rule_engine -> helper

    intake         no AI    cleans the message (hidden characters, OTP/card/NIC masking), reads QR
    reader         Gemini   Reader agent: claims + manipulation tactics (quotes verified in code)
    link_checks    no AI    ┐ the essential checks, in BOTH modes, at the same time (parallel
    service_checks no AI    ┘ investigation); each runs its own independent tool calls too
    investigator   Gemini   detailed ("agent") mode only: the Investigator agent explores what the
                            essential checks left ambiguous, contradictory or incomplete (no call
                            when nothing is open; quick mode skips it)
    reviewer       Gemini   Evidence Reviewer agent: enough evidence, or request more checks?
                            (skipped, no Gemini call, when code finds no gaps)
    recheck        no AI    runs the requested checks from a fixed list, then back to reviewer
    rule_engine    no AI    decides the verdict from the evidence; no AI can change it
    helper         Gemini   Helper agent: explains the verdict, checked by the output guard

The Scam Campaign Radar (app/radar) is a separate background agent: it groups finished
investigations into campaigns, and approved campaigns come back here through the
check_active_campaigns tool.

Steps share one ADK session state. Steps that can run at the same time write different keys
(link_results / service_results), and each step writes its progress events to its own
"timeline:<step>" key, which app/agents/orchestrator.py streams to the live timeline.
Each AI agent sees only the input its step prepares, never the raw message.

Gemini failures: with ALLOW_NO_AI_FALLBACK=false the reader and helper raise StepFailed (shown
as an error); with true they fall back to a basic check / template explanation. The
investigator and reviewer only add evidence: if they fail, the error is shown as a notice,
recorded in "unavailable", and the findings collected so far are kept.
"""

import asyncio
import logging
import re
from typing import Any

from google.adk.agents.context import Context
from google.adk.events.event import Event
from google.adk.workflow import START, JoinNode, Workflow, node

from app.agents.extractor import URL_RE, ExtractedClaims, basic_extract, extract_claims
from app.agents.helper import explain, template_explanation
from app.agents.investigator import explore_with_agent, open_questions
from app.agents.llm import AIUnavailableError, inside_node, safe_error
from app.agents.reviewer import allowed_requests, find_gaps, review_evidence
from app.config import settings
from app.engine import signals
from app.engine.manipulation import validate_tactics
from app.engine.models import Verdict
from app.engine.pipeline import (
    SERVICE_TOOLS,
    Claims,
    coverage,
    link_checks_parallel,
    service_checks_parallel,
    with_freshness,
)
from app.engine.rules import decide
from app.safety.input_checks import clean_text
from app.safety.output_guard import check_explanation
from app.tools import get_guidance, lookup_institution, lookup_service
from app.tools.qr import decode_qr
from app.tools.urls import parse_url

log = logging.getLogger(__name__)

# Step names in the live timeline, per workflow node.
STEP_OF = {
    "intake": "extract",
    "reader": "extract",
    "link_checks": "investigate",
    "service_checks": "investigate",
    "gather": "investigate",
    "investigator": "investigate",
    "reviewer": "review",
    "recheck": "review",
    "rule_engine": "decide",
    "helper": "explain",
}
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
    """Add a progress event to this step's own timeline (parallel steps never share a key)."""
    step = (ctx.node_path or "").rsplit("/", 1)[-1].split("@")[0] or "workflow"
    key = f"timeline:{step}"
    ctx.state[key] = [*ctx.state.get(key, []), event]


def emit_tools(ctx: Context, results: list[dict[str, Any]]) -> None:
    for r in results:
        emit(
            ctx, {"type": "tool", "tool": r["tool"], "status": r["status"], "summary": r["summary"]}
        )


def _failed(step: str, exc: Exception) -> StepFailed:
    log.error("Gemini failed at %s: %s", step, exc)
    return StepFailed(step, f"Gemini failed: {safe_error(exc)}")


def _unavailable(ctx: Context, step: str, exc: Exception) -> None:
    """An evidence-adding agent failed: show it, record it, keep the findings so far."""
    message = f"{step} could not run: {safe_error(exc)}"
    log.warning(message)
    ctx.state["unavailable"] = [*ctx.state.get("unavailable", []), message]
    emit(ctx, {"type": "notice", "message": message})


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
    # The API masks the submission before storing it; it passes on what it masked.
    masked = sorted(set(cleaned.masked + cleaned_note.masked + raw.get("masked", [])))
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
        "hidden_characters": cleaned.hidden_characters or bool(raw.get("hidden_characters")),
    }


# ---------- 2. reader (Reader agent + manipulation tactics) ----------


def _merge_qr(extracted: ExtractedClaims, payloads: list[str]) -> ExtractedClaims:
    """Make sure every decoded QR link is investigated, exactly as encoded."""
    urls = list(extracted.urls)
    for q in payloads:
        if parse_url(q) and "." in q and q not in urls:
            urls.append(q)
    method = "qr_code" if extracted.method in {"other", "message_link"} else extracted.method
    return extracted.model_copy(update={"urls": urls, "method": method})


def _correct_explicit_card_website(extracted: ExtractedClaims, source: str) -> ExtractedClaims:
    """Keep a clearly stated card-entry website from being labelled a bank app."""
    card_entry = re.search(
        r"\b(?:enter|type|submit|provide|input)\s+(?:your\s+)?card\s+(?:details|information|number)\b",
        source, re.IGNORECASE,
    )
    website = re.search(r"\b(?:website|webpage|web page|page|online)\b", source, re.IGNORECASE)
    negated = re.search(r"\b(?:do not|don't|never|avoid|without)\b", source, re.IGNORECASE)
    if card_entry and website and not negated:
        return extracted.model_copy(update={"method": "card_on_website"})
    return extracted


def _code_safety_nets(extracted: ExtractedClaims, source: str) -> ExtractedClaims:
    """Add flags the Reader agent missed (they only ever add caution, never remove it):
    a request for an OTP/PIN, text instructing an AI, and a bank-transfer alternative."""
    update: dict[str, Any] = {}
    if not extracted.asks_for_secrets and signals.asks_for_secrets(source):
        update["asks_for_secrets"] = True
    if not extracted.contains_instructions_to_ai and signals.instructions_to_ai(source):
        update["contains_instructions_to_ai"] = True
    others = list(extracted.other_methods)
    if signals.offers_bank_transfer(source) and "bank_transfer" not in [extracted.method, *others]:
        others.append("bank_transfer")
    others = [m for m in dict.fromkeys(others) if m != extracted.method]
    if others != extracted.other_methods:
        update["other_methods"] = others
    return extracted.model_copy(update=update) if update else extracted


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
    source = f"{msg['text']} {extracted.screenshot_text if msg['image'] else ''}"
    source_urls = [url.rstrip(".,;") for url in URL_RE.findall(source)]
    extracted = extracted.model_copy(update={"urls": list(dict.fromkeys([*source_urls, *extracted.urls]))[:20]})
    extracted = _correct_explicit_card_website(extracted, source)
    extracted = _code_safety_nets(extracted, source)
    # Keep only tactics whose quote is really in the message (or in the screenshot's text).
    tactics = validate_tactics(
        extracted.manipulation, msg["text"], extracted.screenshot_text if msg["image"] else ""
    )
    link_only = signals.is_link_only(
        source,
        extracted.urls,
        has_qr=bool(msg["qr"]),
        amount=extracted.amount_lkr,
        sender=extracted.sender,
        phone_numbers=extracted.phone_numbers,
        asks_for_secrets=extracted.asks_for_secrets,
        pressure=extracted.pressure_tactics,
        tactics=len(tactics),
        confirmation=extracted.claims_to_be_confirmation,
    )
    ctx.state["claims"] = extracted.model_dump()
    ctx.state["manipulation"] = tactics
    ctx.state["link_only"] = link_only
    ctx.state["ai_ok"] = ai_ok
    emit(ctx, {"type": "claims", "claims": extracted.model_dump()})
    if tactics:
        emit(ctx, {"type": "manipulation", "tactics": tactics})
    emit(ctx, {"type": "step", "step": "extract", "status": "done"})


# ---------- 3. essential checks (both modes), then detailed exploration (agent mode) ----------


def to_pipeline_claims(
    c: ExtractedClaims, service_hint: str = "", link_only: bool = False
) -> Claims:
    # A bare link is checked as a website address; a service the citizen names turns it back
    # into a service check.
    link_only = link_only and not service_hint
    return Claims(
        service_query=service_hint or ("" if link_only else c.service_query),
        institution=c.institution_claimed,
        other_methods=list(c.other_methods),
        link_only=link_only,
        method=c.method,
        urls=c.urls,
        summary=c.summary,
        user_already_acted=c.user_already_acted,
        sender=c.sender,
        claims_to_be_confirmation=c.claims_to_be_confirmation,
        phone_numbers=c.phone_numbers,
        amount_lkr=c.amount_lkr,
        signals={
            "pressure_tactics": c.pressure_tactics,
            "asks_for_secrets": c.asks_for_secrets,
            "contains_instructions_to_ai": c.contains_instructions_to_ai,
        },
    )


def pipeline_claims(state: Any) -> Claims:
    extracted = ExtractedClaims.model_validate(state["claims"])
    claims = to_pipeline_claims(
        extracted, state.get("service_hint", ""), bool(state.get("link_only"))
    )
    msg = state["message"]
    claims.signals["hidden_characters"] = msg["hidden_characters"]
    # Safety net: a confirmation/receipt always gets the sender check, even if Gemini missed it.
    if CONFIRMATION_WORDS.search(f"{msg['text']} {msg['citizen_note']}"):
        claims.claims_to_be_confirmation = True
    return claims


def all_results(state: Any) -> list[dict[str, Any]]:
    """Every result that counts, including "radar_idle" (the campaign check ran)."""
    return [
        *state.get("service_results", []),
        *state.get("link_results", []),
        *state.get("extra_results", []),
    ]


def current_results(state: Any) -> list[dict[str, Any]]:
    """Every check result so far that the reviewer and rule engine use."""
    return [r for r in all_results(state) if r.get("status") != "radar_idle"]


def _shown(results: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [r for r in results if r.get("status") != "radar_idle"]


@node
async def link_checks(ctx: Context) -> None:
    """Link checks for every link (and active campaign match), all at the same time."""
    results = await link_checks_parallel(pipeline_claims(ctx.state))
    ctx.state["link_results"] = results
    emit_tools(ctx, _shown(results))


@node
async def service_checks(ctx: Context) -> None:
    """Identify the service, then run its checks at the same time."""
    results = await service_checks_parallel(pipeline_claims(ctx.state))
    ctx.state["service_results"] = results
    emit_tools(ctx, results)


gather = JoinNode(name="gather")  # waits for both parallel branches

# Agent findings that may reach the rule engine (code-checked paths only, see `investigator`).
RETRYABLE = {"check_failed", "unavailable"}


def _same_input(retry: dict[str, Any], old: dict[str, Any]) -> bool:
    """`retry` is the same check, on the same input, as the failed result `old`."""
    if retry.get("tool") != old.get("tool"):
        return False
    keys = [k for k in ("url", "host", "method", "service_id") if old.get(k)]
    shared = [k for k in keys if k in retry]
    return bool(shared) and all(retry[k] == old[k] for k in shared)


@node(rerun_on_resume=True)
async def investigator(ctx: Context) -> None:
    """Detailed mode: explore what the essential checks left open. Quick mode: nothing."""
    if ctx.state.get("mode") != "agent":
        ctx.state["exploration"] = None  # quick mode (the state write also ends the step)
        return
    record: dict[str, Any] = {"questions": [], "note": "", "findings": [], "used": []}
    ctx.state["exploration"] = record
    if not ctx.state["ai_ok"]:
        _unavailable(ctx, "Detailed investigation", AIUnavailableError("AI service unavailable"))
        return
    claims = ExtractedClaims.model_validate(ctx.state["claims"])
    results = current_results(ctx.state)
    questions = open_questions(
        ctx.state["claims"], results, link_only=pipeline_claims(ctx.state).link_only
    )
    record["questions"] = questions
    if not questions:
        emit(
            ctx,
            {
                "type": "tool",
                "tool": "investigator",
                "status": "nothing_to_explore",
                "summary": "The essential checks left nothing ambiguous, conflicting or missing.",
            },
        )
        return
    emit(
        ctx,
        {
            "type": "tool",
            "tool": "investigator",
            "status": "started",
            "summary": "Exploring: " + "; ".join(q["detail"] for q in questions),
        },
    )
    try:
        with inside_node(ctx):
            note, found = await explore_with_agent(claims, results, questions)
    except (AIUnavailableError, ValueError) as exc:
        _unavailable(ctx, "Detailed investigation", exc)
        return
    found = [r for r in found if r.get("tool") != "check_freshness"]
    emit_tools(ctx, _shown(found))
    record["note"], record["findings"] = note, found
    used = await _use_findings(ctx, found)
    record["used"] = used
    emit(
        ctx,
        {
            "type": "tool",
            "tool": "investigator",
            "status": "done",
            "summary": note or f"{len(found)} extra check(s) run.",
        },
    )
    ctx.state["exploration"] = record


async def _use_findings(ctx: Context, found: list[dict[str, Any]]) -> list[str]:
    """Let only code-checked agent findings into the evidence. Returns what was used."""
    used: list[str] = []
    service_results = list(ctx.state.get("service_results", []))
    link_results = list(ctx.state.get("link_results", []))
    extra = list(ctx.state.get("extra_results", []))
    have_service = any(
        r["tool"] == "lookup_service" and r["status"] == "matched" for r in service_results
    )
    # 1. The agent identified the service: code re-runs every essential service check for it
    #    (with the message's own method and links), replacing the earlier service results.
    match = next(
        (r for r in found if r["tool"] == "lookup_service" and r["status"] == "matched"), None
    )
    # An agent can call a lookup with an invented service name. A successful lookup
    # only proves the name exists, not that it appeared in the citizen's message.
    if match:
        message = ctx.state["message"]
        extracted = ctx.state["claims"]
        source = " ".join((message.get("text", ""), extracted.get("screenshot_text", "")))
        from app.tools.lookup import lookup_service

        supported = lookup_service(source)
        if supported.get("status") != "matched" or supported["service"]["id"] != match["service"]["id"]:
            match = None
    if match and not have_service:
        claims = pipeline_claims(ctx.state)
        claims.service_query = match["service"]["name"]
        new = await service_checks_parallel(claims)
        if any(r["tool"] == "lookup_service" and r["status"] == "matched" for r in new):
            service_results = [r for r in service_results if r["tool"] not in SERVICE_TOOLS] + new
            emit_tools(ctx, new)
            used.append(f"service identified: {match['service']['id']}")
    # 2. A retry of a failed or unavailable essential check with the same input replaces it.
    for lst in (service_results, link_results):
        for i, old in enumerate(lst):
            if old.get("status") not in RETRYABLE:
                continue
            retry = next(
                (r for r in found if _same_input(r, old) and r["status"] not in RETRYABLE), None
            )
            if retry:
                lst[i] = retry
                used.append(f"retried {old['tool']}")
    # 3. Institution lookups (compared with the link hosts by the rule engine).
    for r in found:
        if r["tool"] == "lookup_institution" and r["status"] == "found":
            extra.append(r)
            used.append(f"institution: {r['institution']['id']}")
    ctx.state["service_results"] = service_results
    ctx.state["link_results"] = link_results
    ctx.state["extra_results"] = extra
    return used


# ---------- 4. reviewer + recheck (Evidence Reviewer agent, bounded loop) ----------


@node(rerun_on_resume=True)
async def reviewer(ctx: Context) -> Event:
    rounds = ctx.state.get("review_rounds", 0)
    tried = ctx.state.get("review_tried", [])
    gaps = find_gaps(
        ctx.state["claims"],
        current_results(ctx.state),
        service_hint=ctx.state.get("service_hint", ""),
        tried=tried,
        asked=bool(ctx.state.get("review_question")),
        link_only=pipeline_claims(ctx.state).link_only,
    )

    def finish(reason: str) -> Event:
        emit(ctx, {"type": "review", "round": rounds, "enough": True, "reason": reason})
        emit(ctx, {"type": "step", "step": "review", "status": "done"})
        return Event(route="enough")

    if not gaps:
        return finish("The evidence needed for a decision has been collected.")
    if rounds >= settings.review_max_rounds:
        return finish("The re-check limit was reached; deciding with the evidence collected.")
    if not ctx.state["ai_ok"]:
        return finish("Extra checks need the AI service, which is unavailable.")
    try:
        with inside_node(ctx):
            decision = await review_evidence(
                ctx.state["claims"], current_results(ctx.state), gaps, tried
            )
    except (AIUnavailableError, ValueError) as exc:
        _unavailable(ctx, "Evidence review", exc)
        return finish("The evidence review could not run; deciding with the evidence collected.")

    requests = [] if decision.enough else allowed_requests(decision, gaps, tried)
    ctx.state["review_rounds"] = rounds + 1
    if not requests:
        return finish(decision.reason)
    ctx.state["review_requests"] = [r.model_dump() for r in requests]
    emit(
        ctx,
        {
            "type": "review",
            "round": rounds + 1,
            "enough": False,
            "gaps": gaps,
            "reason": decision.reason,
            "requests": [r.model_dump() for r in requests],
        },
    )
    return Event(route="recheck")


@node
async def recheck(ctx: Context) -> None:
    """Run the reviewer's requests. Only these three checks exist; values are length-capped."""
    claims = pipeline_claims(ctx.state)
    tried = list(ctx.state.get("review_tried", []))
    extra = list(ctx.state.get("extra_results", []))
    service_results = list(ctx.state.get("service_results", []))
    found = any(r["tool"] == "lookup_service" and r["status"] == "matched" for r in service_results)
    for req in ctx.state.get("review_requests", []):
        check, value = req["check"], req["value"]
        if check == "lookup_service" and not found:
            tried.append(value)
            res = await asyncio.to_thread(lookup_service, value)
            if res["status"] == "matched":
                found = True
                claims.service_query = value
                new = await service_checks_parallel(claims)
                service_results = [
                    r for r in service_results if r["tool"] not in SERVICE_TOOLS
                ] + new
                emit_tools(ctx, new)
            else:
                emit_tools(ctx, [res])
        elif check == "lookup_institution":
            tried.append(value)
            res = await asyncio.to_thread(lookup_institution, value)
            extra.append(res)
            emit_tools(ctx, [res])
        elif check == "ask_citizen":
            field = "sender" if "sender" in value.lower() else "service"
            ctx.state["review_question"] = {"question": value, "field": field}
    ctx.state["review_tried"] = tried
    ctx.state["extra_results"] = extra
    ctx.state["service_results"] = service_results


# ---------- 5. rule engine (no AI) ----------


def guidance_items(scenarios: list[str]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for scenario in scenarios:
        res = get_guidance(scenario)
        for g in res.get("guidance", []):
            keep = ("id", "scenario", "action", "url", "phone", "email", "contact_reviewed")
            item = {k: g[k] for k in keep}
            item["evidence_ids"] = [e["id"] for e in g.get("evidence", [])]
            items.append(item)
    return items


@node
async def rule_engine(ctx: Context) -> None:
    claims = pipeline_claims(ctx.state)
    before = current_results(ctx.state)
    results = with_freshness(before)
    emit_tools(ctx, results[len(before) :])  # the freshness check, run once over everything
    ctx.state["coverage"] = coverage(claims, all_results(ctx.state))
    verdict = decide(
        results,
        user_already_acted=claims.user_already_acted,
        message_signals=claims.signals,
        manipulation=ctx.state.get("manipulation", []),
        amount_lkr=claims.amount_lkr,
        link_only=claims.link_only,
        urls=claims.urls,
        missing_checks=ctx.state["coverage"]["missing"],
    )
    service = next((r for r in results if r["tool"] == "lookup_service"), None)
    service_found = bool(service and service["status"] == "matched")
    asked = ctx.state.get("review_question")
    if verdict.outcome != "high_risk" and (
        asked
        or (not service_found and not ctx.state.get("service_hint") and not claims.link_only)
    ):
        emit(
            ctx,
            {
                "type": "clarification_needed",
                "field": asked["field"] if asked else "service",
                "question": (asked or {}).get("question")
                or ctx.state["claims"].get("clarification_question")
                or "Which government service is this message about?",
                "candidates": (service or {}).get("candidates", []) if not service_found else [],
            },
        )
    ctx.state["tool_results"] = results
    ctx.state["verdict"] = verdict.model_dump()
    ctx.state["guidance"] = guidance_items(verdict.guidance_scenarios)
    emit(ctx, {"type": "step", "step": "decide", "status": "done"})
    emit(ctx, {"type": "verdict", "verdict": verdict.model_dump()})


# ---------- 6. helper (Helper agent) ----------


@node(rerun_on_resume=True)
async def helper(ctx: Context) -> None:
    verdict = Verdict.model_validate(ctx.state["verdict"])
    guidance = ctx.state["guidance"]
    claims = ctx.state["claims"]
    explanation, source = template_explanation(verdict, guidance), "template"
    if ctx.state.get("explain", True) and ctx.state["ai_ok"]:
        try:
            with inside_node(ctx):
                language = ctx.state.get("language") or claims["language"]
                text_out = await explain(verdict, guidance, language)
            problems = check_explanation(
                text_out,
                verdict.outcome,
                reasons=[r.message for r in verdict.reasons],
                disclosures=verdict.disclosures,
                guidance=guidance,
                urls=claims["urls"],
                language=language,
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
    edges=[
        (START, intake, reader),
        (reader, (link_checks, service_checks)),
        ((link_checks, service_checks), gather),
        (gather, investigator),
        (investigator, reviewer),
        (reviewer, {"recheck": recheck, "enough": rule_engine}),
        (recheck, reviewer),
        (rule_engine, helper),
    ],
)
