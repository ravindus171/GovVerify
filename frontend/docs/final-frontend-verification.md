# Final frontend refinement and verification

This is the earlier refinement snapshot. See [live integration verification](live-integration-verification.md) for the subsequent connectivity corrections, 25-test validation and authorised synthetic Radar run.

## Scope and changes

The existing citizen and reviewer development servers were reused. Backend files, credentials, configuration and operational campaigns were not edited. The proposed dark palette and theme control were removed at the user's request.

| Area | Refinement and observed verification |
| --- | --- |
| Home | Retained the working verification entry point, process, warning-sign example, Radar and resources. Inspected desktop and translated layouts. |
| Verify | Preserved input, optional context, mode and privacy flows. Tested long URL/Sinhala/Tamil input, empty validation, privacy dialog, keyboard navigation and screenshot editing. |
| Investigation results | Preserved the result hierarchy; corrected section heading levels and added honest empty-action/limitation text. Retained backend findings without filtering. |
| Technical and PDF dialogs | Inspected narrow-screen scrolling, PDF privacy defaults, disabled screenshot inclusion after reload, Escape and focus return. Fixed the browser default maximum width that prevented a mobile drawer filling the screen. |
| Screenshot editor | Tested keyboard rectangle bounds, applying a rectangle and removing an image using a project asset without submitting the image. Added focus return when attachment controls are replaced. A follow-up file-picker attempt stalled, so the new focus-return behavior remains unverified in the browser. |
| Emergency Help | Put reviewed guidance and contacts before general precautions, removed duplicated contact actions, and added an empty state. Replaced tall mobile choice tiles with a native selector while keeping desktop choices. |
| Services | Kept backend coverage and review states distinct. Preserved structured channel purpose/scope and introduced translated channel labels. |
| Alerts | Resolved service labels from registry records; kept raw indicators in a disclosure. Current public campaign list is empty. |
| Reviewer | Checked locked state and access dialog in three languages and at all seven widths. Read-only authenticated campaign and demo status requests returned 200 with empty stores. No campaign mutations or demo operations were performed. |
| About and supporting routes | Inspected article navigation, headings, methodology lists, privacy/terms sections and not-found layout. Removed duplicate list-marker styling. |
| Shared CSS | Consolidated repeated overlay/drawer/action rules, removed a redundant mobile navigation border and repeated header rule, and scoped background scroll locking to open modal dialogs with stable scrollbar space. Existing reduced-motion handling remains. |

## Browser coverage

- Citizen routes `/`, `/verify`, `/alerts`, `/services`, `/services/traffic`, `/emergency`, `/about`, and a not-found route were measured at 320, 375, 390, 768, 1024, 1440 and 1920px in English, Sinhala and Tamil: 168 completed measurements, with no document overflow or header overlap detected.
- Reviewer locked state was measured at the same widths and languages: 21 completed measurements, with no document overflow detected.
- The final recovery layout was rechecked in all 21 language/width combinations. The retained live result was rechecked at all seven widths. These short checks completed; an attempted repeat of the entire matrix timed out and is not counted as completed evidence.
- Screenshots covered the home, narrow verification form, translated recovery choices, article layout, reviewer access dialog, privacy dialog, technical drawer and screenshot editor.
- Privacy and technical dialogs returned focus to their triggers on Escape. Mobile navigation closed with Escape and focused its menu button. Long input and modal content did not produce horizontal overflow in the tested states.
- A DOM-based text contrast sample on the About page found no failures among the sampled visible text/link elements. This is not a comprehensive contrast or assistive-technology certification. Reduced motion was source-reviewed, not OS-emulation tested.

## Reproduced backend relevance issue

The earlier retained investigation expired. A fresh live reproduction used exactly this multipart request, captured at the frontend HTTP adapter:

```json
{"text":"Hello. This is a connectivity test only. There is no government claim or payment request.","mode":"fast","language":"en"}
```

There was no service hint, image or citizen note. Investigation `daeee66841694468` completed. Its raw backend result included:

- Empty `claims.service_query` and `claims.institution_claimed`, and `needs_clarification: true`.
- A `lookup_service` result with `status: matched` and `service.id: govpay_general`.
- A traffic-related `scam_advisory` warning and blocking `channel_not_listed` finding.
- `contains_instructions_to_ai: true`, despite the benign input.
- Zero review rounds and no clarification question in the final review record.

The current frontend mapper returned the same service ID and the same finding messages. The adapter did not add a service hint, and the mapper did not invent the service or warnings. A regression test now ensures that backend findings are preserved even when extracted service claims are empty.

The backend path `agents/workflow.py:to_pipeline_claims` falls back from empty service/institution fields to the summary. `tools/lookup.py:lookup_service` applies `token_set_ratio` and phrase aliases without accounting for negation. This permits summary words such as “government” and “payment” to identify a service even when they occur in a denial. The observed prompt-instruction flag is a separate extractor-quality issue.

Recommended backend follow-up: treat absent government/service claims as unresolved rather than force a service match from generic or negated summary words; review clarification routing and the false-positive instruction flag. These changes were not implemented. Frontend filtering would conceal backend behavior and was deliberately avoided.

## Regression and limits

The original 21 contract tests remain, with two additional regressions for preservation of backend findings and structured registry channel purpose/scope. Lint, typecheck, all 23 contract tests, the citizen production build and the reviewer production build passed. The builds retain the existing Zod annotation warnings and the citizen PDF module's static/dynamic import warning.

The configured Web Risk key is absent, so real threat-intelligence success cannot be verified. Generated explanation/follow-up language metadata and structured provider failure categories remain unavailable in the API. Native-speaker translation review, full screen-reader testing, real reconnect under network loss, populated campaign views and authenticated reviewer mutations remain unverified. No live data was seeded or reset to manufacture those states.
