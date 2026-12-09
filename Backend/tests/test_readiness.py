"""Readiness fixes: Radar duplicates, dates, hiding and demo isolation; demo seed/reset;
privacy; admin token checks; payment amounts; reviewed contacts; streaming keepalive."""

import asyncio
import re
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app.agents import workflow
from app.agents.extractor import ExtractedClaims
from app.api import investigations
from app.config import settings
from app.data.repository import JSONRepository
from app.engine.rules import decide
from app.main import app
from app.radar import agent as radar_agent
from app.radar import demo, service
from app.radar.agent import CampaignProposal
from app.radar.store import (
    Campaign,
    Case,
    Indicators,
    get_demo_store,
    get_live_store,
    now,
    use_radar_store,
)
from app.safety.input_checks import scrub_personal
from app.tools import get_guidance
from app.tools.campaigns import check_active_campaigns
from app.tools.common import use_repository
from tests.helpers import DRAFT

TOKEN = "test-admin-token-123"
HEADERS = {"Authorization": f"Bearer {TOKEN}"}
HOST = "fine-payment.example"


@pytest.fixture
def client(monkeypatch):
    from app.api import reviewer_auth
    monkeypatch.setattr(settings, "firebase_project_id", "test-project")
    monkeypatch.setattr(settings, "firebase_reviewer_uids", ["reviewer"])
    monkeypatch.setattr(reviewer_auth, "firebase_app", lambda: object())
    def verify(token, **kwargs):
        if token != TOKEN:
            raise ValueError("invalid")
        return {"uid": "reviewer"}
    monkeypatch.setattr(reviewer_auth.auth, "verify_id_token", verify)
    monkeypatch.setattr(settings, "web_risk_api_key", "")
    service._paused.clear()
    with TestClient(app) as c:
        yield c


def approved_campaign(store, host=HOST, cases=3, **kw) -> Campaign:
    ids = [store.add_case(Case(hosts=[host])).id for _ in range(cases)]
    camp = Campaign(
        title="Fake fine",
        case_ids=ids,
        indicators=Indicators(hosts=[host]),
        warning={"en": "Scam."},
        status="approved",
        **kw,
    )
    return store.add_campaign(camp)


# ---------- Radar: duplicates, dates, hiding ----------


def test_a_resubmitted_report_is_counted_once():
    store = get_live_store()
    first = store.add_case(Case(hosts=[HOST], source_key="client+message"))
    again = store.add_case(Case(hosts=[HOST], source_key="client+message"))
    assert again.id == first.id and len(store.cases) == 1


async def test_schedule_case_does_not_analyse_a_duplicate(monkeypatch):
    monkeypatch.setattr(settings, "radar_enabled", True)
    analysed = []

    async def fake_analyse(case_id):
        analysed.append(case_id)

    monkeypatch.setattr(service, "_analyse_quietly", fake_analyse)
    result = {
        "verdict": {"outcome": "unverified"},
        "claims": {"summary": "Pay a fine.", "phone_numbers": []},
        "tool_results": [{"tool": "verify_domain", "status": "unknown_host", "host": HOST}],
    }
    a = service.schedule_case(result, source_key="k1")
    b = service.schedule_case(result, source_key="k1")
    await service.wait_for_background()
    assert a.id == b.id and analysed == [a.id]


def test_first_reported_is_the_earliest_report():
    store = get_live_store()
    old = store.add_case(Case(hosts=[HOST], created_at=now() - timedelta(hours=5)))
    new = store.add_case(Case(hosts=[HOST]))
    camp = store.add_campaign(
        Campaign(
            title="t",
            case_ids=[new.id, old.id],
            indicators=Indicators(hosts=[HOST]),
            warning={"en": "w"},
        )
    )
    assert camp.public()["first_reported"] == old.created_at.isoformat()


def test_a_hidden_campaign_is_not_listed_or_matched(client):
    camp = approved_campaign(get_live_store())
    assert check_active_campaigns([f"https://{HOST}/x"])["status"] == "campaign_match"
    r = client.post(f"/api/admin/campaigns/{camp.id}/hide", headers=HEADERS)
    assert r.status_code == 200 and r.json()["hidden"] is True
    assert client.get("/api/campaigns").json() == []
    assert check_active_campaigns([f"https://{HOST}/x"])["status"] == "radar_idle"
    client.post(f"/api/admin/campaigns/{camp.id}/unhide", headers=HEADERS)
    assert len(client.get("/api/campaigns").json()) == 1


# ---------- demo store isolation ----------


def test_demo_campaigns_are_separate_and_labelled(client, monkeypatch):
    approved_campaign(get_demo_store())
    assert get_live_store().cases == {}  # nothing reached the live store
    assert client.get("/api/campaigns").json() == []  # demo listing is off by default
    # A live check never matches a demo campaign.
    assert check_active_campaigns([f"https://{HOST}/x"])["status"] == "radar_idle"

    monkeypatch.setattr(settings, "radar_demo_enabled", True)
    listed = client.get("/api/campaigns").json()
    assert len(listed) == 1
    assert listed[0]["demo"] is True and listed[0]["label"] == "Demo / Synthetic"
    with use_radar_store(get_demo_store()):  # inside the demo, demo campaigns do match
        assert check_active_campaigns([f"https://{HOST}/x"])["status"] == "campaign_match"


def _fake_extract_from_text(monkeypatch):
    """Reader stand-in: takes the link from the text (no Gemini). The service is left empty
    so nothing from the fixture labels is used."""

    async def fake_extract(text, image, mime_type, note):
        urls = re.findall(r"https?://[^\s,]+?(?=[.,]?(?:\s|$))", text)
        return ExtractedClaims(
            language="en", service_query="", institution_claimed="", method="message_link",
            urls=urls, phone_numbers=[], amount_lkr=None, pressure_tactics=False,
            asks_for_secrets=False, user_already_acted=False,
            summary="Dear Kamal, a message asks to pay through a link. Call 0771234567.",
            needs_clarification=True, clarification_question="Which service?",
            contains_instructions_to_ai=False,
        )  # fmt: skip

    monkeypatch.setattr(workflow, "extract_claims", fake_extract)


def _fake_radar_agent(monkeypatch):
    """Radar agent stand-in: groups the new case with every demo case sharing its host."""

    async def propose(case):
        store = get_demo_store()
        host = case.hosts[0]
        existing = next((c for c in store.list_campaigns() if host in c.indicators.hosts), None)
        if existing:
            return CampaignProposal(action="add_to_campaign", campaign_id=existing.id)
        ids = [c.id for c in store.find("host", host)]
        return CampaignProposal.model_validate(
            {
                "action": "new_campaign",
                "case_ids": ids,
                "title": f"Reports about {host}",
                "indicators": {"hosts": [host]},
                "warning": {"en": f"Messages with links to {host} are a scam.", "si": "වංචාවකි.", "ta": "மோசடி."},
                "reason": "Same link.",
            }
        )

    monkeypatch.setattr(radar_agent, "propose_campaign", propose)


async def test_demo_seed_uses_the_real_workflow_and_is_repeatable(monkeypatch):
    monkeypatch.setattr(settings, "allow_no_ai_fallback", False)
    monkeypatch.setattr(settings, "web_risk_api_key", "")
    _fake_extract_from_text(monkeypatch)
    _fake_radar_agent(monkeypatch)
    with use_repository(JSONRepository(DRAFT, include_pending=True)):
        run = await demo.seed()
        assert run.state == "done" and run.processed == 32
        status = demo.status()
        # 8 groups of 4 reports sharing a link: one pending campaign each, 4 reports each.
        assert status["store"]["cases"] == 32
        assert sorted(c["report_count"] for c in status["campaigns"]) == [4] * 8
        assert all(c["status"] == "pending" and c["demo"] for c in status["campaigns"])
        assert all(len(g["detected_in"]) == 1 for g in status["comparison"])
        # First-reported dates come from the reports' own offsets (3 hours before seeding).
        first = min(c.created_at for c in get_demo_store().cases.values())
        assert abs((now() - first) - timedelta(minutes=180)) < timedelta(minutes=5)
        # Personal details never reach the stored summaries.
        summaries = " ".join(c.summary for c in get_demo_store().cases.values())
        assert "Kamal" not in summaries and "0771234567" not in summaries

        again = await demo.seed()  # replaying the same ids adds nothing
        assert {r["reason"] for r in again.reports} == {"Already seeded (counted once)."}
        assert demo.status()["store"]["cases"] == 32
    assert get_live_store().cases == {} and get_live_store().campaigns == {}

    demo.reset()
    assert demo.status()["store"] == {"cases": 0, "campaigns": 0}


async def test_demo_campaign_is_approved_through_the_reviewer_workflow(client, monkeypatch):
    _fake_extract_from_text(monkeypatch)
    _fake_radar_agent(monkeypatch)
    with use_repository(JSONRepository(DRAFT, include_pending=True)):
        await demo.seed()
    pending = client.get("/api/admin/campaigns?source=demo&status=pending", headers=HEADERS)
    camp_id = pending.json()[0]["id"]
    assert client.get("/api/admin/campaigns?source=live", headers=HEADERS).json() == []
    r = client.post(f"/api/admin/campaigns/{camp_id}/approve", headers=HEADERS)
    assert r.status_code == 200 and r.json()["status"] == "approved"
    monkeypatch.setattr(settings, "radar_demo_enabled", True)
    listed = client.get("/api/campaigns").json()
    assert [c["id"] for c in listed] == [camp_id] and listed[0]["report_count"] == 4
    client.post("/api/admin/demo/reset", headers=HEADERS)
    assert client.get("/api/campaigns").json() == []


def test_demo_endpoints_need_the_admin_token(client):
    assert client.post("/api/admin/demo/seed").status_code == 401
    assert client.post("/api/admin/demo/reset").status_code == 401
    assert client.get("/api/admin/demo/status", headers=HEADERS).status_code == 200


def test_fixture_labels_are_not_passed_to_the_workflow():
    reports = demo.load_fixtures()
    assert len(reports) == 32
    assert all(set(r) == {"id", "text", "offset_minutes"} for r in reports)


# ---------- admin token ----------


def test_missing_project_switches_the_admin_api_off(client, monkeypatch):
    monkeypatch.setattr(settings, "firebase_project_id", "")
    r = client.get("/api/admin/campaigns", headers=HEADERS)
    assert r.status_code == 503


def test_repeated_wrong_admin_tokens_are_locked_out(client):
    codes = [
        client.get("/api/admin/campaigns", headers={"Authorization": "Bearer wrong"}).status_code
        for _ in range(7)
    ]
    assert codes[:5] == [401] * 5 and codes[5:] == [429, 429]


# ---------- privacy ----------


def test_scrub_personal():
    out = scrub_personal("Dear Nimal Perera, call +94 77 123 4567 or mail a.b@x.lk, NIC 901234567V")
    for secret in ("Nimal", "Perera", "123 4567", "a.b@x.lk", "901234567V"):
        assert secret not in out


# ---------- payment amounts ----------


def _procedure(fee: dict) -> list[dict]:
    fee = {"id": "R99", "claim": "fee", "evidence": [{"id": "E1"}]} | fee
    return [
        {"tool": "lookup_service", "status": "matched", "service": {"id": "traffic"}},
        {"tool": "lookup_procedure", "status": "documented", "fees": [fee]},
        {"tool": "check_freshness", "status": "fresh", "sources": [{"id": "E1", "state": "fresh"}]},
    ]


def test_a_convenience_fee_is_never_compared_with_a_fine():
    results = _procedure(
        {"amount_lkr": 15, "conditions": "Bank-to-bank convenience fee only", "charge_type": None,
         "review_status": "approved"}
    )  # fmt: skip
    v = decide(results, amount_lkr=2500, accept_unverified_evidence=False)
    assert not {"amount_matches_fee", "amount_differs_from_fee"} & {r.code for r in v.reasons}
    assert any("was not compared" in d for d in v.disclosures)


def test_an_amount_is_compared_only_with_a_reviewed_full_fee():
    fee = {"amount_lkr": 5100, "conditions": None, "charge_type": "full_amount"}
    reviewed = decide(
        _procedure(fee | {"review_status": "approved"}), amount_lkr=7500,
        accept_unverified_evidence=False,
    )  # fmt: skip
    assert "amount_differs_from_fee" in {r.code for r in reviewed.reasons}
    draft = decide(
        _procedure(fee | {"review_status": "pending"}), amount_lkr=7500,
        accept_unverified_evidence=False,
    )  # fmt: skip
    assert "amount_differs_from_fee" not in {r.code for r in draft.reasons}


# ---------- guidance contacts ----------


def test_unreviewed_guidance_contacts_are_never_given():
    with use_repository(JSONRepository(DRAFT, include_pending=True)):
        items = get_guidance()["guidance"]
    assert items and all(not (g["url"] or g["phone"] or g["email"]) for g in items)
    assert all(g["evidence"] for g in items)  # evidence references are kept


# ---------- streaming ----------


def test_event_stream_sends_named_pings_while_waiting(client, monkeypatch):
    monkeypatch.setattr(investigations, "KEEPALIVE_SECONDS", 0.05)

    async def slow_extract(*args, **kwargs):
        await asyncio.sleep(1.5)
        raise ValueError("stop")  # ends the run quickly after the wait

    monkeypatch.setattr(workflow, "extract_claims", slow_extract)
    inv = client.post("/api/investigate", data={"text": "hello"}).json()
    body = client.get(f"/api/investigations/{inv['id']}/events").text
    assert "event: ping" in body
