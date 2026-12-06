# Requirements traceability

Status describes frontend ownership. **Implemented** means browser behaviour exists. **Presentation and adapter** means the UI consumes and displays structured data, through the live adapter or the selected demo transport.

| Priority | ID   | Requirement                          | Frontend delivery                                                                                          |
| -------- | ---- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| P1       | FR01 | Text, screenshot and URL             | Implemented with a unified multipart composer, local redaction, validation and bounded requests                                 |
| P1       | FR02 | Multilingual and code-mixed input    | Implemented with Unicode-preserving input and three interface languages                                  |
| P1       | FR03 | Preview and redaction                | Implemented with pointer and keyboard rectangles, undo/reset and flattened export                          |
| P1       | FR08 | Multimodal extraction                | Presentation and adapter for extracted claims. OCR and extraction are backend-owned                        |
| P1       | FR09 | Urgency and sensitive-data detection | Presentation and adapter for explicit extracted values and limitations                                     |
| P1       | FR10 | Semantic comparison                  | Presentation and adapter for related claims, findings and supporting evidence                              |
| P1       | FR11 | Validated structured outputs         | Implemented runtime response checks, required terminal result and controlled enums                         |
| P1       | FR12 | Adaptive tools                       | Presentation and adapter for observed event selection and skipped/unavailable states                       |
| P1       | FR14 | Institution and service              | Presentation and adapter for lookup findings and coverage                                                  |
| P1       | FR15 | Domain and channel                   | Presentation and adapter with separate hostname match and service-specific channel checks                  |
| P1       | FR16 | Procedure verification               | Presentation and adapter for source-backed procedure findings                                              |
| P1       | FR17 | Web Risk                             | Presentation and adapter for supplied threat results and availability. No live lookup in demo              |
| P1       | FR19 | Freshness/conflicts                  | Presentation and adapter with missing, conflicting and stale examples                                      |
| P1       | FR20 | Controlled verdict                   | Implemented display of exactly three outcomes, backend selection in real mode                              |
| P1       | FR21 | Multiple URLs                        | Implemented independent inert URL records and evidence IDs                                                 |
| P1       | FR22 | Lookalikes                           | Presentation and adapter for hostname indicators                                                           |
| P1       | FR23 | Citations                            | Implemented provenance, publisher, dates, version, approval and reviewed-link gate                         |
| P1       | FR24 | Service/payment guidance             | Implemented guide and next-step presentation. Approved official records await backend                      |
| P1       | FR25 | Multilingual explanations            | Implemented three draft UI catalogs, locale selection, language request and returned-language disclosure   |
| P1       | FR26 | Limitations                          | Implemented per-finding, verdict, coverage and methodology limitations                                     |
| P1       | FR27 | Already paid/clicked                 | Implemented five emergency scenarios independent of investigation state                                    |
| P1       | FR32 | Institution/service/channel registry | Read-only presentation and adapter. Registry ownership remains on server                                   |
| P1       | FR33 | Procedures and sources               | Read-only presentation and adapter. Source management remains on server                                    |
| P1       | FR34 | Evidence approval/version history    | Presentation of returned approval, review date and version. Approval workflow and history remain on server |
| P2       | FR04 | Corrections and smart questions      | Implemented optional clarification, editable claimed field and unknown answer                              |
| P2       | FR13 | Investigation timeline               | Implemented stable event IDs, bounded SSE reconnect/polling, cleanup and local waiting control             |
| P2       | FR18 | Scam advisories                      | Presentation and adapter for advisory findings, directory records and unavailable checks                   |
| P2       | FR28 | Report/warning drafts                | Implemented editable drafts, identifier masking, explicit copy and conditional native share                |
| P2       | FR29 | Directory                            | Implemented search/filter, empty/loading/error states, coverage and details                                |
| P2       | FR30 | Follow-up                            | Implemented temporary questions, suggested prompts, retry, referenced answers and stable verdict           |

QR payloads from the backend render as inert text. The restricted campaign review queue supports approval and rejection. See [backlog](backlog.md) for deferred work.

## Verification scope

Run `npm run test:contract` for the frontend request/response regressions. The refinement was also exercised against the FastAPI backend in no-AI fallback mode. Browser checks covered local redaction, clarification, reports, interrupted streams, campaign review, keyboard dismissal and translated layouts from 320 to 1440 pixels. Campaign review mutations used isolated fixtures.

Approved government coverage, native-speaker sign-off and a formal accessibility audit remain deployment dependencies.
