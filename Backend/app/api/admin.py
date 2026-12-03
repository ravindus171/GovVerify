"""Campaign Radar endpoints: admins approve or reject proposed campaigns; citizens see
approved warnings.

Admin endpoints need the X-Admin-Token header to equal ADMIN_TOKEN (.env). With no ADMIN_TOKEN
set they are switched off (503).
"""

import secrets
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from app.config import settings
from app.radar import service
from app.radar.store import Campaign, get_radar_store

router = APIRouter(prefix="/api", tags=["campaigns"])


def require_admin(x_admin_token: str = Header("", description="Must equal ADMIN_TOKEN.")) -> None:
    if not settings.admin_token:
        raise HTTPException(503, "Admin API is switched off: set ADMIN_TOKEN in .env.")
    if not secrets.compare_digest(x_admin_token.encode(), settings.admin_token.encode()):
        raise HTTPException(401, "Invalid admin token.")


class ReviewRequest(BaseModel):
    note: str = Field("", max_length=300, description="Optional reviewer note.")


def _admin_view(c: Campaign) -> dict:
    store = get_radar_store()
    return c.public() | {
        "status": c.status,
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
    """Admin-approved scam campaign warnings (public)."""
    return [c.public() for c in get_radar_store().list_campaigns("approved")]


@router.get("/admin/campaigns", dependencies=[Depends(require_admin)])
def list_campaigns(
    status: Literal["pending", "approved", "rejected"] | None = None,
) -> list[dict]:
    """Campaigns proposed by the Radar agent, with the anonymised cases behind them."""
    return [_admin_view(c) for c in get_radar_store().list_campaigns(status)]


async def _review(campaign_id: str, approve: bool, note: str) -> dict:
    camp = get_radar_store().get_campaign(campaign_id)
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
