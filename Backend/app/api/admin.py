"""Campaign Radar endpoints: admins approve, reject or hide proposed campaigns; citizens see
approved warnings. Admins also seed and reset the separate demo Radar.

Every admin endpoint requires a verified Firebase ID token and an allowlisted reviewer UID.
"""

import asyncio
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.api.reviewer_auth import require_admin
from app.config import settings
from app.radar import demo, service
from app.radar.store import Campaign, get_demo_store, get_live_store, store_of
from app.radar.workflow import _warning_problems, translation_problems

router = APIRouter(prefix="/api", tags=["campaigns"])
_seed_task: asyncio.Task | None = None


class ReviewRequest(BaseModel):
    note: str = Field("", max_length=300, description="Optional reviewer note.")


class WarningDraft(BaseModel):
    en: str = Field(min_length=1, max_length=600)
    si: str = Field(min_length=1, max_length=600)
    ta: str = Field(min_length=1, max_length=600)


class WarningApproval(BaseModel):
    revision: str = Field(min_length=64, max_length=64)


def _admin_view(c: Campaign) -> dict:
    store = get_demo_store() if c.demo else get_live_store()
    return c.public() | {
        "status": c.status,
        "hidden": c.hidden,
        "reason": c.reason,
        "review_note": c.review_note,
        "translation_review_flags": translation_problems(c.warning),
        "pending_warning": c.pending_warning,
        "pending_warning_revision": service.warning_revision(c.pending_warning) if c.pending_warning else None,
        "cases": [
            {
                "id": x.id,
                "reported": x.created_at.isoformat(timespec="minutes"),
                "outcome": x.outcome,
                "summary": x.summary,
            }
            for x in store.get_cases(c.case_ids)
        ],
    }


@router.get("/campaigns")
def active_campaigns() -> list[dict]:
    """Admin-approved scam campaign warnings (public). Demo campaigns are included only while
    RADAR_DEMO_ENABLED=true, with "demo": true and "label": "Demo / Synthetic"."""
    out = [c.public() for c in get_live_store().list_campaigns("approved", include_hidden=False)]
    if settings.radar_demo_enabled:
        demo_store = get_demo_store()
        out += [c.public() for c in demo_store.list_campaigns("approved", include_hidden=False)]
    return out


@router.get("/admin/campaigns", dependencies=[Depends(require_admin)])
def list_campaigns(
    status: Literal["pending", "approved", "rejected"] | None = None,
    source: Literal["all", "live", "demo"] = "all",
) -> list[dict]:
    """Campaigns proposed by the Radar agent, with the anonymised cases behind them."""
    stores = {"live": [get_live_store()], "demo": [get_demo_store()]}.get(
        source, [get_live_store(), get_demo_store()]
    )
    return [_admin_view(c) for s in stores for c in s.list_campaigns(status)]


async def _review(campaign_id: str, approve: bool, note: str) -> dict:
    store = store_of(campaign_id)
    camp = store.get_campaign(campaign_id) if store else None
    if camp is None:
        raise HTTPException(404, "Campaign not found.")
    if camp.status != "pending":
        raise HTTPException(409, f"Campaign is already {camp.status}.")
    camp = await service.review_campaign(campaign_id, approve, note)
    if camp is None:
        raise HTTPException(409, "Campaign is no longer awaiting review.")
    return _admin_view(camp)


@router.post("/admin/campaigns/{campaign_id}/approve", dependencies=[Depends(require_admin)])
async def approve_campaign(campaign_id: str, body: ReviewRequest | None = None) -> dict:
    """Publish the campaign warning. Matching messages are then flagged for citizens."""
    return await _review(campaign_id, True, (body or ReviewRequest()).note)


@router.post("/admin/campaigns/{campaign_id}/reject", dependencies=[Depends(require_admin)])
async def reject_campaign(campaign_id: str, body: ReviewRequest | None = None) -> dict:
    """Reject the proposal. Nothing is shown to citizens."""
    return await _review(campaign_id, False, (body or ReviewRequest()).note)


@router.post("/admin/campaigns/{campaign_id}/warning-draft", dependencies=[Depends(require_admin)])
async def draft_warning(campaign_id: str, body: WarningDraft) -> dict:
    store = store_of(campaign_id)
    camp = store.get_campaign(campaign_id) if store else None
    if camp is None:
        raise HTTPException(404, "Campaign not found.")
    warning = {k: v.strip() for k, v in body.model_dump().items()}
    problems = translation_problems(warning) + _warning_problems(warning, camp.indicators.normalised())
    if not all(warning.values()) or problems:
        raise HTTPException(422, "Warning must have valid translations and only supported indicators.")
    updated = await service.edit_warning(campaign_id, warning)
    if updated is None:
        raise HTTPException(409, "Only approved campaigns can have warning drafts.")
    return _admin_view(updated)


@router.post("/admin/campaigns/{campaign_id}/approve-warning", dependencies=[Depends(require_admin)])
async def approve_warning(campaign_id: str, body: WarningApproval) -> dict:
    updated = await service.edit_warning(campaign_id, None, body.revision)
    if updated is None:
        raise HTTPException(409, "Campaign or warning revision is no longer available.")
    return _admin_view(updated)


def _set_hidden(campaign_id: str, hidden: bool) -> dict:
    store = store_of(campaign_id)
    camp = store.get_campaign(campaign_id) if store else None
    if camp is None:
        raise HTTPException(404, "Campaign not found.")
    camp.hidden = hidden
    return _admin_view(store.update_campaign(camp))


@router.post("/admin/campaigns/{campaign_id}/hide", dependencies=[Depends(require_admin)])
def hide_campaign(campaign_id: str) -> dict:
    """Retire a campaign: no longer listed publicly or matched against new messages."""
    return _set_hidden(campaign_id, True)


@router.post("/admin/campaigns/{campaign_id}/unhide", dependencies=[Depends(require_admin)])
def unhide_campaign(campaign_id: str) -> dict:
    """Show a hidden campaign again."""
    return _set_hidden(campaign_id, False)


# ---------- demo Radar (separate store; see app/radar/demo.py) ----------


@router.post("/admin/demo/seed", status_code=202, dependencies=[Depends(require_admin)])
async def demo_seed() -> dict:
    """Run the synthetic reports through the real workflows in the background (takes several
    minutes on the free Gemini tier). Already-seeded reports are skipped."""
    global _seed_task
    if demo.is_running():
        raise HTTPException(409, "A demo seed is already running.")
    if not demo.fixtures_path().is_file():
        raise HTTPException(404, "Demo fixtures not found (RADAR_DEMO_FIXTURES).")
    _seed_task = asyncio.create_task(demo.seed())
    await asyncio.sleep(0)
    return demo.status()


@router.get("/admin/demo/status", dependencies=[Depends(require_admin)])
def demo_status() -> dict:
    """Seed progress, demo campaigns, and detected vs expected groups."""
    return demo.status()


@router.post("/admin/demo/reset", dependencies=[Depends(require_admin)])
def demo_reset() -> dict:
    """Empty the demo store. Live reports and campaigns are not touched."""
    if demo.is_running():
        raise HTTPException(409, "Wait for the running demo seed to finish.")
    demo.reset()
    return demo.status()
