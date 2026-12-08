"""Campaign Radar endpoints: admins approve, reject or hide proposed campaigns; citizens see
approved warnings. Admins also seed and reset the separate demo Radar.

Admin endpoints need the X-Admin-Token header to equal ADMIN_TOKEN (.env). With no ADMIN_TOKEN
set, or one shorter than 16 characters, they are switched off (503). Repeated wrong tokens from
one client are refused for a while (429).
"""

import asyncio
import secrets
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field

from app.config import settings
from app.radar import demo, service
from app.radar.store import Campaign, get_demo_store, get_live_store, store_of
from app.safety.rate_limit import SlidingWindow, client_key

router = APIRouter(prefix="/api", tags=["campaigns"])
MIN_TOKEN_CHARS = 16
_failures = SlidingWindow(5, 300)  # 5 wrong tokens per 5 minutes per client
_seed_task: asyncio.Task | None = None


def require_admin(
    request: Request, x_admin_token: str = Header("", description="Must equal ADMIN_TOKEN.")
) -> None:
    if len(settings.admin_token) < MIN_TOKEN_CHARS:
        raise HTTPException(
            503, f"Admin API is switched off: set ADMIN_TOKEN (at least {MIN_TOKEN_CHARS} chars)."
        )
    key = client_key(request)
    if secrets.compare_digest(x_admin_token.encode(), settings.admin_token.encode()):
        return
    if _failures.hit(key) is not None:
        raise HTTPException(429, "Too many wrong admin tokens. Try again later.")
    raise HTTPException(401, "Invalid admin token.")


class ReviewRequest(BaseModel):
    note: str = Field("", max_length=300, description="Optional reviewer note.")


def _admin_view(c: Campaign) -> dict:
    store = get_demo_store() if c.demo else get_live_store()
    return c.public() | {
        "status": c.status,
        "hidden": c.hidden,
        "reason": c.reason,
        "review_note": c.review_note,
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
    return _admin_view(camp)


@router.post("/admin/campaigns/{campaign_id}/approve", dependencies=[Depends(require_admin)])
async def approve_campaign(campaign_id: str, body: ReviewRequest | None = None) -> dict:
    """Publish the campaign warning. Matching messages are then flagged for citizens."""
    return await _review(campaign_id, True, (body or ReviewRequest()).note)


@router.post("/admin/campaigns/{campaign_id}/reject", dependencies=[Depends(require_admin)])
async def reject_campaign(campaign_id: str, body: ReviewRequest | None = None) -> dict:
    """Reject the proposal. Nothing is shown to citizens."""
    return await _review(campaign_id, False, (body or ReviewRequest()).note)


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
