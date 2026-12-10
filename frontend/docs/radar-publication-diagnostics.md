# Scam Alerts publication diagnostics

> Historical notes: reviewer shared-token instructions below are superseded by `Backend/FIREBASE_REVIEWER_SETUP.md`.

Historical snapshot before authorised seeding. The later [live integration verification](live-integration-verification.md) records the user-authorised demo run and publication outcome; the empty-store and no-mutation statements below apply to this earlier audit only.

## Confirmed current cause

The public page receives an empty successful response, not filtered-out campaign records. The source dataset exists, but there are currently no recorded demo reports or proposed/published campaigns. Merely having fixtures and reviewer controls does not run the synthetic reports.

Read-only observations:

| Check | Result |
| --- | --- |
| `Backend/demo/radar_synthetic_reports.json` | Readable JSON; 32 synthetic reports, four per each of eight expected groups |
| `Backend/demo/radar_expected_groups.json` | Readable; expected groups are evaluation hypotheses, not detected campaigns |
| `GET /api/health` | 200; Radar enabled, Gemini key configured, Web Risk key absent |
| `GET /api/admin/campaigns?source=live` | 200, `[]` |
| `GET /api/admin/campaigns?source=demo` | 200, `[]` |
| `GET /api/admin/demo/status` | 200; idle, total 0, processed 0, no reports, 0 demo cases and campaigns, no error |
| Demo comparison data | All eight groups have zero recorded reports and no detected campaigns |
| Default persistent store paths | Neither `Backend/runtime/radar.json` nor `Backend/runtime/radar_demo.json` exists; there is no persisted live/demo data at these paths |
| `GET /api/campaigns` directly and through Vite | 200, `[]` |
| Current frontend campaign adapter | `[]`, matching the public API exactly; development transport is real |
| Browser | “No published warnings available”; no captured console errors |

The API exposes demo case counts but does not expose live case counts. The live campaign API and default live store file were inspected independently of the demo API.

## Publication pipeline and gates

1. `POST /api/admin/demo/seed` explicitly starts the synthetic workflow. There is no automatic startup seed. The seed route uses a separate demo store context; the frontend does not run it automatically.
2. Each report runs through the actual quick investigation workflow with explanation generation disabled. Fixture `service_hint` and `expected_group` annotations are not passed into that workflow.
3. Only completed `high_risk` or `unverified` results with a non-official host, sender or phone can become Radar cases. Report IDs already recorded are skipped rather than counted twice.
4. The Radar prefilter requires at least `RADAR_MIN_CASES` related recent cases, default 3 within 48 hours, unless a campaign already matches. Gemini proposes a grouping; code validates the actual cases, indicators, count, recency and warning text.
5. A new campaign starts pending. A reviewer must approve it. Approval and hidden status are independent.
6. `GET /api/campaigns` includes approved, non-hidden live campaigns. It additionally includes approved, non-hidden demo campaigns only when the running process has `RADAR_DEMO_ENABLED=true`.
7. Public demo records include `demo: true` and `label: "Demo / Synthetic"`. The frontend preserves `demo` and renders its translated synthetic label. Its search/service filters do not exclude synthetic records.

`RADAR_ENABLED` controls automatic scheduling after citizen investigations. The explicit demo seed function invokes analysis directly. `RADAR_DEMO_ENABLED` controls public inclusion, not whether the seed endpoint can be called.

Missing Web Risk configuration returns an unavailable tool result; it is not a direct Radar stop condition. Radar eligibility uses verdict and link/sender/phone indicators. Real Gemini availability, quota and valid workflow results are still needed; a configured key alone does not guarantee successful seeding or eight detected campaigns.

## Configuration uncertainty

Current `.env` contains `RADAR_DEMO_ENABLED=true`, and a new Python configuration read resolves it to true. The listening backend process started at approximately 03:22 on 9 December 2026, before `.env`'s 03:24 modification. The health/status contracts do not expose the loaded demo-publication flag. Consequently, its value in the existing process cannot be confirmed from these responses. Restart the backend after confirming the setting to ensure it is loaded; no restart was performed during this audit.

## Exact demonstration procedure — not executed during this audit

1. Confirm the backend configuration has `RADAR_DEMO_ENABLED=true`, the fixture path points to `demo/radar_synthetic_reports.json`, and a working Gemini key and Firebase reviewer authentication are configured. No Web Risk key is required for Radar itself. Keep the existing credentials private.
2. After any configuration change, stop the existing backend in its own terminal and start it from `C:\Users\Dell\Downloads\GovVerify\Backend` with `uv run uvicorn app.main:app --reload --port 8000`. Do not start a competing backend process on port 8000.
3. Open `http://localhost:5174/`, choose **Reviewer access**, and enter the configured token. In **Demo Radar**, choose **Refresh** to read the initial state.
4. Once explicitly authorised to populate the demo store, choose **Seed demo data** and confirm. This sends `POST /api/admin/demo/seed`, which returns 202. Do not submit synthetic fixtures through the citizen investigation form, which uses the live Radar context.
5. Wait for seeding to finish. The UI polls `GET /api/admin/demo/status` while running. A second seed during a run returns 409. Seeding may take several minutes or longer due to Gemini pacing. Do not use reset as a retry mechanism.
6. Inspect the status. `done` means iteration finished, not that every report succeeded or every expected group became a campaign. If cases/campaigns are missing, read `run.reports[].recorded`, `reason`, `outcome` and `radar`, and the `comparison` array from the status response. The current UI shows summary counts; these detailed diagnostics are available from the API.
7. Refresh the campaign queue and open each **Pending** synthetic campaign. Review its cases, shared indicators, warning translations and sensitive-data checklist. Approve the specific campaign only when suitable. This sends `POST /api/admin/campaigns/{id}/approve` with an optional `{"note":"..."}` JSON body. Rejected campaigns do not publish.
8. In **Approved**, ensure that the campaign is not hidden. If needed and authorised, **Show campaign** sends `POST /api/admin/campaigns/{id}/unhide`. This does not approve a pending or rejected campaign.
9. Verify `GET /api/admin/campaigns?source=demo&status=approved` returns the intended campaign with `hidden: false` and `demo: true`. Then verify unauthenticated `GET /api/campaigns` returns it with the synthetic label. Refresh `http://localhost:5173/alerts` and clear any search/service filters.
10. If the approved, unhidden record exists in the demo reviewer response but is absent publicly, check that the running backend loaded `RADAR_DEMO_ENABLED=true`. If public JSON contains it but the page does not, inspect the frontend transport, schema error and active filters.

All `/api/admin/*` requests require a Firebase bearer ID token for a reviewer UID in the backend allowlist. Invalid attempts can trigger rate limiting. See `Backend/FIREBASE_REVIEWER_SETUP.md`.

`POST /api/admin/demo/reset` clears only the demo store and returns status. It is blocked with 409 during seeding. It is destructive to demo records and is not required to generate or publish campaigns; no reset or other mutation was performed during this audit.

## Frontend correction and verification

Changed the translated public empty-state heading from “No approved warnings yet” to “No published warnings available.” This avoids claiming there are no approved campaigns when all approved records could be hidden or excluded by publication configuration. The Alerts page already shows API errors separately from successful empty responses and distinguishes a filter with no matches from an empty public list.

A contract regression verifies that the public adapter preserves synthetic records and distinguishes `[]`, HTTP failure and an invalid response shape. Its synthetic fixture is confined to tests and is never used to populate the application. Existing demo seed/status/reset and reviewer visibility contract tests remain.

Validation passed: lint, typecheck, all 24 contract tests, citizen production build and reviewer production build. Existing dependency annotation and PDF import warnings remain.

Backend source and stores were not changed. No seed, approval, hide/unhide or reset requests were issued.
