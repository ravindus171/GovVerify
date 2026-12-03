"""Campaign Radar storage: anonymised cases and the campaigns built from them.

A case is a fingerprint of one finished investigation: the scam's own indicators (non-official
link hosts, sender ID, phone numbers), the service it imitates, the manipulation tactics found
and Gemini's one-line neutral summary. The citizen's message itself is never stored.

Saved as JSON (RADAR_STORE_PATH, default runtime/radar.json) so campaigns survive a restart.
Swap for Firestore later with the same methods.
"""

import json
import re
import threading
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from app.config import settings
from app.data.repository import normalise_host
from app.tools.urls import parse_url

Indicator = Literal["host", "sender", "phone"]
CampaignStatus = Literal["pending", "approved", "rejected"]


def now() -> datetime:
    return datetime.now(UTC)


def norm_host(value: str) -> str:
    parsed = parse_url(value) if "/" in value or "." in value else None
    return normalise_host(parsed.host if parsed else value)


def norm_phone(value: str) -> str:
    digits = re.sub(r"\D", "", value)
    return digits[-9:] if len(digits) >= 9 else digits  # 07X... and +947X... match


def norm_sender(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip().casefold()


NORMALISERS = {"host": norm_host, "sender": norm_sender, "phone": norm_phone}


class Case(BaseModel):
    id: str = Field(default_factory=lambda: "case_" + uuid.uuid4().hex[:10])
    created_at: datetime = Field(default_factory=now)
    outcome: str = "unverified"
    service_id: str = ""
    hosts: list[str] = Field(default_factory=list)
    sender: str = ""
    phones: list[str] = Field(default_factory=list)
    tactics: list[str] = Field(default_factory=list)
    summary: str = ""

    def values(self, by: Indicator) -> list[str]:
        raw = {
            "host": self.hosts,
            "sender": [self.sender] if self.sender else [],
            "phone": self.phones,
        }
        return [v for v in (NORMALISERS[by](x) for x in raw[by]) if v]


class Indicators(BaseModel):
    hosts: list[str] = Field(default_factory=list)
    senders: list[str] = Field(default_factory=list)
    phones: list[str] = Field(default_factory=list)

    def normalised(self) -> dict[Indicator, set[str]]:
        return {
            "host": {norm_host(h) for h in self.hosts},
            "sender": {norm_sender(s) for s in self.senders},
            "phone": {norm_phone(p) for p in self.phones},
        }


class Campaign(BaseModel):
    id: str = Field(default_factory=lambda: "camp_" + uuid.uuid4().hex[:8])
    status: CampaignStatus = "pending"
    title: str
    case_ids: list[str]
    indicators: Indicators
    service_id: str = ""
    tactics: list[str] = Field(default_factory=list)
    warning: dict[str, str]  # en / si / ta, drafted by the Radar agent, approved by an admin
    reason: str = ""  # the agent's note on why these cases belong together
    created_at: datetime = Field(default_factory=now)
    reviewed_at: datetime | None = None
    review_note: str = ""

    @property
    def report_count(self) -> int:
        return len(self.case_ids)

    def public(self) -> dict:
        return {
            "id": self.id,
            "title": self.title,
            "report_count": self.report_count,
            "service_id": self.service_id,
            "tactics": self.tactics,
            "indicators": self.indicators.model_dump(),
            "warning": self.warning,
            "first_reported": self.created_at.isoformat(),
            "approved_at": self.reviewed_at.isoformat() if self.reviewed_at else None,
        }


class RadarStore:
    def __init__(self, path: Path | None = None) -> None:
        self.path = path
        self._lock = threading.RLock()
        self.cases: dict[str, Case] = {}
        self.campaigns: dict[str, Campaign] = {}
        if path and path.is_file():
            data = json.loads(path.read_text(encoding="utf-8"))
            self.cases = {c["id"]: Case.model_validate(c) for c in data.get("cases", [])}
            self.campaigns = {
                c["id"]: Campaign.model_validate(c) for c in data.get("campaigns", [])
            }

    def _save(self) -> None:
        if not self.path:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        data = {
            "cases": [c.model_dump(mode="json") for c in self.cases.values()],
            "campaigns": [c.model_dump(mode="json") for c in self.campaigns.values()],
        }
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(self.path)

    # ---------- cases ----------

    def add_case(self, case: Case) -> Case:
        with self._lock:
            cutoff = now() - timedelta(days=settings.radar_keep_days)
            self.cases = {k: c for k, c in self.cases.items() if c.created_at >= cutoff}
            self.cases[case.id] = case
            self._save()
        return case

    def get_cases(self, ids: list[str]) -> list[Case]:
        return [self.cases[i] for i in ids if i in self.cases]

    def find(self, by: Indicator, value: str, hours: int | None = None) -> list[Case]:
        """Recent cases that share one indicator value."""
        target = NORMALISERS[by](value)
        if not target:
            return []
        cutoff = now() - timedelta(hours=hours or settings.radar_window_hours)
        with self._lock:
            return [
                c for c in self.cases.values() if c.created_at >= cutoff and target in c.values(by)
            ]

    def similar(self, case: Case) -> dict[str, list[Case]]:
        """Other recent cases sharing any indicator with `case`, grouped by what matched."""
        out: dict[str, list[Case]] = {}
        for by in ("host", "phone", "sender"):
            for value in case.values(by):
                matches = [c for c in self.find(by, value) if c.id != case.id]
                if matches:
                    out[f"{by}:{value}"] = matches
        return out

    # ---------- campaigns ----------

    def add_campaign(self, campaign: Campaign) -> Campaign:
        with self._lock:
            self.campaigns[campaign.id] = campaign
            self._save()
        return campaign

    def update_campaign(self, campaign: Campaign) -> Campaign:
        return self.add_campaign(campaign)

    def get_campaign(self, campaign_id: str) -> Campaign | None:
        return self.campaigns.get(campaign_id)

    def list_campaigns(self, status: CampaignStatus | None = None) -> list[Campaign]:
        items = sorted(self.campaigns.values(), key=lambda c: c.created_at, reverse=True)
        return [c for c in items if status is None or c.status == status]

    def campaign_of(self, case_id: str) -> Campaign | None:
        return next(
            (
                c
                for c in self.campaigns.values()
                if c.status != "rejected" and case_id in c.case_ids
            ),
            None,
        )

    def active_matches(
        self, hosts: list[str], sender: str, phones: list[str]
    ) -> list[tuple[Campaign, list[str]]]:
        """Approved campaigns that share an indicator with a message, and what matched."""
        given: dict[Indicator, set[str]] = {
            "host": {norm_host(h) for h in hosts} - {""},
            "sender": {norm_sender(sender)} - {""},
            "phone": {norm_phone(p) for p in phones} - {""},
        }
        out = []
        for camp in self.list_campaigns("approved"):
            known = camp.indicators.normalised()
            matched = [by for by in ("host", "sender", "phone") if given[by] & known[by]]
            if matched:
                out.append((camp, matched))
        return out


_store: RadarStore | None = None


def get_radar_store() -> RadarStore:
    global _store
    if _store is None:
        _store = RadarStore(settings.radar_path)
    return _store


def reset_radar_store(store: RadarStore | None = None) -> RadarStore:
    """Replace the shared store (tests, or after changing RADAR_STORE_PATH)."""
    global _store
    _store = store or RadarStore(settings.radar_path)
    return _store
