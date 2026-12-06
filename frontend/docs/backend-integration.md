# Backend integration

The live adapter targets the FastAPI routes in `Backend/app/api`. The demo adapter is a separate, explicitly selected transport.

- Creation sends multipart `text` and/or `image`, `fast` or `agent` mode, optional `service_hint` and `citizen_note`. Limits are 5,000 characters and one PNG, JPEG or WebP up to 5 MiB. Applied redactions are flattened into a new PNG before upload.
- The returned ID identifies the investigation route. Named SSE events carry a sequence and run number. The frontend reads the authoritative result endpoint on terminal status. Retry replays the current run. Stopping the wait closes the local subscription.
- Clarification sends an answer of up to 300 characters and starts a new run. Follow-up sends one question of up to 1,000 characters. A report draft uses the backend’s body, subject, recipients and review note.
- The public campaign listing uses `/api/campaigns`. The restricted review queue uses the separate admin routes with the reviewer’s token in a request header. Approval and rejection operate on pending proposals.
- Service summaries supply institutions and coverage. The directory filters by institution because the backend supplies no category taxonomy. Service details include rule conditions, fees, channels, evidence and unresolved points.
- Emergency guidance is retrieved by scenario. Only approved contact records are shown as reviewed reporting destinations.

## Deployment dependencies and limits

Production registry content depends on human review. The bundled dataset includes pending records, and the backend can expose those in development. The interface labels review state. A pending record does not establish a verified contact. Public campaign warnings depend on admin approval.

Gemini-backed extraction, review and follow-up require backend configuration. The backend can explicitly enable its limited no-AI fallback. Web Risk and administrative review also depend on server-side configuration. Secrets belong on the server. The browser receives an admin credential only when a reviewer enters it.

The API supplies no independent report-drafting endpoint for an emergency scenario, no cancellation endpoint, and no submission-history or original-image retrieval endpoint. A report draft requires an investigation with a result. Original submitted content is held in component memory and is unavailable after reload. A server-retained investigation may still be reopened by its ID until it expires.

The interface is translated, while registry records and many generated responses retain their source language. Deployment privacy terms and native-speaker translation review remain open.

## Capability audit

All fourteen OpenAPI operations were checked against runtime and the frontend. Normal mode uses live adapters. Explicit demo mode is labelled and never replaces live responses.

| Backend capability | Endpoint/event | Frontend implementation | Status | Fix or exclusion reason |
| --- | --- | --- | --- | --- |
| Text, URL, screenshot, combined input | POST /api/investigate | Shared composer, ImageEditor, httpApi.create | Fully integrated | One multipart request, real size/type/text validation, flattened redactions |
| Optional context and prior interaction | service_hint, citizen_note | Composer options | Fully integrated | Added free context; checkbox and note compose one bounded field |
| Quick and detailed orchestration | mode=fast or agent; step | Mode controls, tracker and timeline | Fully integrated | Live parallel quick and agent-led detailed paths verified |
| State, partial result and terminal recovery | GET /api/investigations/{id}/result; status | Workspace and reducer | Fully integrated | Handles running, completed, failed and needs_clarification; settles interrupted progress |
| Event replay and reconnection | GET /api/investigations/{id}/events; seq/run; after; Last-Event-ID | EventSource, dedupe, retry | Fully integrated | Native reconnect cursor; explicit after is redundant with replay/dedupe |
| Synchronous execution | investigate?wait=true, clarify?wait=true | Async execution used | Intentionally excluded | Same computation; synchronous mode prevents live progress. Inline result and returned route URLs are redundant |
| Extraction and input safety | claims; intake notice | Claims panel, context and notices | Fully integrated | Institution, service, sender, method, amount, links, phones, interaction/receipt flags and screenshot text retained |
| QR and barcode decoding | qr {payloads}; merged claims.urls | Inert timeline details, per-URL findings | Fully integrated | Live QR/OCR check passed; replay retains decoded text |
| Validated manipulation quotes | manipulation {tactics} | Localized findings and source-specific Unicode highlights | Fully integrated | Uses quote/start/end/source and localized label/explanation |
| Conditional service or sender clarification | clarification_needed; POST /api/investigations/{id}/clarify | Candidates and free answer | Fully integrated | Live clarification and rerun verified; server selects which field to amend |
| Bounded evidence review | review; result.review | Timeline and technical drawer | Fully integrated | Added round/enough; preserves reason, gaps, requests, searches and question |
| Institution/service lookup | lookup_institution, lookup_service | Findings, citations, service guide link | Fully integrated | Aliases and observed hosts support backend matching; candidate names support clarification |
| Rules, payment channels, sender identities, advisories | lookup_procedure, verify_channel, check_sender_identity, match_advisories | Guide, reasons, evidence and technical drawer | Fully integrated | Added structured claim/conditions/amount, channel/purpose/destination/scope, review/activation and exact sender fields |
| Domain/lookalike signals | verify_domain, detect_lookalike | Per-URL findings and technical drawer | Fully integrated | Flags, registered domain, scheme, imitation technique/domain and caveats retained |
| Web Risk | check_web_risk | Threat status/types and unavailable state | Backend blocked | Key is empty; live lookup cannot be claimed |
| Freshness and provenance | check_freshness; evidence references | Evidence and citations | Fully integrated | Source IDs, publisher, review/date, retrieval flag and freshness used; age derives from date, max-age is operational configuration |
| Rule outcomes and disclosures | verdict; result.verdict | Outcome, severities, limitations and next actions | Fully integrated | high_risk/unverified/consistent; internal checks duplicate tool results, similarity score is not verdict confidence |
| Explanation and provider failures | explanation; notice; error | Explanation, source and safe failure categories | Fully integrated | Corrected generated-result language; template English retained; fallback remains disclosed |
| Completion envelope | done; status | Authoritative result read | Fully integrated | done.result duplicates result endpoint; status finalizes the current run |
| Follow-up helper | POST /api/investigations/{id}/follow-up | Question/answer drawer and retry | Fully integrated | Live 200 verified; removed invented English metadata because response contains answer only |
| Local findings PDF | Client-side export, no API endpoint | Results export dialog | Fully integrated | Sensitive appendices opt-in; only retained PNGs with applied redactions. Browser font shaping preserves English/Sinhala/Tamil in image-based A4 pages. No upload, application persistence or new dependency. PDF text is not selectable or screen-reader tagged. |
| Report drafting | POST /api/report-draft | Editable subject/body, recipients/note, copy/share | Fully integrated | Both live drafts returned 200; delivery remains a citizen action |
| Service registry | GET /api/services, /api/services/{id} | Search/institution filter and detail page | Fully integrated | Name, institution, coverage, review, reference, rules, channels, advisories and evidence connected |
| Emergency guidance | GET /api/guidance?scenario=… | Five recovery scenarios | Backend blocked | All bundled guidance awaits review; approved contacts supported and pending contacts excluded |
| Approved scam intelligence | GET /api/campaigns; check_active_campaigns | Alerts, localized details, result matches | Backend blocked | No approved campaigns; positive mapping regression-tested; backend suppresses radar_idle |
| Radar background workflow | prefilter, radar_agent, validate, approval, publish | Approved outputs and existing restricted review | Fully integrated | Backend-owned anonymization, threshold/window, validation and human approval; no fabricated progress |
| Availability | GET /api/health | On-demand methodology section | Fully integrated | Key-set and fallback booleans only; configuration does not guarantee provider uptime |
| Administrative review | GET /api/admin/campaigns; POST approve/reject | Separate reviewer entry on port 5174 | Fully integrated | Contracts below; new administrative work deferred; live access blocked by missing admin configuration |
| Diagnostics | /dev, /docs, /docs/oauth2-redirect, /redoc, /openapi.json | Developer tooling | Intentionally excluded | Conditional playground and generated API docs have no citizen workflow |
| Safety internals and redundant fields | prompts, contains_instructions_to_ai, raw extractor tactics, dev_mode, verdict.checks | Rule reasons and disclosures | Intentionally excluded | No separate action; unvalidated quotes excluded, developer/provider internals remain private |
| Unsupported additions | No contract | Limitations and reopen-by-ID | Backend blocked | Durable history, cancellation, original recovery, calibrated confidence need backend contracts |

No confirmed Missing or Partially integrated citizen-facing gap remains from this audit. Fully integrated describes frontend coverage; runtime/content blockers are stated separately.

## Request and response inventory

- Investigate multipart fields are text (optional, 5,000 code points), image (optional, PNG/JPEG/WebP, 5 MiB), mode (fast default or agent), service_hint (300), citizen_note (1,000). At least text or image is required. Query wait defaults false. HTTP 202 returns id, status, events_url, result_url and nullable result.
- State returns id/status/run and nullable error/clarification/result. SSE has seq/run/type. step adds step/status/mode?/parallel?; qr adds payloads; claims adds claims; manipulation adds tactics; review adds round/enough/reason/gaps?/requests?; notice/error add message and optional step; clarification_needed adds field/question/candidates; verdict adds verdict; explanation adds text/source; done adds result; status adds status. Fifteen-second keepalive comments are invisible to EventSource listeners.
- Clarify JSON answer is 1–300 characters, optional wait=false; it returns the creation envelope and starts a new run with the same ID. Follow-up accepts question (1–1,000) and returns answer. Report accepts investigation_id and returns recipients[{name,contact}], subject, body and note.
- Service summary fields are id/name/institution{id,name}/coverage/reference_url/review_status. Detail adds procedure{procedures,fees,contradictions,unresolved}, channels, advisories and evidence. Rules expose claim/conditions/amount_lkr/review_status/enabled/evidence; channels expose kind/purpose/destination/scope/evidence; advisories expose summary/evidence. Record IDs link data internally.
- Guidance scenario accepts already_paid, financial_or_social_media_scam, urgent_cyber_incident, suspicious_govpay_message or unsolicited_link. Empty returns all, already covered by scenario navigation. Unknown returns 400. Tool envelope items contain id/scenario/action/url/phone/email/review_status/evidence.
- Public campaigns contain id/title/report_count/service_id/tactics/indicators{hosts,phones,senders}/warning{en,si,ta}/first_reported/approved_at. Health exposes status, key-set booleans, model names, fallback, development-record/data-found/Radar/admin flags; operational fields are excluded from citizen UI.
- Errors cover 401/403 access, 404 missing/evicted, 409 state conflict, 413 size, 415 image type, 422 validation, 429 rate limits and 503 unavailable. Creation, clarification and follow-up are rate-limited. Investigations are single-process memory records capped at 200.

## Administrative API inventory

| Endpoint | Exact contract | Existing coverage and disposition |
| --- | --- | --- |
| GET /api/admin/campaigns | Optional status pending, approved or rejected; omission returns all | Existing three status tabs cover all records; combined view intentionally excluded |
| POST /api/admin/campaigns/{campaign_id}/approve | Optional JSON {note}, default empty, max 300 | Existing review acknowledgement and confirmation; no new implementation |
| POST /api/admin/campaigns/{campaign_id}/reject | Same optional body | Existing review and confirmation; no new implementation |

All require X-Admin-Token equal to ADMIN_TOKEN. Unconfigured returns 503, invalid/missing token 401. Decisions return 404 for missing campaign or 409 for already-reviewed campaign. Response extends the public campaign with status/reason/review_note/cases[{id,reported,outcome,summary}]. Decisions resume the paused Radar workflow. Token stays in component memory and is backend-validated in a compact access dialog. The lightweight reviewer portal now runs separately on port 5174. Reviewer identities, revocation and authentication infrastructure remain outside scope.

## Backend developer handoff

- Investigation IDs allow access to retained results, events and follow-up actions without per-citizen authentication. Durable personal history would require authenticated ownership, persistent storage, retention and deletion controls, and a scoped listing endpoint. CORS governs browser origins only.
- The reviewer API uses a shared token. Individual revocation and attribution would require reviewer identities and authorization on the server. Some backend failure events include raw provider exception text. The UI suppresses those details. The API should sanitize them before transmission.
- The development proxy serves same-origin API requests. Separate production origins need an explicit backend CORS allowlist. The backend default allows `http://localhost:5173`. Disable development surfaces and select reviewed records for a public deployment.
- Server cancellation, original-attachment recovery, scenario-only report drafting and calibrated verdict confidence each require a separate backend contract if introduced. No UI control implies that these features are available. Registry and general explanation translations also require additional reviewed content or a language-aware response contract.

## Files changed in the integration pass

All paths below are relative to `frontend/`. The existing redesign also has working-tree edits from the preceding pass.

| Area | Files |
| --- | --- |
| API and domain | `src/api/contract.ts`, `http.ts`, `investigation.ts`, `registry.ts`, `transport.ts` in the same directory, plus `src/domain/models.ts` and `src/domain/safety.ts` |
| Investigation and evidence | `src/pages/Investigation.tsx`, `src/features/investigation/Results.tsx`, `highlights.ts`, `reducer.ts` and `src/components/common.tsx` |
| Registry, alerts and availability | `src/pages/Services.tsx`, `src/pages/Alerts.tsx`, `src/pages/Info.tsx` |
| Appearance and translations | `index.html`, `public/theme.js`, `src/app/App.tsx`, `src/styles/tokens.css`, `home.css` and `civic.css` in the same directory, plus the English, Sinhala and Tamil files in `src/i18n/locales/` |
| Tests and documentation | `tests/backend-contract.test.mjs`, `docs/backend-integration.md`, `docs/design-system.md` |

## Live integration audit, 6 December 2026

- Normal startup reads `Backend/.env`. The supplied credential file is `Backend/env`, and the parent process has no Gemini key. Runtime inspection therefore reports Gemini unconfigured. This filename also falls outside the backend's existing secret-file ignore rules. The backend teammate should provision the environment through the expected ignored file or server environment, and protect the supplied credential file.
- Expected secrets are `GOOGLE_API_KEY` and `WEB_RISK_API_KEY`. The supplied Gemini key passed direct text and image calls on both configured models, `gemini-2.5-flash` and `gemini-3.5-flash-lite`. The supplied Web Risk value is empty. No live Web Risk lookup can be validated with that configuration.
- Tests loaded the supplied file explicitly into an isolated backend process. Basic fallback stayed disabled. Quick and detailed text investigations completed with `explanation_source=gemini`, and follow-up returned HTTP 200. Quick reported parallel execution and detailed reported agent-led execution. A browser investigation uploaded a redacted PNG with image-only input in detailed mode, completed with a Gemini explanation and confirmed screenshot transcription. Reload restored the extracted summary and transcription, with no progress entries left running.
- All eight bundled services and all five guidance records are pending review. The frontend correctly excludes pending reporting destinations. Human review and evidence verification are backend/content-owner work. There are no approved campaigns. The backend returns `radar_idle` and filters that result out of ordinary investigation events.
- The frontend now settles interrupted progress at terminal status without marking incomplete tasks successful. It classifies provider failures into credential, quota, model, network and general failure messages without rendering raw exceptions.
- Original text and image are retained only in current browser memory. The backend exposes extracted summaries and screenshot transcription, but has no original-input retrieval endpoint. After reload, the UI explains the limitation and shows the extracted summary and transcription when available. Original-input recovery requires an explicit retention and access-control contract from the backend teammate.
- Existing endpoint coverage includes multipart intake, SSE replay, clarification, follow-up, report drafts, registry details, emergency guidance, campaigns and restricted reviews. Durable history and calibrated verdict confidence remain unsupported. Provider-language metadata for follow-up responses and an explicit server heartbeat would improve future integration reliability.

Only frontend integration, diagnostic translations, regressions and this handoff document were edited during this audit. The isolated probes used synthetic citizen content and never wrote credentials or changes into the backend.
Audit edits are in `src/api/investigation.ts`, `src/domain/models.ts`, `src/features/investigation/reducer.ts`, `src/pages/Investigation.tsx`, `src/app/App.tsx`, the three files in `src/i18n/locales/`, `tests/backend-contract.test.mjs` and this document.

## Final runtime verification

The current configured file is now `Backend/.env`, which is ignored by Git. The earlier filename problem is historical. The final audit captured all fourteen API operations from the running OpenAPI schema and confirmed the conditional `/dev` route from source. No unexpected Git hooks or configuration syntax were found.

With the configured key and basic fallback disabled, quick combined text/image intake decoded a QR URL, produced screenshot transcription, ran parallel checks and completed with a Gemini explanation. Detailed mode requested clarification, accepted an answer, reran and completed with a Gemini explanation. Both report drafts and the follow-up returned HTTP 200. All five guidance scenarios returned the existing pending record. Public campaigns returned an empty list; the restricted queue returned 503 because admin credentials are unconfigured. Positive campaign mapping and provider-error paths use explicit regression fixtures, not published records.

The browser verified the new context control and prior-interaction note composition with intercepted creation, then loaded the real retained investigation to verify structured tool details, QR replay, inert URLs and settled terminal progress. This avoids an extra paid duplicate investigation. The prior audit already validated browser redaction and image-only upload against live Gemini.

Final-pass frontend edits cover the shared composer, investigation adapter and domain models, HTTP follow-up mapping, timeline and technical-result rendering, three translation files, contract regressions and this coverage matrix. No administrative implementation was added. Remaining backend blockers are Web Risk credentials, content review, approved campaigns, durable authenticated history/original recovery, server cancellation, confidence calibration and explicit heartbeat/language metadata contracts.

## Separate Radar reviewer entry

`vite.reviewer.config.ts` selects `src/reviewer/main.tsx`, reuses shared fonts/tokens/dialogs, and serves port 5174 with an independent dependency cache. The citizen entry retains port 5173 and no longer exposes the former `/admin` route. Both builds use the unchanged review API.

Access validation retrieves all campaign records once. Overview counts and status queues derive from those records. Decisions apply the canonical returned campaign to local state. Refresh reloads server state. Unauthorized responses clear credentials and records. A 409 refreshes the queue. Supporting evidence is the anonymized case data supplied by the backend, with no invented official citations. Publication remains an explicit confirmed backend decision.

Reviewer validation used an isolated backend copy with an in-memory store, generated test-only token and two synthetic campaign proposals. Browser checks on ports 5173/5174 verified backend token rejection/validation, supporting reports, duplicate-submit protection, confirmation cancellation, approval visible through the actual public campaign endpoint and citizen alerts page, rejection remaining unpublished, empty queues, 401/503 recovery, reload clearing access, and English/Sinhala/Tamil mobile layouts. No test campaigns or credentials were written to the real backend. The current backend environment has no ADMIN_TOKEN, so reviewer access requires that existing server setting to be provisioned.
