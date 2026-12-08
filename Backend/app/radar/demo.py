"""Demo Radar: seed synthetic reports through the real workflows, in a separate store.

    POST /api/admin/demo/seed    run every fixture report through the investigation workflow,
                                 record the anonymised case and run the radar workflow
    GET  /api/admin/demo/status  progress, per-report outcome, and detected vs expected groups
    POST /api/admin/demo/reset   empty the demo store (live reports are never touched)

Nothing is faked: verdicts, cases, groupings and campaign proposals come from the actual
workflows, and campaigns still need an admin's approval. The fixtures' `expected_group` and
`service_hint` are evaluation labels only; they are never passed to the workflows. Each run
resolves `received_offset_minutes` against one reference time. A report already in the store
(same fixture id) is skipped, so seeding twice never inflates counts.
"""

import json
import logging
from dataclasses import asdict, dataclass, field
from datetime import timedelta
from pathlib import Path
from typing import Any

from app.agents import orchestrator
from app.config import BASE_DIR, settings
from app.radar import service
from app.radar.store import get_demo_store, now, use_radar_store

log = logging.getLogger(__name__)
_EXPECTED = "radar_expected_groups.json"


@dataclass
class DemoRun:
    state: str = "idle"  # idle | running | done | failed
    started_at: str | None = None
    finished_at: str | None = None
    reference_time: str | None = None
    total: int = 0
    processed: int = 0
    reports: list[dict[str, Any]] = field(default_factory=list)
    error: str | None = None


_run = DemoRun()


def fixtures_path() -> Path:
    p = Path(settings.radar_demo_fixtures)
    return p if p.is_absolute() else BASE_DIR / p


def load_fixtures(path: Path | None = None) -> list[dict[str, Any]]:
    """Fixture reports, keeping only the fields the workflow may use."""
    rows = json.loads((path or fixtures_path()).read_text(encoding="utf-8"))
    out = []
    for r in rows:
        if not (r.get("id") and r.get("submitted_text") and r.get("synthetic", True)):
            continue
        out.append(
            {
                "id": str(r["id"])[:60],
                "text": str(r["submitted_text"])[:5000],
                "offset_minutes": int(r.get("received_offset_minutes", 0)),
            }
        )
    return sorted(out, key=lambda r: r["offset_minutes"])


def is_running() -> bool:
    return _run.state == "running"


async def _investigate(text: str) -> tuple[dict[str, Any] | None, str]:
    """The real investigation workflow (quick mode, no explanation). Returns (result, error)."""
    error = ""
    result = None
    async for event in orchestrator.investigate_stream(text, mode="fast", explain_result=False):
        if event["type"] == "error":
            error = event["message"]
        if event["type"] == "done":
            result = event["result"]
    return result, error


async def seed(path: Path | None = None) -> DemoRun:
    """Seed the demo store. Run it as a background task; read progress with `status()`."""
    global _run
    reports = load_fixtures(path)
    ref = now()
    _run = DemoRun(
        state="running",
        started_at=ref.isoformat(timespec="seconds"),
        reference_time=ref.isoformat(timespec="seconds"),
        total=len(reports),
    )
    store = get_demo_store()
    try:
        with use_radar_store(store):
            for r in reports:
                row: dict[str, Any] = {"id": r["id"]}
                _run.reports.append(row)
                if any(c.source_key == r["id"] for c in store.cases.values()):
                    row["recorded"], row["reason"] = False, "Already seeded (counted once)."
                    _run.processed += 1
                    continue
                result, error = await _investigate(r["text"])
                if result is None:
                    row["recorded"], row["reason"] = False, f"Investigation failed: {error}"
                    _run.processed += 1
                    continue
                row["outcome"] = result["verdict"]["outcome"]
                case = service.case_from_result(result)
                if case is None:
                    row["recorded"] = False
                    row["reason"] = "Not eligible for the radar (verdict or no link/sender/phone)."
                    _run.processed += 1
                    continue
                case.created_at = ref + timedelta(minutes=r["offset_minutes"])
                case.source_key = r["id"]
                stored = store.add_case(case)
                row["recorded"], row["case_id"] = stored.id == case.id, stored.id
                row["radar"] = await service.analyse(stored.id)
                _run.processed += 1
        _run.state = "done"
    except Exception as exc:
        log.exception("demo seed failed")
        _run.state, _run.error = "failed", f"Seeding stopped: {type(exc).__name__}"
    _run.finished_at = now().isoformat(timespec="seconds")
    return _run


def reset() -> None:
    """Empty the demo store and forget the last run. Live reports are not touched."""
    global _run
    store = get_demo_store()
    for camp_id in list(store.campaigns):
        service.forget_paused(camp_id)
    store.clear()
    _run = DemoRun()


def _expected_groups() -> list[dict[str, Any]]:
    p = fixtures_path().with_name(_EXPECTED)
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else []


def status() -> dict[str, Any]:
    """Progress, the demo store's contents, and detected campaigns vs the expected groups."""
    store = get_demo_store()
    by_case = {c.id: c.source_key for c in store.cases.values()}
    campaigns = [
        c.public()
        | {
            "status": c.status,
            "hidden": c.hidden,
            "report_ids": sorted(by_case.get(i, i) for i in c.case_ids),
        }
        for c in store.list_campaigns()
    ]
    comparison = []
    for g in _expected_groups():
        wanted = set(g.get("expected_report_ids", []))
        found = [
            {
                "campaign_id": c["id"],
                "status": c["status"],
                "matched": sorted(wanted & set(c["report_ids"])),
            }
            for c in campaigns
            if wanted & set(c["report_ids"])
        ]
        comparison.append(
            {
                "expected_group": g.get("id"),
                "title": g.get("title"),
                "expected_reports": len(wanted),
                "recorded_reports": len(wanted & set(by_case.values())),
                "detected_in": found,
            }
        )
    return {
        "run": asdict(_run),
        "store": {"cases": len(store.cases), "campaigns": len(store.campaigns)},
        "campaigns": campaigns,
        "comparison": comparison,
        "note": "Expected groups are hypotheses for comparison, not detections.",
    }
