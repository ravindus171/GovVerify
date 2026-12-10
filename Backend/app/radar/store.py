"""Campaign Radar storage: anonymised cases and the campaigns built from them.

A case is a fingerprint of one finished investigation: the scam's own indicators (non-official
link hosts, sender ID, phone numbers), the service it imitates, the manipulation tactics found
and Gemini's one-line neutral summary. The citizen's message itself is never stored.

Saved as JSON (RADAR_STORE_PATH, default runtime/radar.json) so campaigns survive a restart.
Swap for Firestore later with the same methods.

Demo data lives in a separate store (RADAR_DEMO_STORE_PATH, runtime/radar_demo.json; see
app/radar/demo.py). `use_radar_store(store)` makes the radar, its tools and
check_active_campaigns use that store for the code running inside it, so demo reports never mix
with live ones.
"""

import json
import re
import threading
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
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
    # Same report submitted again (same client and message, or the same demo fixture id):
    # it is stored once, so it cannot inflate a campaign's report count.
    source_key: str = ""
    reporter_key: str = ""  # keyed process-local pseudonym; not a verified person
    demo: bool = False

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
    pending_warning: dict[str, str] | None = None  # draft, never exposed publicly
    reason: str = ""  # the agent's note on why these cases belong together
    created_at: datetime = Field(default_factory=now)
    first_reported_at: datetime | None = None  # earliest report in the campaign
    reviewed_at: datetime | None = None
    review_note: str = ""
    demo: bool = False  # built from synthetic demo reports (separate store)
    hidden: bool = False  # retired by an admin: no longer shown or matched

    @property
    def report_count(self) -> int:
        return len(self.case_ids)

    def public(self) -> dict:
        first = self.first_reported_at or self.created_at
        return {
            "id": self.id,
            "title": self.title,
            "report_count": self.report_count,
            "report_count_note": "Reports are not verified counts of distinct people or victims.",
            "service_id": self.service_id,
            "tactics": self.tactics,
            "indicators": self.indicators.model_dump(),
            "warning": self.warning,
            "first_reported": first.isoformat(),
            "approved_at": self.reviewed_at.isoformat() if self.reviewed_at else None,
            "demo": self.demo,
            "label": "Demo / Synthetic" if self.demo else "",
        }


class RadarStore:
    def __init__(self, path: Path | None = None, demo: bool = False) -> None:
        self.path = path
        self.demo = demo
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
        """Store a case. A case whose source_key is already stored is not added again: the
        stored one is returned instead (check `result.id == case.id`)."""
        with self._lock:
            cutoff = now() - timedelta(days=settings.radar_keep_days)
            self.cases = {k: c for k, c in self.cases.items() if c.created_at >= cutoff}
            if case.source_key:
                same = next(
                    (c for c in self.cases.values() if c.source_key == case.source_key), None
                )
                if same:
                    return same
            # A shared host or phone is stronger than an institution/sender name. Keep
            # one case per available reporter context and indicator in the Radar window.
            # This is conservative for shared networks and cannot prove independence.
            if case.reporter_key:
                recent = now() - timedelta(hours=settings.radar_window_hours)
                same = next((c for c in self.cases.values()
                    if c.reporter_key == case.reporter_key and c.created_at >= recent
                    and any(set(c.values(by)) & set(case.values(by)) for by in ("host", "phone"))), None)
                if same:
                    return same
            case.demo = self.demo
            self.cases[case.id] = case
            self._save()
        return case

    def clear(self) -> None:
        """Remove every case and campaign (used to reset the demo store)."""
        with self._lock:
            self.cases, self.campaigns = {}, {}
            self._save()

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
            campaign.demo = self.demo
            dates = [c.created_at for c in self.get_cases(campaign.case_ids)]
            if dates:
                campaign.first_reported_at = min(dates)
            self.campaigns[campaign.id] = campaign
            self._save()
        return campaign

    def update_campaign(self, campaign: Campaign) -> Campaign:
        return self.add_campaign(campaign)

    def get_campaign(self, campaign_id: str) -> Campaign | None:
        return self.campaigns.get(campaign_id)

    def list_campaigns(
        self, status: CampaignStatus | None = None, include_hidden: bool = True
    ) -> list[Campaign]:
        items = sorted(self.campaigns.values(), key=lambda c: c.created_at, reverse=True)
        return [
            c
            for c in items
            if (status is None or c.status == status) and (include_hidden or not c.hidden)
        ]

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
        for camp in self.list_campaigns("approved", include_hidden=False):
            known = camp.indicators.normalised()
            matched = [by for by in ("host", "sender", "phone") if given[by] & known[by]]
            if matched:
                out.append((camp, matched))
        return out


_store: RadarStore | None = None
_demo_store: RadarStore | None = None
_active: ContextVar[RadarStore | None] = ContextVar("radar_store", default=None)


def get_radar_store() -> RadarStore:
    """The store in use: the one set by `use_radar_store`, else the live store."""
    active = _active.get()
    if active is not None:
        return active
    return get_live_store()


DEMO_SEED = Path(__file__).resolve().parents[2] / "demo" / "radar_demo_seed.json"


def _start_from_seed(path: Path | None) -> None:
    """Fresh server with no demo store yet (e.g. after a redeploy): start from the bundled
    demo campaigns instead of an empty Radar."""
    if path and not path.is_file() and DEMO_SEED.is_file():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(DEMO_SEED.read_bytes())


def get_live_store() -> RadarStore:
    global _store
    if _store is None:
        _store = RadarStore(settings.radar_path)
    return _store


def get_demo_store() -> RadarStore:
    global _demo_store
    if _demo_store is None:
        _start_from_seed(settings.radar_demo_path)
        _demo_store = RadarStore(settings.radar_demo_path, demo=True)
    return _demo_store


@contextmanager
def use_radar_store(store: RadarStore) -> Iterator[RadarStore]:
    """Code inside (and tasks it starts) uses `store` instead of the live store."""
    token = _active.set(store)
    try:
        yield store
    finally:
        _active.reset(token)


def store_of(campaign_id: str) -> RadarStore | None:
    """The store (live or demo) that holds a campaign."""
    for store in (get_live_store(), get_demo_store()):
        if store.get_campaign(campaign_id):
            return store
    return None


def reset_radar_store(
    store: RadarStore | None = None, demo: RadarStore | None = None
) -> RadarStore:
    """Replace the shared stores (tests, or after changing RADAR_STORE_PATH)."""
    global _store, _demo_store
    _store = store or RadarStore(settings.radar_path)
    _demo_store = demo or RadarStore(settings.radar_demo_path, demo=True)
    return _store
