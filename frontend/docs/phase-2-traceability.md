# Phase 2 backend-to-frontend traceability

Compared against backend commit `ae358ba3704c2d426a1058b947143d2b754d79ab`. “Implemented” describes contract handling, not a claim of completed live or visual testing.

This matrix records the Phase 2 checkpoint. Subsequent live/browser evidence, final refinements and remaining limitations are recorded in [final-frontend-verification.md](final-frontend-verification.md).

| Backend capability | Frontend status | Notes |
| --- | --- | --- |
| Quick and detailed investigation modes | Implemented | Both mode values and selected language are sent; the form explains the additional detailed investigation. |
| Evidence, reasons, disclosures and Web Risk | Partially implemented | Backend reasons and evidence are retained; no-match is not described as safe. Full visual and edge-case audit remains. |
| Enabled rules, reviewed service records and coverage | Partially implemented | Rule status is shown and coverage is no longer inferred from review alone. Full dataset and display audit remains. |
| Full-amount fee comparisons | Internal-only | Backend rule engine owns the comparison; frontend displays returned findings without independently comparing fees. |
| Guidance and report draft | Partially implemented | Reviewed guidance and backend draft are consumed; screenshot eligibility for PDF is gated. End-to-end reporting was not tested against a running backend. |
| Reviewer token, approval and rejection | Partially implemented | Minimum token length, in-memory token, confirmation and lockout feedback are present; live lockout behavior remains untested. |
| Campaign hide/unhide | Implemented | Reviewer confirmation and separate approval/visibility labels; live mutation remains untested. |
| Public synthetic campaigns | Implemented | Backend demo flag is preserved and surfaced in public alerts and reviewer views. |
| Demo status, seed and reset | Partially implemented | Reviewer-only controls, confirmation, progress polling and failure handling are present. Requires isolated configured backend to verify mutations. |
| SSE heartbeat, replay and cancellation | Partially implemented | Contract tests cover ping, transient error and cancellation; real network reconnection remains untested. |
| Explanation and follow-up language | Partially implemented | Requested language is forwarded; template output is identified. Generated output language is not inferred. |
| Generated output language metadata | Blocked | The result and follow-up contracts do not expose the actual output language. |
| Structured provider failure category | Blocked | Investigation failure state supplies a text error, not a structured failure code. |
| Browser-local submission data | Partially implemented | Original input and the reviewed screenshot remain in memory for the active session, display and optional PDF export. Full retention and privacy UX review remains. |

The UI cannot determine whether an unhidden demo campaign is public when demo publication is disabled, because the reviewer status response does not expose that configuration. Visibility is therefore described as “not hidden,” not as proof of publication.
