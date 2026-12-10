# Final stabilisation notes

> Historical notes: reviewer authentication is now described in `FIREBASE_REVIEWER_SETUP.md`.

## Repeat reports and review

Radar now uses an ephemeral HMAC of the available client network context. Within the Radar window, cases with that same context and a normalized shared host or phone are stored once. Campaign thresholds and additions also count each available context once, including when reports reach a campaign through different indicators. Cases with different contexts remain separate, even when messages are identical. Sender or institution alone is not enough to collapse submissions. Contexts are not verified people: shared networks may undercount and different networks may overcount. Keys rotate on process restart; exact-message deduplication continues to use the existing source key. No address or HMAC secret is stored in Radar.

When a case joins an approved campaign, code changes its case list and derived report count only; proposal-supplied title, warning, service, tactics and indicators do not replace reviewed content. Review decisions are serialized with Radar analysis and a second decision on an already-reviewed proposal is rejected. Evidence can still change the count without reapproval. Do not describe this as a verified victim count.

## Translation review

The current approved synthetic electricity warning has Bengali characters embedded in its Sinhala text. All observed demo campaigns have nonempty en/si/ta fields, but completeness is not proof of accurate translations. The electricity warning needs correction and native Sinhala review before relying on it; no existing campaign record was changed. Reviewer responses now include `translation_review_flags`, and new proposals with a missing Sinhala/Tamil script or unexpected Indic script are rejected. These mechanical checks do not verify meaning; native-speaker review remains necessary for all three versions.

## Live Gemini checks

Using isolated in-memory Radar stores and synthetic inputs, the benign coffee message and an ambiguous payment request both had no service match and returned unverified with clarification. A traffic-fine bank-app request was extracted as `bank_or_fintech_app`; a traffic-fine card-entry link was extracted as `card_on_website` and returned high risk. The TC11 text did not name traffic; one run matched general GovPay and returned unverified, which does not establish a traffic-specific contradiction.

With a traffic clarification and a temporary approved test registry, a live rerun initially misclassified explicit website card entry as a bank app and returned consistent. A narrow source-text correction now recognizes explicit English instructions to enter card details on a page, except where a prohibition is present. A subsequent live rerun extracted `card_on_website` and returned high risk with a procedure contradiction. This is a targeted safeguard, not a guarantee for paraphrases or other languages. The test registry was synthetic and does not establish that operational reference records are approved or fresh.

## Configuration and deployment

`WEB_RISK_API_KEY` is empty in the current backend environment. A Gemini key does not enable Web Risk. Enable the Web Risk API for a billing-enabled Google Cloud project, create an appropriately restricted API key, and set `WEB_RISK_API_KEY` in Render; see [Google's setup](https://docs.cloud.google.com/web-risk/docs/detect-malicious-urls) and [Lookup API](https://docs.cloud.google.com/web-risk/docs/lookup-api). No live lookup was possible with the missing key. Errors and unconfigured checks remain unavailable, and no-match is not a guarantee of safety.

Run one Render process from `Backend` with `uvicorn app.main:app --host 0.0.0.0 --port $PORT`; set `CORS_ORIGINS` to the exact Vercel origins as a JSON list, `DEV_PAGE=false`, a long random `ADMIN_TOKEN`, and production evidence settings. `/api/health` provides readiness flags. SSE sends keepalives, supports replay, and disables proxy buffering; actual Render/Vercel timeout and cold-start behaviour should be checked in deployment. The JSON Radar stores need a persistent disk to survive redeploy or restart. Demo data is separate and must not be reset to restore live data.

The per-process limiter and reporter context depend on client address attribution. The default `TRUST_PROXY_HEADERS=false` may cause users behind a reverse proxy to share one context; enabling it is safe only when the trusted proxy supplies and sanitizes the forwarded address. Validate the actual Render proxy chain before enabling it. A shared address can still represent several citizens. Limits, locks, in-memory investigations, ephemeral reporter keys and JSON updates do not coordinate across multiple workers or instances. Investigation IDs are now 128-bit bearer capabilities; anyone with the URL can access the result, and sharing or logging URLs exposes it. Investigation memory is capped at 200 entries and may evict active work; restart loses it. Uploads have a 5 MB limit and signature checks, but not full image decoding/pixel validation. Reviewer token comparison and per-client failure limits exist; protect the token and avoid public access to reviewer credentials. Sanitization is best-effort, and images may contain sensitive information.
