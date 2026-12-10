"""The Scam Campaign Radar workflow (Google ADK Workflow graph), run once per new case.

    START -> prefilter ──"analyse"──> radar_agent -> validate ──"approve"──> approval -> publish
                 └─"skip"─> finish            └─"skip"─> finish   └─"added"─> finish

    prefilter    no AI    enough similar recent cases (or a matching campaign) to be worth a look?
                          Otherwise stop: no Gemini call.
    radar_agent  Gemini   Radar agent: searches past cases with its tools, proposes a campaign
    validate     no AI    the proposal must cite real recent cases that share its indicators,
                          meet RADAR_MIN_CASES, and its warning may only name those indicators
    approval     human    ADK human-input step: the workflow pauses until an admin approves or
                          rejects (POST /api/admin/campaigns/{id}/approve | reject)
    publish      no AI    approved campaigns go live; check_active_campaigns then matches them

Nothing reaches citizens until an admin approves it.
"""

import logging
import re
from typing import Any

from google.adk.agents.context import Context
from google.adk.events.event import Event
from google.adk.events.request_input import RequestInput
from google.adk.workflow import START, Workflow, node

from app.agents.llm import AIUnavailableError, inside_node
from app.config import settings
from app.radar import agent as radar_agent_module
from app.radar.store import Campaign, Case, Indicators, get_radar_store, norm_host, norm_phone, now

log = logging.getLogger(__name__)
URL_IN_TEXT = re.compile(r"(?:https?://|www\.)\S+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b", re.IGNORECASE)
PHONE_IN_TEXT = re.compile(r"\+?\d[\d\s-]{7,}\d")


def interrupt_id(campaign_id: str) -> str:
    return f"approve-{campaign_id}"


def _shares_indicator(case: Case, ind: dict[str, set[str]]) -> bool:
    return any(set(case.values(by)) & ind[by] for by in ("host", "sender", "phone"))


def _distinct_contexts(cases: list[Case]) -> list[Case]:
    # Reporter keys are only a network-context signal, never proof of distinct people.
    seen: set[str] = set()
    unique = []
    for case in cases:
        key = f"reporter:{case.reporter_key}" if case.reporter_key else f"case:{case.id}"
        if key not in seen:
            unique.append(case)
            seen.add(key)
    return unique


@node
async def prefilter(ctx: Context, node_input: Any) -> Event:
    store = get_radar_store()
    case = store.get_cases([ctx.state["case_id"]])
    if not case or store.campaign_of(case[0].id):
        ctx.state["radar_result"] = {"action": "none", "reason": "Case already handled."}
        return Event(route="skip")
    # One more step out too: a report linked through another (same phone, different link)
    # counts, because the Radar agent can follow that chain with its searches.
    first = {c.id: c for cases in store.similar(case[0]).values() for c in cases}
    similar = dict(first)
    for c in first.values():
        similar.update({x.id: x for cases in store.similar(c).values() for x in cases})
    similar.pop(case[0].id, None)
    count = len(_distinct_contexts([case[0], *similar.values()]))
    known = any(
        _shares_indicator(case[0], c.indicators.normalised())
        for c in store.list_campaigns()
        if c.status != "rejected"
    )
    if count < settings.radar_min_cases and not known:
        ctx.state["radar_result"] = {
            "action": "none",
            "reason": f"{count} similar reporter context(s); not enough for a campaign.",
        }
        return Event(route="skip")
    return Event(route="analyse")


@node(rerun_on_resume=True)
async def radar_agent(ctx: Context) -> None:
    case = get_radar_store().get_cases([ctx.state["case_id"]])[0]
    try:
        with inside_node(ctx):
            proposal = await radar_agent_module.propose_campaign(case)
        ctx.state["proposal"] = proposal.model_dump()
    except (AIUnavailableError, ValueError) as exc:
        log.warning("radar agent failed for %s: %s", case.id, exc)
        ctx.state["proposal"] = {"action": "none", "reason": f"Radar agent failed: {exc}"}


def _warning_problems(warning: dict[str, str], ind: dict[str, set[str]]) -> list[str]:
    problems = []
    for lang, text in warning.items():
        for url in URL_IN_TEXT.findall(text):
            if norm_host(url.rstrip(".,)")) not in ind["host"]:
                problems.append(f"{lang}: link not among the scam indicators ({url})")
        for phone in PHONE_IN_TEXT.findall(text):
            if norm_phone(phone) not in ind["phone"]:
                problems.append(f"{lang}: phone number not among the scam indicators")
    return problems


def translation_problems(warning: dict[str, str]) -> list[str]:
    """Flag missing scripts and foreign South Asian scripts; this cannot verify meaning."""
    problems = []
    for lang, lower, upper in (("si", 0x0D80, 0x0DFF), ("ta", 0x0B80, 0x0BFF)):
        value = warning.get(lang, "")
        if not any(lower <= ord(c) <= upper for c in value):
            problems.append(f"{lang}: expected script missing")
        if any(0x0980 <= ord(c) <= 0x0DFF and not lower <= ord(c) <= upper for c in value):
            problems.append(f"{lang}: unexpected Indic script")
    return problems


@node
async def validate(ctx: Context) -> Event:
    """Check the agent's proposal against the stored cases. No AI."""
    store = get_radar_store()
    p = ctx.state["proposal"]
    new_case = ctx.state["case_id"]

    def stop(reason: str) -> Event:
        ctx.state["radar_result"] = {"action": "none", "reason": reason}
        return Event(route="skip")

    if p["action"] == "none":
        return stop(p.get("reason") or "No campaign found.")

    if p["action"] == "add_to_campaign":
        camp = store.get_campaign(p.get("campaign_id", ""))
        case = store.get_cases([new_case])
        if not camp or camp.status == "rejected" or not case:
            return stop("Proposed campaign does not exist.")
        if not _shares_indicator(case[0], camp.indicators.normalised()):
            return stop("The case shares no indicator with that campaign.")
        if case[0].reporter_key and any(
            old.reporter_key == case[0].reporter_key for old in store.get_cases(camp.case_ids)
        ):
            return stop("This reporter context is already represented in the campaign.")
        if new_case not in camp.case_ids:
            camp.case_ids.append(new_case)
            store.update_campaign(camp)
        ctx.state["radar_result"] = {"action": "added", "campaign_id": camp.id}
        return Event(route="added")

    ind_model = Indicators.model_validate(p.get("indicators") or {})
    ind = {k: v - {""} for k, v in ind_model.normalised().items()}
    if not any(ind.values()):
        return stop("The proposal has no scam indicators.")
    cases = [c for c in store.get_cases(list(dict.fromkeys(p.get("case_ids", []))))]
    cutoff = now().timestamp() - settings.radar_window_hours * 3600
    cases = [c for c in cases if c.created_at.timestamp() >= cutoff and _shares_indicator(c, ind)]
    if new_case not in {c.id for c in cases}:
        return stop("The new case does not share the proposed indicators.")
    # Code completes the list: every recent case carrying one of the indicators belongs in,
    # even if the agent did not search for it (e.g. a phone number shared by another link).
    for by, values in ind.items():
        for value in values:
            cases += [c for c in store.find(by, value) if c.id not in {x.id for x in cases}]
    seen = {by: {v for c in cases for v in c.values(by)} for by in ("host", "sender", "phone")}
    if any(ind[by] - seen[by] for by in ind):
        return stop("The proposal names indicators that no recent case contains.")
    cases = _distinct_contexts([next(c for c in cases if c.id == new_case), *cases])
    if len(cases) < settings.radar_min_cases:
        return stop(f"Only {len(cases)} matching case(s); {settings.radar_min_cases} are needed.")
    warning = (p.get("warning") or {}) if isinstance(p.get("warning"), dict) else {}
    warning = {k: str(v).strip()[:600] for k, v in warning.items() if k in {"en", "si", "ta"}}
    if not warning.get("en"):
        return stop("The proposal has no warning text.")
    if any(not warning.get(lang) for lang in ("si", "ta")):
        return stop("The proposal needs a warning in English, Sinhala and Tamil.")
    problems = _warning_problems(warning, ind)
    if problems:
        return stop("Warning rejected: " + "; ".join(problems))
    problems = translation_problems(warning)
    if problems:
        return stop("Warning requires translation review: " + "; ".join(problems))

    tactics = sorted({t for c in cases for t in c.tactics})
    services = [c.service_id for c in cases if c.service_id]
    camp = store.add_campaign(
        Campaign(
            title=(p.get("title") or "Reported scam campaign").strip()[:80],
            case_ids=[c.id for c in cases],
            indicators=ind_model,
            service_id=max(set(services), key=services.count) if services else "",
            tactics=tactics,
            warning=warning,
            reason=(p.get("reason") or "")[:300],
        )
    )
    ctx.state["campaign_id"] = camp.id
    return Event(route="approve")


@node(rerun_on_resume=True)
async def approval(ctx: Context) -> Any:
    """Human in the loop: pause until an admin approves or rejects the campaign."""
    camp_id = ctx.state["campaign_id"]
    answer = ctx.resume_inputs.get(interrupt_id(camp_id))
    if answer is None:
        camp = get_radar_store().get_campaign(camp_id)
        return RequestInput(
            interrupt_id=interrupt_id(camp_id),
            message=f"Approve scam campaign warning '{camp.title}' ({camp.report_count} reports)?",
            payload=camp.public(),
        )
    ctx.state["decision"] = answer if isinstance(answer, dict) else {"approve": False}
    return None


@node
async def publish(ctx: Context) -> None:
    store = get_radar_store()
    camp = store.get_campaign(ctx.state["campaign_id"])
    decision = ctx.state.get("decision") or {}
    camp.status = "approved" if decision.get("approve") else "rejected"
    camp.reviewed_at = now()
    camp.review_note = str(decision.get("note", ""))[:300]
    store.update_campaign(camp)
    ctx.state["radar_result"] = {"action": camp.status, "campaign_id": camp.id}


@node
async def finish(ctx: Context) -> None:
    log.info("radar: %s", ctx.state.get("radar_result"))


radar_workflow = Workflow(
    name="campaign_radar",
    edges=[
        (START, prefilter, {"analyse": radar_agent, "skip": finish}),
        (radar_agent, validate, {"approve": approval, "added": finish, "skip": finish}),
        (approval, publish),
    ],
)
