# GovVerify research draft — 2026-11-28
Not approved for citizen-facing verification. Covers all 19 roadmap categories in the coverage manifest, but actual source collection is incomplete. Indexed text is not a successful direct fetch. No exhaustive crawl was performed. All public factual records require human review; rules are disabled. Observed hosts are not blanket allowlists. Absence is not a contradiction. No personal records or secrets.

Each JSON file is a UTF-8 array. IDs are unique within their collection. evidence_ids link to evidence_sources.id; institution_id and service_id link to their corresponding collections. Amounts are LKR; null means unspecified. Review status pending means do not use in production. last_verified_at is null until a reviewer checks the original source. Source summaries are paraphrases, not raw snapshots. Directory-only channels are discovery references only.

Run `python validate.py` for structural checks, then agree schema with backend teammate. Commit this draft to a review branch, not a production registry. Recheck all indexed-only sources, fill coverage gaps, review translations, confirm fees and temporary notices before enabling rules.


## File inventory

The package contains 16 files: 11 JSON files, 2 synthetic image fixtures, 2 README files and 1 Python validation script. The coverage manifest is metadata rather than a government reference dataset. Counts below describe the current package, not exhaustive national coverage.

| File (relative to package root) | Records | Contents and purpose |
| --- | ---: | --- |
| `data/institutions.json` | 11 | Institution names, aliases, observed hosts and evidence references; institution lookup and domain comparison. |
| `data/services.json` | 8 | Service names, responsible institutions, reference URLs and coverage status; service lookup. |
| `data/authorised_channels.json` | 8 | Candidate service-specific channels, destinations, purposes and scope; channel verification after approval. |
| `data/procedure_rules.json` | 12 | Procedure and payment claims, conditions, available amounts in LKR and evidence links; disabled until approved. |
| `data/evidence_sources.json` | 22 | Source URLs, publishers, paraphrased summaries, access method, retrieval and verification dates; provenance and freshness checks. |
| `data/scam_advisories.json` | 2 | Scam warning summaries, affected services and supporting evidence; advisory matching. |
| `data/guidance.json` | 5 | Scenario-specific assistance, reporting actions and source links; citizen guidance after review. |
| `data/sender_identities.json` | 1 | Documented SMS purpose; exact sender ID is unavailable, so this is not a sender allowlist. |
| `data/translations.json` | 2 | Draft English, Sinhala and Tamil terminology; requires language review. |
| `data/test_cases.json` | 21 | Synthetic investigation inputs and expected checks/outcomes; testing only. |
| `data/coverage.json` | 19 | Status and location of each roadmap dataset category (DS01–DS19); identifies gaps, runtime sources and exclusions. |
| `fixtures/synthetic_message.png` | — | Synthetic screenshot for multimodal testing. |
| `fixtures/synthetic_qr.png` | — | Synthetic QR image for QR investigation testing. |
| `data/validate.py` | — | Checks JSON arrays, unique IDs, cross-file references, disabled unapproved rules, fixture paths and coverage IDs. |
| `README.md` | — | Package overview, integration guidance and limitations. |
| `data/README.md` | — | Data conventions, review workflow and this inventory. |

### Service scope

Traffic spot fines, general GovPay payments, police clearance certificates, passport applications, vehicle revenue licence renewal, municipal payments, water bill payments and CEB electricity bill payments. Coverage differs by service; directory-only records do not establish authorised payment procedures.

### Relationship example

`institutions.id` <- `services.institution_id`; `services.id` <- `authorised_channels.service_id` / `procedure_rules.service_id`; `evidence_sources.id` <- `evidence_ids`. Resolve these references before returning evidence to the agent. An observed domain, a pending record or a missing rule is not proof of authenticity or fraud. Keep synthetic fixtures separate from the reference registry.
