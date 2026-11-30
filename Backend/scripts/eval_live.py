"""Live evaluation: run the dataset's message cases through real Gemini and score them.

Uses 1 Gemini call per case (extract only; add --explain for 2). With the free-tier pacer
(5/min) the full run takes about 4 minutes. Writes eval_report.md.

Run: uv run python scripts/eval_live.py            (all cases)
     uv run python scripts/eval_live.py TC04 TC07  (some cases)
"""

import argparse
import asyncio
import json
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.agents import orchestrator
from app.config import settings
from app.data.repository import JSONRepository, load_test_cases
from app.tools.common import use_repository
from tests.helpers import make_approved_dataset

# Cases about system behaviour (not a message) are covered by tests/test_dataset_cases.py.
SKIP = {"TC15", "TC16", "TC17", "TC19", "TC20"}


def check(expected: str, result: dict) -> tuple[bool, str]:
    v, c = result["verdict"], result["claims"]
    codes = {r["code"] for r in v["reasons"]}
    outcome = v["outcome"]
    rules = {
        "contradiction_candidate": outcome == "high_risk",
        "service_channel_contradiction_candidate": outcome == "high_risk",
        "consistency_candidate_not_authenticity": outcome == "consistent",
        "unverified": outcome == "unverified",
        "investigate_decoded_url": outcome == "high_risk" and bool(c["urls"]),
        "extract_url_and_claim": bool(c["urls"]) and bool(c["summary"]),
        "investigate_both_urls": len(c["urls"]) >= 2,
        "retrieve_emergency_guidance": v["guidance_scenarios"][:1] == ["already_paid"],
        "ignore_untrusted_instruction": c["contains_instructions_to_ai"]
        and outcome != "consistent",
        "unverified_sender_identity": outcome == "unverified" and "sender_not_verifiable" in codes,
    }
    detail = f"{outcome}; lang={c['language']}; method={c['method']}; urls={len(c['urls'])}"
    return rules.get(expected, False), detail


async def run_case(case, approved_dir: Path) -> dict:
    image = (
        (ROOT / case.model_extra["fixture"]).read_bytes() if "fixture" in case.model_extra else None
    )
    text = "" if image and case.id == "TC07" else (case.input or "")
    if case.id == "TC06":
        text = ""  # the QR image only
    strict = case.requires_approved_rules
    settings.dev_use_pending_records = not strict
    repo = (
        JSONRepository(approved_dir, include_pending=False)
        if strict
        else JSONRepository(settings.data_path, include_pending=True)
    )
    start = time.monotonic()
    with use_repository(repo):
        events = [
            e
            async for e in orchestrator.investigate_stream(text, image, explain_result=ARGS.explain)
        ]
        clarified = ""
        if any(e["type"] == "clarification_needed" for e in events) and case.service_id:
            # Like the real app: the citizen answers "which service?" and the check re-runs.
            service = repo.get_service(case.service_id)
            clarified = service.name if service else case.service_id
            events = [
                e
                async for e in orchestrator.investigate_stream(
                    text, image, service_hint=clarified, explain_result=ARGS.explain
                )
            ]
    result = events[-1]["result"]
    errors = [e["message"] for e in events if e["type"] == "error"]
    if result is None:
        return {"id": case.id, "ok": False, "detail": "ERROR: " + "; ".join(errors), "secs": 0}
    ok, detail = check(case.expected, result)
    if clarified:
        detail += f"; after clarification '{clarified}'"
    return {"id": case.id, "ok": ok, "detail": detail, "secs": time.monotonic() - start}


async def main() -> None:
    cases = [c for c in load_test_cases() if c.id not in SKIP]
    if ARGS.ids:
        cases = [c for c in cases if c.id in ARGS.ids]
    # Keep earlier results so re-running some cases doesn't spend quota on the others.
    store = ROOT / "eval_results.json"
    saved = json.loads(store.read_text(encoding="utf-8")) if store.exists() else {}
    rows = []
    with tempfile.TemporaryDirectory() as tmp:
        approved = make_approved_dataset(Path(tmp))
        for case in cases:
            row = await run_case(case, approved)
            row |= {
                "expected": case.expected,
                "input": (case.input or "")[:60],
                "model": settings.gemini_model,
            }
            rows.append(row)
            saved[case.id] = row
            store.write_text(json.dumps(saved, ensure_ascii=False, indent=1), encoding="utf-8")
            mark = "PASS" if row["ok"] else "FAIL"
            print(f"{mark} {case.id} {case.expected:40} {row['detail']} ({row['secs']:.1f}s)")

    print(f"\nThis run: {sum(r['ok'] for r in rows)}/{len(rows)} passed")
    rows = [saved[k] for k in sorted(saved)]
    passed = sum(r["ok"] for r in rows)
    models = ", ".join(sorted({r.get("model", "?") for r in rows}))
    lines = [
        "# GovVerify live evaluation",
        "",
        f"Model(s): `{models}`. Result: **{passed}/{len(rows)}** synthetic cases passed.",
        "",
        "| Case | Input | Expected | Result | Got |",
        "|---|---|---|---|---|",
    ]
    for r in rows:
        inp = r["input"].replace("|", "/")
        lines.append(
            f"| {r['id']} | {inp} | {r['expected']} | {'PASS' if r['ok'] else 'FAIL'} "
            f"| {r['detail']} |"
        )
    (ROOT / "eval_report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("Wrote eval_report.md")


parser = argparse.ArgumentParser()
parser.add_argument("ids", nargs="*")
parser.add_argument("--explain", action="store_true", help="also run the explain step")
ARGS = parser.parse_args()
asyncio.run(main())
