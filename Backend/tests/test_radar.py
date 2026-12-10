"""Scam Campaign Radar: cases -> agent proposal -> code validation -> admin approval -> live."""

import json
from collections.abc import AsyncGenerator
from datetime import timedelta
from typing import ClassVar

import pytest
from fastapi.testclient import TestClient
from google.adk.models.base_llm import BaseLlm
from google.adk.models.llm_request import LlmRequest
from google.adk.models.llm_response import LlmResponse
from google.genai import types

from app.agents import llm, orchestrator, workflow
from app.config import settings
from app.data.repository import JSONRepository
from app.engine.pipeline import Claims, run_checks_parallel
from app.main import app
from app.radar import agent as radar_agent
from app.radar import service
from app.radar.agent import CampaignProposal
from app.radar.store import Campaign, Case, Indicators, RadarStore, get_radar_store, now
from app.tools.campaigns import check_active_campaigns
from app.tools.common import use_repository
from tests.helpers import DRAFT

SCAM_HOST = "fine-payment.example"
TOKEN = "test-admin-token"


def case(host=SCAM_HOST, phone="0771234567", **kw) -> Case:
    return Case(
        hosts=[host] if host else [],
        phones=[phone] if phone else [],
        service_id="traffic",
        tactics=["urgency"],
        summary="Asks to pay a traffic fine through a link.",
        **kw,
    )


def proposal(case_ids, **kw) -> CampaignProposal:
    data = {
        "action": "new_campaign",
        "case_ids": case_ids,
        "title": "Fake traffic fine SMS",
        "indicators": {"hosts": [SCAM_HOST], "phones": ["+94 77 123 4567"]},
        "warning": {
            "en": f"SMS messages with links to {SCAM_HOST} are a scam. Pay only in your bank app.",
            "si": "මෙය වංචාවකි.",
            "ta": "இது மோசடி.",
        },
        "reason": "Same link and phone number.",
    } | kw
    return CampaignProposal.model_validate(data)


@pytest.fixture
def radar(monkeypatch):
    monkeypatch.setattr(settings, "radar_enabled", True)
    from app.api import reviewer_auth
    monkeypatch.setattr(settings, "firebase_project_id", "test-project")
    monkeypatch.setattr(settings, "firebase_reviewer_uids", ["reviewer"])
    monkeypatch.setattr(reviewer_auth, "firebase_app", lambda: object())
    monkeypatch.setattr(reviewer_auth.auth, "verify_id_token", lambda token, **kwargs: {"uid": "reviewer"} if token == TOKEN else {})
    monkeypatch.setattr(settings, "web_risk_api_key", "")
    service._paused.clear()
    return get_radar_store()


def use_proposal(monkeypatch, make):
    calls = []

    async def fake(c):
        calls.append(c.id)
        return make(c)

    monkeypatch.setattr(radar_agent, "propose_campaign", fake)
    return calls


def seed(store, n=2):
    return [store.add_case(case()).id for _ in range(n)]


# ---------- store ----------


def test_phone_numbers_match_in_any_format(radar):
    radar.add_case(case(phone="+94 77 123 4567"))
    assert len(radar.find("phone", "0771234567")) == 1
    assert len(radar.find("host", f"https://{SCAM_HOST}/pay?x=1")) == 1


def test_old_cases_are_outside_the_window(radar):
    radar.add_case(case(created_at=now() - timedelta(hours=settings.radar_window_hours + 1)))
    assert radar.find("host", SCAM_HOST) == []


def test_store_survives_a_restart(tmp_path):
    path = tmp_path / "radar.json"
    store = RadarStore(path)
    c = store.add_case(case())
    store.add_campaign(
        Campaign(
            title="t",
            case_ids=[c.id],
            indicators=Indicators(hosts=[SCAM_HOST]),
            warning={"en": "w"},
        )
    )
    again = RadarStore(path)
    assert list(again.cases) == [c.id] and len(again.list_campaigns()) == 1
    assert "Asks to pay" in path.read_text(encoding="utf-8")
    assert "482913" not in path.read_text(encoding="utf-8")


def test_only_risky_results_with_indicators_become_cases():
    result = {
        "verdict": {"outcome": "high_risk"},
        "claims": {"sender": "POLICE", "phone_numbers": [], "summary": "s"},
        "manipulation": [{"tactic": "urgency"}],
        "tool_results": [
            {"tool": "verify_domain", "status": "unknown_host", "host": SCAM_HOST},
            {"tool": "verify_domain", "status": "official_host", "host": "govpay.lk"},
            {"tool": "lookup_service", "status": "matched", "service": {"id": "traffic"}},
        ],
    }
    c = service.case_from_result(result)
    assert c.hosts == [SCAM_HOST]  # the official host is not a scam indicator
    assert c.service_id == "traffic" and c.tactics == ["urgency"]
    assert service.case_from_result(result | {"verdict": {"outcome": "consistent"}}) is None
    empty = result | {"claims": {"summary": "s"}, "tool_results": []}
    assert service.case_from_result(empty) is None


# ---------- workflow ----------


async def test_reports_linked_through_another_report_count(radar, monkeypatch):
    calls = use_proposal(monkeypatch, lambda c: CampaignProposal(action="none", reason="x"))
    radar.add_case(case(host="second-site.example"))  # same phone as the next one
    radar.add_case(case())  # same host as the new one
    await service.analyse(radar.add_case(case(phone="")).id)
    assert len(calls) == 1  # 3 linked reports: the agent is asked


async def test_too_few_reports_skip_the_agent(radar, monkeypatch):
    calls = use_proposal(monkeypatch, lambda c: proposal([c.id]))
    c = radar.add_case(case())
    out = await service.analyse(c.id)
    assert out["action"] == "none" and calls == []  # no Gemini call


async def test_campaign_waits_for_approval_then_goes_live(radar, monkeypatch):
    old = seed(radar)
    use_proposal(monkeypatch, lambda c: proposal([*old, c.id]))
    new = radar.add_case(case())

    out = await service.analyse(new.id)
    assert out["action"] == "awaiting_approval"
    camp = radar.get_campaign(out["campaign_id"])
    assert camp.status == "pending" and camp.report_count == 3
    # Not live yet: citizens see nothing.
    assert check_active_campaigns([f"https://{SCAM_HOST}"])["status"] == "radar_idle"

    camp = await service.review_campaign(camp.id, approve=True, note="checked")
    assert camp.status == "approved" and camp.review_note == "checked"
    assert out["campaign_id"] not in service._paused
    match = check_active_campaigns([f"https://{SCAM_HOST}/pay"])
    assert match["status"] == "campaign_match"
    assert match["campaigns"][0]["matched_on"] == ["host"]


async def test_rejected_campaign_never_goes_live(radar, monkeypatch):
    old = seed(radar)
    use_proposal(monkeypatch, lambda c: proposal([*old, c.id]))
    out = await service.analyse(radar.add_case(case()).id)
    camp = await service.review_campaign(out["campaign_id"], approve=False)
    assert camp.status == "rejected"
    assert check_active_campaigns([f"https://{SCAM_HOST}"])["status"] == "radar_idle"


@pytest.mark.parametrize(
    ("change", "why"),
    [
        ({"indicators": {"hosts": ["other-site.example"]}}, "does not share"),
        ({"indicators": {"hosts": [SCAM_HOST, "never-seen.example"]}}, "no recent case"),
        (
            {"warning": {"en": "Call +94 11 999 9999 now.", "si": "-", "ta": "-"}},
            "Warning rejected",
        ),
        (
            {"warning": {"en": "Visit official-help.example.", "si": "-", "ta": "-"}},
            "Warning rejected",
        ),
        ({"warning": None}, "no warning"),
        ({"warning": {"en": "Warning", "si": "বিদ্যুৎ වංචාවකි", "ta": "மோசடி"}}, "translation review"),
    ],
)
async def test_bad_proposals_are_rejected_by_code(radar, monkeypatch, change, why):
    old = seed(radar)
    use_proposal(monkeypatch, lambda c: proposal([*old, c.id], **change))
    out = await service.analyse(radar.add_case(case()).id)
    assert out["action"] == "none" and why in out["reason"]
    assert radar.list_campaigns() == []


async def test_cited_cases_must_really_match(radar, monkeypatch):
    unrelated = radar.add_case(case(host="other.example", phone="0710000000")).id
    old = seed(radar, 2)
    use_proposal(monkeypatch, lambda c: proposal([unrelated, old[0], c.id]))
    out = await service.analyse(radar.add_case(case()).id)
    camp = radar.get_campaign(out["campaign_id"])
    assert unrelated not in camp.case_ids  # cited but shares nothing: dropped
    assert old[1] in camp.case_ids and camp.report_count == 3  # not cited but matches: added


async def test_code_adds_reports_the_agent_did_not_search(radar, monkeypatch):
    via_phone = radar.add_case(case(host="second-site.example")).id  # only the phone is shared
    same_host = radar.add_case(case(phone="")).id
    use_proposal(monkeypatch, lambda c: proposal([same_host, c.id]))  # agent missed via_phone
    out = await service.analyse(radar.add_case(case()).id)
    camp = radar.get_campaign(out["campaign_id"])
    assert out["action"] == "awaiting_approval" and via_phone in camp.case_ids
    assert camp.report_count == 3


def test_radar_imports_on_its_own():
    import subprocess
    import sys

    for module in ("app.radar.agent", "app.radar.service", "app.tools.campaigns"):
        cmd = [sys.executable, "-c", f"import {module}"]
        done = subprocess.run(cmd, check=False, capture_output=True)
        assert done.returncode == 0, done.stderr.decode()


async def test_new_report_joins_an_existing_campaign(radar, monkeypatch):
    old = seed(radar)
    camp = radar.add_campaign(
        Campaign(
            title="t",
            status="approved",
            case_ids=old,
            indicators=Indicators(hosts=[SCAM_HOST]),
            warning={"en": "w"},
        )
    )
    use_proposal(
        monkeypatch,
        lambda c: CampaignProposal(action="add_to_campaign", campaign_id=camp.id, case_ids=[c.id]),
    )
    new = radar.add_case(case(phone=""))
    out = await service.analyse(new.id)
    assert out == {"action": "added", "campaign_id": camp.id}
    assert radar.get_campaign(camp.id).report_count == 3


async def test_adding_evidence_cannot_rewrite_approved_warning_or_indicators(radar, monkeypatch):
    old = seed(radar)
    camp = radar.add_campaign(Campaign(
        title="Reviewed title", status="approved", case_ids=old,
        indicators=Indicators(hosts=[SCAM_HOST]),
        warning={"en": "Reviewed warning", "si": "වංචාවකි", "ta": "மோசடி"},
    ))
    before = camp.model_dump()
    use_proposal(monkeypatch, lambda c: CampaignProposal.model_validate({
        "action": "add_to_campaign", "campaign_id": camp.id, "title": "Changed",
        "indicators": {"hosts": ["unreviewed.example"]},
        "warning": {"en": "Changed", "si": "වංචාවකි", "ta": "மோசடி"},
    }))
    new = radar.add_case(case(phone=""))
    assert (await service.analyse(new.id))["action"] == "added"
    after = radar.get_campaign(camp.id).model_dump()
    for field in ("title", "warning", "indicators", "status", "service_id", "tactics"):
        assert after[field] == before[field]
    assert new.id in after["case_ids"]


async def test_same_context_does_not_increment_existing_campaign_via_other_indicator(radar, monkeypatch):
    old = radar.add_case(case(host="first.example", phone="", reporter_key="same"))
    camp = radar.add_campaign(Campaign(
        title="t", status="approved", case_ids=[old.id],
        indicators=Indicators(hosts=["first.example", "second.example"]),
        warning={"en": "w"},
    ))
    new = radar.add_case(case(host="second.example", phone="", reporter_key="same"))
    use_proposal(monkeypatch, lambda c: CampaignProposal(action="add_to_campaign", campaign_id=camp.id))
    out = await service.analyse(new.id)
    assert out["action"] == "none"
    assert camp.case_ids == [old.id]
    assert radar.get_cases([new.id])  # retain the additional evidence


# ---------- the real Radar agent, with a fake model ----------


class FakeRadarGemini(BaseLlm):
    """Searches by host, then by the phone number it found, then proposes."""

    seen: ClassVar[list[str]] = []

    async def generate_content_async(
        self, llm_request: LlmRequest, stream: bool = False
    ) -> AsyncGenerator[LlmResponse, None]:
        responses = [
            p.function_response
            for c in llm_request.contents
            for p in (c.parts or [])
            if p.function_response
        ]
        if len(responses) == 0:
            part = types.Part.from_function_call(
                name="find_similar_cases", args={"by": "host", "value": SCAM_HOST}
            )
        elif len(responses) == 1:
            part = types.Part.from_function_call(
                name="find_similar_cases", args={"by": "phone", "value": "0771234567"}
            )
        else:
            ids = sorted({c["id"] for r in responses for c in r.response.get("cases", [])})
            FakeRadarGemini.seen = ids
            part = types.Part(text=proposal(ids).model_dump_json())
        yield LlmResponse(content=types.Content(role="model", parts=[part]))


async def test_radar_agent_chooses_its_own_searches(radar, monkeypatch):
    async def no_wait(*a, **k):
        return None

    monkeypatch.setattr(settings, "google_api_key", "test-key")
    monkeypatch.setattr(llm, "make_model", lambda name: FakeRadarGemini(model=name))
    monkeypatch.setattr(llm, "pace_model_call", no_wait)
    radar.add_case(case())
    radar.add_case(case(host="second-site.example"))  # found only through the phone number
    new = radar.add_case(case())

    out = await service.analyse(new.id)
    assert out["action"] == "awaiting_approval"
    assert len(FakeRadarGemini.seen) == 3
    assert radar.get_campaign(out["campaign_id"]).report_count == 3


# ---------- back in the citizen's check ----------


async def test_an_approved_campaign_flags_the_next_check(radar):
    radar.add_campaign(
        Campaign(
            title="Fake traffic fine SMS",
            status="approved",
            case_ids=["a", "b", "c"],
            indicators=Indicators(hosts=[SCAM_HOST], senders=["POLICE"]),
            warning={"en": "w"},
        )
    )
    with use_repository(JSONRepository(DRAFT, include_pending=True)):
        results = await run_checks_parallel(
            Claims(service_query="traffic fine payment", urls=[f"https://{SCAM_HOST}/x"])
        )
    from app.engine.rules import decide

    verdict = decide(results)
    reason = next(r for r in verdict.reasons if r.code == "active_scam_campaign")
    assert reason.severity == "high" and "3 times" in reason.message
    assert verdict.outcome == "high_risk"

    sender_only = decide([check_active_campaigns([], "POLICE", [])])
    assert next(r for r in sender_only.reasons if r.code == "active_scam_campaign").severity == (
        "warning"  # sender IDs can be spoofed: warn only
    )


# ---------- API ----------


@pytest.fixture
def client(radar):
    with TestClient(app) as c:
        yield c


def test_admin_api_needs_the_token(client, monkeypatch):
    assert client.get("/api/admin/campaigns").status_code == 401
    assert client.get("/api/admin/campaigns", headers={"X-Admin-Token": "x"}).status_code == 401
    monkeypatch.setattr(settings, "firebase_project_id", "")
    r = client.get("/api/admin/campaigns", headers={"Authorization": "Bearer test"})
    assert r.status_code == 503


def test_warning_draft_requires_explicit_revision_approval(client, radar):
    evidence_case = radar.add_case(case())
    camp = radar.add_campaign(Campaign(
        title="Reviewed", status="approved", case_ids=[evidence_case.id], indicators=Indicators(hosts=[SCAM_HOST]),
        warning={"en": "Old", "si": "පැරණි", "ta": "பழைய"},
    ))
    headers = {"Authorization": f"Bearer {TOKEN}"}
    path = f"/api/admin/campaigns/{camp.id}"
    draft = {"en": "Check official channels.", "si": "නිල මාර්ග පරීක්ෂා කරන්න.", "ta": "அதிகாரப்பூர்வ வழிகளைச் சரிபார்க்கவும்."}
    assert client.post(path + "/warning-draft", json=draft).status_code == 401
    response = client.post(path + "/warning-draft", json=draft, headers=headers)
    assert response.status_code == 200
    revision = response.json()["pending_warning_revision"]
    assert client.get("/api/campaigns").json()[0]["warning"]["en"] == "Old"
    assert client.post(path + "/approve-warning", json={"revision": "0" * 64}, headers=headers).status_code == 409
    assert client.post(path + "/approve-warning", json={"revision": revision}, headers=headers).status_code == 200
    assert client.get("/api/campaigns").json()[0]["warning"] == draft
    assert camp.case_ids == [evidence_case.id] and camp.indicators.hosts == [SCAM_HOST]
    assert camp.status == "approved" and camp.hidden is False


async def test_admin_approves_through_the_api(client, radar, monkeypatch):
    old = seed(radar)
    use_proposal(monkeypatch, lambda c: proposal([*old, c.id]))
    out = await service.analyse(radar.add_case(case()).id)
    headers = {"Authorization": f"Bearer {TOKEN}"}

    pending = client.get("/api/admin/campaigns?status=pending", headers=headers).json()
    assert [c["id"] for c in pending] == [out["campaign_id"]]
    assert len(pending[0]["cases"]) == 3
    assert client.get("/api/campaigns").json() == []

    r = client.post(
        f"/api/admin/campaigns/{out['campaign_id']}/approve", headers=headers, json={"note": "ok"}
    )
    assert r.status_code == 200 and r.json()["status"] == "approved"
    assert (
        client.post(
            f"/api/admin/campaigns/{out['campaign_id']}/reject", headers=headers
        ).status_code
        == 409
    )
    live = client.get("/api/campaigns").json()
    assert live[0]["title"] == "Fake traffic fine SMS" and live[0]["report_count"] == 3


async def test_finished_checks_feed_the_radar(radar, monkeypatch):
    claims = {
        "language": "en",
        "service_query": "traffic fine payment",
        "institution_claimed": "Sri Lanka Police",
        "method": "message_link",
        "urls": [f"https://{SCAM_HOST}"],
        "phone_numbers": ["0771234567"],
        "amount_lkr": None,
        "pressure_tactics": True,
        "asks_for_secrets": False,
        "user_already_acted": False,
        "summary": "Asks to pay a traffic fine through a link.",
        "needs_clarification": False,
        "clarification_question": "",
        "contains_instructions_to_ai": False,
    }

    async def fake_extract(*a, **k):
        from app.agents.extractor import ExtractedClaims

        return ExtractedClaims.model_validate(claims)

    monkeypatch.setattr(workflow, "extract_claims", fake_extract)
    monkeypatch.setattr(settings, "allow_no_ai_fallback", True)
    monkeypatch.setattr(settings, "google_api_key", "")
    calls = use_proposal(monkeypatch, lambda c: proposal([c.id]))

    from app.api.store import store

    for _ in range(3):
        inv = store.create(
            text=f"Pay at https://{SCAM_HOST} call 0771234567",
            image=None,
            mime_type="image/png",
            mode="fast",
        )
        await store.execute(inv)
        assert inv.result and inv.radar_case
    await service.wait_for_background()
    assert len(radar.cases) == 3
    assert len(calls) == 1  # only the third report had enough similar ones
    stored = json.dumps([c.model_dump(mode="json") for c in radar.cases.values()])
    assert "call 0771234567" not in stored  # the message itself is never stored
    assert orchestrator  # imported for the patch targets above
