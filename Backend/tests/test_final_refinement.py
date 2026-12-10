"""Regression tests for relevance, lifecycle and Radar isolation."""

import pytest

from app.api.store import InvestigationStore
from app.radar.agent import CampaignProposal
from app.radar.store import Case, RadarStore
from app.tools.lookup import lookup_service


@pytest.mark.parametrize("message", ["payment", "Hello, are we meeting tomorrow?", "government"])
def test_unrelated_text_does_not_select_a_service(message):
    assert lookup_service(message)["status"] != "matched"


def test_two_explicit_services_are_ambiguous():
    assert lookup_service("traffic fine and electricity bill")["status"] == "ambiguous"


def test_existing_service_is_still_found():
    assert lookup_service("Please pay your traffic fine")["service"]["id"] == "traffic"


def test_duplicate_key_is_atomic_and_independent_sources_remain_distinct():
    from concurrent.futures import ThreadPoolExecutor

    store = RadarStore()
    with ThreadPoolExecutor(max_workers=8) as pool:
        cases = list(pool.map(lambda _: store.add_case(Case(source_key="same")), range(20)))
    assert len({case.id for case in cases}) == 1
    assert store.add_case(Case(source_key="another")).id != cases[0].id


def test_missing_translation_does_not_prevent_existing_campaign_association():
    proposal = CampaignProposal.model_validate({
        "action": "add_to_campaign", "campaign_id": "camp_1", "warning": {"en": "Warning"}
    })
    assert proposal.campaign_id == "camp_1"


def test_malformed_web_risk_response_is_unavailable(monkeypatch):
    from app.config import settings
    from app.tools import web_risk

    class Response:
        def raise_for_status(self):
            pass

        def json(self):
            return []

    monkeypatch.setattr(settings, "web_risk_api_key", "test")
    monkeypatch.setattr(web_risk.httpx, "get", lambda *args, **kwargs: Response())
    assert web_risk.check_web_risk("https://example.com")["status"] == "unavailable"


@pytest.mark.asyncio
async def test_radar_failure_cannot_block_terminal_event(monkeypatch):
    from app.api import store as module

    async def stream(*args, **kwargs):
        yield {"type": "done", "result": {"verdict": {"outcome": "unverified"}}}

    def fail(*args, **kwargs):
        raise OSError("disk unavailable")

    monkeypatch.setattr(module.orchestrator, "investigate_stream", stream)
    monkeypatch.setattr(module.radar, "schedule_case", fail)
    store = InvestigationStore()
    inv = store.create(text="test", image=None, mime_type="image/png", mode="fast")
    await store.execute(inv)
    assert inv.status == "completed"
    assert inv.events[-1]["type"] == "status"
    assert inv.result is not None
