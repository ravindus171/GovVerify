"""API tests. Gemini is mocked (no quota used)."""

import json
import time
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.agents import helper, workflow
from app.agents.extractor import ExtractedClaims
from app.agents.llm import AIUnavailableError
from app.api import investigations
from app.config import settings
from app.data.repository import JSONRepository
from app.main import app
from app.safety import rate_limit
from app.tools.common import use_repository
from tests.helpers import DRAFT, make_approved_dataset

FIXTURES = Path(__file__).resolve().parent.parent / "fixtures"


def claims(**overrides) -> ExtractedClaims:
    base = {
        "language": "en",
        "service_query": "traffic fine payment",
        "institution_claimed": "Sri Lanka Police",
        "method": "message_link",
        "urls": ["https://fine-payment.example"],
        "phone_numbers": ["0771234567"],
        "amount_lkr": 2500,
        "pressure_tactics": True,
        "asks_for_secrets": False,
        "user_already_acted": False,
        "summary": "Asks to pay a traffic fine through a link.",
        "needs_clarification": False,
        "clarification_question": "",
        "contains_instructions_to_ai": False,
    }
    return ExtractedClaims(**{**base, **overrides})


@pytest.fixture(autouse=True)
def setup(monkeypatch, tmp_path):
    """The traffic records a reviewer would approve, verified today."""
    monkeypatch.setattr(settings, "dev_use_pending_records", False)
    monkeypatch.setattr(settings, "web_risk_api_key", "")
    monkeypatch.setattr(settings, "allow_no_ai_fallback", False)
    rate_limit.per_minute.reset()
    rate_limit.per_hour.reset()
    data = make_approved_dataset(tmp_path, datetime.now(UTC).date().isoformat())
    with use_repository(JSONRepository(data, include_pending=False)):
        yield


@pytest.fixture
def client():
    # One event loop for the whole test, like the real server, so background checks keep running.
    with TestClient(app) as c:
        yield c


def mock_gemini(monkeypatch, extracted=None, extract_error=None):
    seen = {}

    async def fake_extract(text, image, mime_type, citizen_note):
        seen.update(text=text, image=image, mime=mime_type, note=citizen_note)
        if extract_error:
            raise extract_error
        return extracted or claims()

    async def fake_explain(verdict, guidance, language="en"):
        return f"Explained: {verdict.label}"

    monkeypatch.setattr(workflow, "extract_claims", fake_extract)
    monkeypatch.setattr(workflow, "explain", fake_explain)
    return seen


def investigate(client, wait=True, **form):
    data = {"text": "Pay your fine at https://fine-payment.example", **form}
    return client.post(f"/api/investigate?wait={str(wait).lower()}", data=data)


# ---------- investigate ----------


def test_investigate_wait_returns_result(client, monkeypatch):
    mock_gemini(monkeypatch)
    res = investigate(client)
    assert res.status_code == 202
    body = res.json()
    assert body["status"] == "completed"
    assert body["result"]["verdict"]["outcome"] == "high_risk"
    assert body["result"]["explanation"] == "Explained: High risk"
    assert body["events_url"] == f"/api/investigations/{body['id']}/events"


def test_investigate_in_background_then_poll(client, monkeypatch):
    mock_gemini(monkeypatch)
    body = investigate(client, wait=False).json()
    for _ in range(50):
        state = client.get(body["result_url"]).json()
        if state["status"] != "running":
            break
        time.sleep(0.05)
    assert state["status"] == "completed"
    assert state["result"]["verdict"]["label"] == "High risk"


def test_screenshot_upload(client, monkeypatch):
    seen = mock_gemini(monkeypatch)
    png = (FIXTURES / "synthetic_message.png").read_bytes()
    res = client.post(
        "/api/investigate?wait=true",
        data={"citizen_note": "I already paid"},
        files={"image": ("msg.png", png, "image/png")},
    )
    assert res.status_code == 202
    assert seen["image"] == png and seen["mime"] == "image/png"
    assert seen["note"] == "I already paid"


def test_truncated_image_is_rejected_before_investigation(client):
    response = client.post(
        "/api/investigate", files={"image": ("x.png", b"\x89PNG\r\n\x1a\ninvalid", "image/png")}
    )
    assert response.status_code == 415


@pytest.mark.parametrize(
    ("kwargs", "code"),
    [
        ({"data": {"text": ""}}, 422),
        ({"data": {"text": "x" * 5001}}, 413),
        ({"data": {}, "files": {"image": ("a.gif", b"GIF89a", "image/gif")}}, 415),
        ({"data": {"text": "hi", "mode": "turbo"}}, 422),
    ],
)
def test_investigate_validation(client, kwargs, code):
    assert client.post("/api/investigate", **kwargs).status_code == code


def test_gemini_failure_is_reported(client, monkeypatch):
    mock_gemini(monkeypatch, extract_error=AIUnavailableError("429 quota"))
    body = investigate(client).json()
    state = client.get(body["result_url"]).json()
    assert state["status"] == "failed"
    assert "429 quota" in state["error"]


def test_unknown_investigation_is_404(client):
    assert client.get("/api/investigations/nope/result").status_code == 404


# ---------- live events (SSE) ----------


def parse_sse(text: str) -> list[dict]:
    events = []
    for block in text.strip().split("\n\n"):
        data = [line[6:] for line in block.splitlines() if line.startswith("data: ")]
        if data:
            events.append(json.loads(data[0]))
    return events


def test_events_stream_replays_timeline(client, monkeypatch):
    mock_gemini(monkeypatch)
    body = investigate(client).json()
    res = client.get(body["events_url"])
    assert res.headers["content-type"].startswith("text/event-stream")
    events = parse_sse(res.text)
    types = [e["type"] for e in events]
    assert types[0] == "step" and types[-1] == "status"
    assert {"claims", "tool", "verdict", "explanation", "done"} <= set(types)
    assert [e["seq"] for e in events] == list(range(len(events)))


def test_events_resume_after_seq(client, monkeypatch):
    mock_gemini(monkeypatch)
    body = investigate(client).json()
    all_events = parse_sse(client.get(body["events_url"]).text)
    later = parse_sse(client.get(body["events_url"] + "?after=3").text)
    assert later == all_events[4:]


def test_events_stream_live_run(client, monkeypatch):
    mock_gemini(monkeypatch)
    body = investigate(client, wait=False).json()
    with client.stream("GET", body["events_url"]) as res:
        text = "".join(res.iter_text())
    assert parse_sse(text)[-1] == {
        "type": "status",
        "status": "completed",
        "seq": len(parse_sse(text)) - 1,
        "run": 1,
    }


# ---------- clarify ----------


def test_clarify_reruns_with_service_hint(client, monkeypatch):
    mock_gemini(
        monkeypatch,
        extracted=claims(
            service_query="", institution_claimed="", summary="zzz", urls=[],
            method="bank_or_fintech_app", clarification_question="Which service?",
        ),
    )  # fmt: skip
    body = investigate(client, text="Please pay using your bank app").json()
    state = client.get(body["result_url"]).json()
    assert state["status"] == "needs_clarification"
    assert state["clarification"]["question"] == "Which service?"

    res = client.post(
        f"/api/investigations/{body['id']}/clarify?wait=true", json={"answer": "traffic fine"}
    )
    assert res.status_code == 202
    state = client.get(body["result_url"]).json()
    assert state["status"] == "completed"
    assert state["run"] == 2
    assert state["clarification"] is None
    assert state["result"]["verdict"]["outcome"] == "consistent"


# ---------- follow-up and report ----------


def test_follow_up(client, monkeypatch):
    mock_gemini(monkeypatch)
    got = {}

    async def fake_follow_up(question, context):
        got.update(question=question, context=context)
        return "Do not open the link."

    monkeypatch.setattr(investigations, "follow_up", fake_follow_up)
    inv_id = investigate(client).json()["id"]
    res = client.post(
        f"/api/investigations/{inv_id}/follow-up", json={"question": "What should I do?"}
    )
    assert res.json() == {"answer": "Do not open the link."}
    assert got["context"]["verdict"] == "High risk"
    assert got["context"]["urls"] == ["https://fine-payment.example"]


def test_follow_up_ai_down_is_503(client, monkeypatch):
    mock_gemini(monkeypatch)

    async def broken(question, context):
        raise AIUnavailableError("down")

    monkeypatch.setattr(investigations, "follow_up", broken)
    inv_id = investigate(client).json()["id"]
    res = client.post(f"/api/investigations/{inv_id}/follow-up", json={"question": "hi"})
    assert res.status_code == 503


def test_report_draft(client, monkeypatch):
    mock_gemini(monkeypatch)
    inv_id = investigate(client).json()["id"]
    draft = client.post("/api/report-draft", json={"investigation_id": inv_id}).json()
    contacts = {r["contact"] for r in draft["recipients"]}
    assert contacts == {"info@govpay.lk"}  # reviewed only; CERT's record (G01) is still pending
    assert "hxxps://fine-payment[.]example" in draft["body"]  # link made unclickable
    assert "https://fine-payment.example" not in draft["body"]
    assert "0771234567" in draft["body"]
    assert "High risk" in draft["body"]
    assert "does not send" in draft["note"]
    # No screenshot was submitted, so the draft must not claim one is attached.
    assert "attached a screenshot" not in draft["body"]


def test_report_draft_mentions_the_screenshot_only_when_sent(client, monkeypatch):
    mock_gemini(monkeypatch)
    png = (FIXTURES / "synthetic_message.png").read_bytes()
    res = client.post(
        "/api/investigate?wait=true",
        data={"text": "see screenshot"},
        files={"image": ("s.png", png, "image/png")},
    )
    draft = client.post("/api/report-draft", json={"investigation_id": res.json()["id"]}).json()
    assert "attached a screenshot" in draft["body"]


def test_report_draft_never_uses_unreviewed_contacts(client, monkeypatch):
    mock_gemini(monkeypatch)
    inv_id = investigate(client).json()["id"]
    with use_repository(JSONRepository(DRAFT, include_pending=True)):
        draft = client.post("/api/report-draft", json={"investigation_id": inv_id}).json()
    assert draft["recipients"] == []  # every contact in the dataset is still pending review
    assert "No reviewed reporting contact" in draft["note"]


def test_submission_is_stored_masked(client, monkeypatch):
    seen = mock_gemini(monkeypatch)
    res = investigate(client, text="Your OTP 482913. Pay at https://fine-payment.example")
    stored = investigations.store.get(res.json()["id"])
    assert "482913" not in stored.text and "482913" not in seen["text"]
    events = client.get(f"/api/investigations/{res.json()['id']}/events").text
    assert "Sensitive numbers were removed" in events  # the citizen is still told


def test_service_hint_and_note_receive_the_same_input_sanitisation(client, monkeypatch):
    mock_gemini(monkeypatch)
    response = client.post(
        "/api/investigate?wait=true",
        data={"text": "Please check this message", "service_hint": "OTP 482913",
              "citizen_note": "pay\u200bment"},
    )
    assert response.status_code == 202
    stored = investigations.store.get(response.json()["id"])
    assert "482913" not in stored.service_hint
    assert "otp" in stored.masked
    assert stored.citizen_note == "payment"
    assert stored.hidden_characters is True


def test_server_errors_are_not_leaked(client, monkeypatch):
    mock_gemini(monkeypatch)

    def broken(*args, **kwargs):
        raise RuntimeError("secret internal path C:/x")

    monkeypatch.setattr(workflow, "decide", broken)
    body = investigate(client).json()
    events = client.get(f"/api/investigations/{body['id']}/events").text
    assert "secret internal path" not in events
    assert "server error" in events


async def test_failed_investigation_does_not_log_capability_id(monkeypatch, caplog):
    from app.agents import orchestrator
    from app.api.store import InvestigationStore

    async def fail(*args, **kwargs):
        raise RuntimeError("simulated failure")
        yield  # make this an async generator like the workflow

    monkeypatch.setattr(orchestrator, "investigate_stream", fail)
    isolated = InvestigationStore()
    inv = isolated.create(text="test", image=None, mime_type="image/png", mode="fast")
    await isolated.execute(inv)
    assert inv.status == "failed"
    assert "investigation failed" in caplog.text
    assert inv.id not in caplog.text


# ---------- registry ----------


def test_services(client):
    services = client.get("/api/services").json()
    assert {s["id"] for s in services} == {"traffic", "govpay_general"}  # approved only
    traffic = client.get("/api/services/traffic").json()
    assert traffic["institution"]["name"] == "Sri Lanka Police"
    assert [r["id"] for r in traffic["procedure"]["contradictions"]] == ["R03"]
    assert traffic["channels"][0]["id"] == "C01"
    assert client.get("/api/services/nope").status_code == 404


def test_guidance(client):
    assert len(client.get("/api/guidance").json()["guidance"]) == 3  # approved only
    res = client.get("/api/guidance?scenario=already_paid").json()
    assert res["guidance"][0]["id"] == "G05"
    assert client.get("/api/guidance?scenario=bad").status_code == 400


def test_health(client):
    body = client.get("/api/health").json()
    assert body["status"] == "ok" and body["no_ai_fallback"] is False


def test_helper_module_is_wired():
    assert investigations.follow_up is helper.follow_up

@pytest.mark.parametrize('language,script', [('si', '\u0d85'), ('ta', '\u0ba8')])
def test_unsafe_follow_up_fallback_respects_requested_language(client, monkeypatch, language, script):
    mock_gemini(monkeypatch)

    async def unsafe(question, context):
        return 'Yes, you can pay there.'

    monkeypatch.setattr(investigations, 'follow_up', unsafe)
    inv_id = investigate(client).json()['id']
    response = client.post(f'/api/investigations/{inv_id}/follow-up', json={
        'question': 'What should I do?', 'language': language,
    })
    assert response.status_code == 200
    assert script in response.json()['answer']
    assert 'Yes, you can pay' not in response.json()['answer']
