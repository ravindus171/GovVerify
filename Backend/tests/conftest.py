"""Test defaults: no real Gemini calls from the reviewer or the radar unless a test asks."""

import pytest

from app.agents import workflow
from app.agents.reviewer import ReviewDecision
from app.api import reviewer_auth
from app.config import settings
from app.radar.store import RadarStore, reset_radar_store


@pytest.fixture(autouse=True)
def quiet_background_agents(request, monkeypatch):
    # The radar runs only in tests that switch it on, and never writes to runtime/.
    monkeypatch.setattr(settings, "radar_enabled", False)
    monkeypatch.setattr(settings, "radar_store_path", "")
    monkeypatch.setattr(settings, "radar_demo_store_path", "")
    monkeypatch.setattr(settings, "radar_demo_enabled", False)
    # Never contact live Firebase or authorize a configured local reviewer in tests.
    monkeypatch.setattr(settings, "firebase_project_id", "")
    monkeypatch.setattr(settings, "firebase_reviewer_uids", [])
    reset_radar_store(RadarStore(), RadarStore(demo=True))
    reviewer_auth._failures.reset()
    # The Evidence Reviewer would call Gemini when evidence is missing; tests that exercise the
    # real agent (test_workflow.py) or the loop (test_reviewer.py) opt out of this stand-in.
    if request.module.__name__.split(".")[-1] not in {"test_workflow", "test_reviewer"}:

        async def enough(*args, **kwargs):
            return ReviewDecision(enough=True, reason="Test: no extra checks.")

        monkeypatch.setattr(workflow, "review_evidence", enough)
    yield
    reset_radar_store(RadarStore(), RadarStore(demo=True))
