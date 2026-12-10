# Live integration verification — 9 December 2026

This continues the earlier audits. Their empty-store observations describe the state before the user authorised synthetic seeding and demo campaign review/publication. No live campaign mutation, reset, backend source edit, dependency change or environment edit was performed.

## Connectivity and confirmed root causes

The existing Vite output recorded `connect ECONNREFUSED 127.0.0.1:8000` for `/api/services` and `/api/campaigns` at 03:21–03:22 and again at 04:21:54 local time. Those browser HTTP 500s originated at the development proxy while its backend target was unavailable. They were not evidence that eight valid records were being rejected by the frontend schema.

During this verification, direct IPv4 backend requests and both existing Vite proxies returned identical successful data: eight services and initially zero public campaigns. IPv6 `[::1]:8000` refused connections, but both Vite configurations already use the working IPv4 target. No proxy correction was necessary. The citizen and reviewer servers were reused; no duplicate server was started. Same-origin proxied requests do not require browser CORS permission.

Development uses the real transport by default, with an empty API base URL and relative `/api` paths. Runtime Vite environment inspection showed no `VITE_*` override. The explicit competition configuration selects mock transport separately; no fallback to fixtures was added.

Three confirmed frontend defects were corrected:

1. `useResource` retained a transient failure until manual retry or navigation. A tab opened during a backend restart could therefore still show failure after a direct request succeeded. It now makes at most three automatic retries (1, 3 and 10 seconds) for network/offline/timeout errors, and can recover on window focus or connectivity restoration. Cleanup aborts old requests and timers; responses remain owned by their fetcher. Authentication, schema, invalid input and rate-limit errors do not automatically retry. Mutations are unaffected.
2. The homepage Radar preview ignored its request error. It now distinguishes loading, API failure and a successful empty campaign list, with an explicit retry action on failure.
3. Campaign cards sliced the UTC approval timestamp, while their detail drawer formatted the same timestamp in local time. The browser showed 8 December on the card and 9 December in the drawer. Cards now use the same locale/date formatting as details.

Affected implementation: `src/components/common.tsx`, `src/app/resourceRecovery.ts`, `src/features/campaigns/CampaignComponents.tsx` and `src/pages/Alerts.tsx`. Strict response schemas and existing backend semantics were retained.

## Backend response versus rendered UI

| Live source | Response and browser observation |
| --- | --- |
| `GET /api/services` | Eight approved records; all eight rendered in the directory, again after navigation and reload. |
| `GET /api/services/{id}` | All eight detail adapters validated and all eight detail pages rendered their corresponding titles and channels. |
| Registry coverage | Only `traffic` has documented procedure coverage. Directory approval was not promoted to complete coverage for the other seven. |
| `GET /api/guidance?scenario=…` | All five configured scenarios validated; the Emergency Help scenario controls displayed the returned guidance/contact content. |
| Investigation create/read/SSE | A live benign text submission completed in the browser as Unverified. The result displayed findings, sources, limitations, extracted claims and terminal activity. |
| Public campaigns | Direct backend and both proxies returned the same two approved, visible synthetic records; the public browser rendered both, including details and labels. |
| Reviewer campaigns and demo status | Authenticated API and real frontend adapters returned all eight records and completed status. Signed-in native Chrome rendering could not be captured; this remains a browser verification limitation. |

The eight service IDs were `traffic`, `govpay_general`, `clearance`, `passport`, `revenue`, `cmc_rates`, `water_bill` and `electricity`. Banking/fintech payment labels appeared for traffic/GovPay; the remaining reference channels retained their information-only scope.

## Operational data ownership

| Surface | Data source |
| --- | --- |
| Home verification entry | Sends user input to the live investigation API; explanatory copy and the labelled warning-sign example are translated UI content. |
| Home service resources | Navigation links to the registry directory; this layout contains no service-record preview or invented service cards. |
| Home Radar preview | Public campaign API, latest three approved records by approval date. |
| Services and details | Backend registry list/detail API, through the existing Zod schemas and registry mapper. |
| Emergency Help | Backend guidance API for the selected scenario, plus separately labelled general precautions in translated UI content. |
| Scam Alerts and details | Public campaign API, with local search/service/sort controls and a detail drawer using the selected returned record. |
| Investigation workspace | Backend investigation lifecycle, SSE events and result; no fabricated findings or service suppression. |
| Reviewer queue | Authenticated admin campaign API; frontend status tabs filter the returned records. |
| Demo Radar | Authenticated demo status/seed/reset API; seed and reset remain explicit confirmed actions, with polling while running. |
| Explicit mock mode | Separate test/demo transport; not used for the live observations in this document. |

## Authorised demonstration outcome

The user explicitly authorised seeding the separate demo store and reviewing/publishing suitable synthetic campaigns. A single `POST /api/admin/demo/seed` was accepted with 202 at 04:28:49 local time. The real investigation and Radar workflows process the 32 fixture reports; expected group annotations are not injected as detections. No reset was requested or issued.

The run finished at 04:46:29 local time: `done`, processed 32/32, 32 recorded cases, eight campaigns and no run-level error. All expected groups were detected. Seven campaigns contain all four related fixture reports. The revenue campaign contains three: `DEMO-REVENUE-04` was recorded, but its Radar analysis returned `action: none` after a `CampaignProposal.warning.ta` missing-field validation error. A completed run does not imply that every report joined a campaign.

I reviewed the four police-clearance cases, shared `clearance-service.example` indicator and three warning strings, then approved only `camp_0882171d` at 04:48:06. The guarded request required the record still to be synthetic, pending, unhidden and supported by four cases. Its approval returned 200, `status: approved`, `hidden: false`, `demo: true`.

An electricity proposal (`camp_30734d7f`) changed to approved at 04:39:08, outside my actions, with an empty review note. I did not approve or change it. Its Sinhala warning contains Bengali/Devanagari script fragments and still requires editorial review. No hide/unhide, rejection or reset was issued.

Final publication state:

| Store / endpoint | Result |
| --- | --- |
| Live admin campaigns (`source=live`) | `[]`, unchanged |
| Demo admin campaigns (`source=demo`) | Eight: six pending, two approved, zero rejected |
| Public campaigns, direct port 8000 | Two: electricity and police clearance, both `demo: true`, `label: Demo / Synthetic`, four reports each |
| Public campaigns, citizen 5173 and reviewer 5174 proxies | Same two complete JSON records as direct backend |
| Frontend campaign/reviewer/status adapters | Validated real responses without schema relaxation; demo progress remains 32/32, 32 cases, eight campaigns |
| Public browser | Two cards and translated synthetic labels; clearance detail contains four reports and the correct indicator; search with no matches, clear filters and service filtering work; reload retains both records |
| Homepage | Both actual published campaign links and synthetic labels, ordered by approval date |

This proves that approved, visible synthetic campaigns are supported by the public endpoint and that the current running process has demo publication enabled. The earlier loaded-flag uncertainty is resolved. Missing Web Risk configuration did not prevent this run or publication.

The six pending proposals were left unchanged. Traffic has incomplete/malformed translations; GovPay, passport, water and benefits contain mixed-script translation defects. Revenue has a generated-response failure for its fourth report and still needs editorial review. Native-speaker sign-off is not claimed for any generated warning.

For repeatable generation/review/publication instructions, use the ten-step procedure in [the earlier publication diagnostics](radar-publication-diagnostics.md#exact-demonstration-procedure--not-executed-during-this-audit). This run has already seeded the reports: do not reset or repeat seeding merely to refresh the page. Further seed/approval/reset actions still require the appropriate authorisation.

## Verification

- Lint, typecheck, all 25 contract tests, citizen production build and reviewer production build passed.
- The additional retry-policy regression checks bounded retries and exclusion of authentication, schema, rate-limit and invalid-input errors.
- `tests/resource-recovery.html` is a development-only browser harness, outside both production entry points. It simulates errors and then calls the real service API: transient failure recovered on attempt two with all eight live services; persistent failure stopped at four attempts; focus after simulated availability recovered on attempt five. Schema errors remained explicit. This harness is not a product data source.
- Actual browser directory/detail navigation, reload and investigation completion produced no captured console warnings or errors.
- Populated alert lists were measured at 320, 375, 390, 768, 1024, 1440 and 1920px in English, Sinhala and Tamil: 21 measurements with two cards and no document overflow. Sinhala and Tamil clearance drawers also fit 320px, with scroll width equal to client width; a Tamil screenshot confirmed readable wrapping and vertical scrolling. Temporary viewport overrides were reset.
- The card/date correction was rechecked after reload: both cards display the same local date as details, and no browser warning/error logs were captured.
- The user reported reviewer sign-in in Chrome. The controlled in-app test tab remained locked; native Chrome accessibility capture failed on the initial attempt and one recovery attempt. No authenticated reviewer UI success is claimed. Real authenticated API/adapter validation, public browser validation and mocked reviewer mutation contracts are distinct evidence.
- Builds retain existing Zod annotation warnings and the citizen PDF module's mixed static/dynamic import warning.

## Backend-dependent findings

1. A benign submission containing no service, URL, sender or phone completed with traffic-fine findings (`8740d094b4544eb1`). Extracted service/institution remained unknown. This reproduces the earlier relevance defect: `Backend/app/agents/workflow.py:to_pipeline_claims` falls back to the summary, and `Backend/app/tools/lookup.py:lookup_service` uses fuzzy token matching without accounting for absent or negated claims. The backend should treat unresolved claims as unresolved and review clarification routing. The frontend faithfully displays the backend result; hiding findings would misrepresent it.
2. Several generated Radar warnings contain mixed-language scripts or incomplete translations. `Backend/app/radar/workflow.py:validate` checks English presence and indicator safety; `_warning_problems` checks URLs/phones, not language quality. Backend warning generation/validation and human language review need improvement; the frontend must not silently rewrite them or mark them approved. The externally approved electricity warning particularly needs review.
3. Web Risk is unconfigured, so that check is unavailable. This does not directly block Radar eligibility, clustering or demo seeding; real Gemini availability and valid workflow outputs remain necessary.
4. `DEMO-REVENUE-04` reproduced a generated `CampaignProposal` missing required `warning.ta`, returned by `Backend/app/radar/service.py:analyse` through the Radar workflow's agent failure handling. The case is stored, but its campaign association is absent. Correct proposal generation/retry/validation in the backend; do not inflate the frontend report count.

`git diff --exit-code -- Backend` and Backend status checks report no source changes. The authorised backend API operations intentionally wrote the separate demo runtime store; claiming all backend data remained unchanged would be incorrect. Credentials, configuration, dependencies and live campaign records were not edited.

No commit, push or merge was performed.
