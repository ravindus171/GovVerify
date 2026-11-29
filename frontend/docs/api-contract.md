# Provisional API contract

No backend code, OpenAPI file or existing frontend was present in the supplied workspace. This document describes what the adapter actually calls. Confirm every path and payload before connecting a live service.

## Transport

The configured base URL is followed by the paths below. JSON uses UTF-8 and Accept: application/json. All requests include credentials and disable HTTP caching. JSON mutations send Content-Type: application/json. All mutations send X-GovVerify-Request: 1. Image submissions use browser-generated multipart boundaries. A 15-second timeout and caller abort signal apply to HTTP requests. POST requests have no automatic retries.

| Method and path | Input | Successful response |
| --- | --- | --- |
| POST /api/investigate | JSON kind=text or url, content, preferred_language. For images, multipart kind=image, preferred_language, image named reviewed.png | Session envelope |
| POST /api/investigations/{id}/clarify | question_id, answer (string or null), corrections object and preferred_language | Session envelope |
| GET /api/investigations/{id}/events?after={revision} | Optional revision cursor, credentialed SSE | Default message events with JSON session envelopes |
| GET /api/investigations/{id}/result | Session cookie | Session envelope including pending work or terminal result |
| POST /api/investigations/{id}/follow-up | question, preferred_language | text, references[], language |
| POST /api/report-draft | investigation_id, kind=report or family, preferred_language | text, language |
| GET /api/services | Accept-Language | Object with services[] |
| GET /api/services/{id} | Accept-Language | Service record |
| GET /api/guidance?scenario={scenario} | Accept-Language, paid/clicked/personal/bank/received | scenario, steps[], sources[], language |
| GET /api/health | None | status=ok or degraded |

## Response shapes

The executable field definitions are in `src/domain/models.ts`. The HTTP layer validates replies and unwraps transport envelopes. Internal inputs use `value` or `file`. The request mapper emits `content` or multipart image plus `preferred_language`. The provisional response body uses camelCase properties under the envelope.

A session envelope has a single `session` object. Its required fields are id, revision, status, language, claims, question, events, result and capabilities. For example:

```json
{
  "session": {
    "id": "example-session",
    "revision": 0,
    "status": "extracting",
    "language": "en",
    "claims": null,
    "question": null,
    "events": [],
    "result": null,
    "capabilities": { "clarify": true, "followUp": true, "draft": true }
  }
}
```

Session IDs are opaque path-safe strings up to 128 characters. The backend must authorise every access. Revisions increase within a session. Events have stable id, tool, status and public detail. Tool statuses are pending, running, done, toolError, unavailable or skipped. Failed tool activity is independent of overall session failure.

Lifecycle values are submitting, extracting, clarification, investigating, completed, partial, failed, cancelled and expired. Clarification includes a question id and prompt. Completed and partial include a result. Terminal values stop the subscription. The frontend can also stop waiting locally. There is no cancellation POST. The receiver ignores outdated snapshots and repeated event IDs. SSE allows two delayed reconnects using the latest revision, with a 90-second total wait. Polling waits 1.5 seconds between requests for up to 40 reads. The user may resume after timeout.

Results contain verdict, explanation, findings[], urls[], evidence[], limitations[], actions[] and a nullable serviceId. Verdict is exactly high_risk, unverified or consistent. Findings carry id, group, title, explanation, claim, status, evidence IDs and limitations. URL records preserve original, hostname, domain, channel, lookalike, a threat result and evidence IDs. Unknown verdict values and malformed replies surface a response error.

Each evidence item carries id, title, publisher, sourceUrl, excerpt, published, reviewed, freshness, version, approval and related finding IDs. Unknown dates and versions use null. Freshness values are current, stale, missing or conflicting. Approval is approved, unreviewed or synthetic. Only independently reviewed registry records may carry approved. Generated answers must reference evidence IDs only.

Service records include institution, category, coverage, description, requirements, procedure steps, authorised channels with source IDs, fees, advisories, limitations, evidence and language. Empty lists and null fields are rendered explicitly. Language values are en, si and ta. Preferred output language is a request. Each response declares the language actually used.

## Failure and session conventions

The adapter maps HTTP 410 to expiry, 404 to missing record, 501 to unavailable capability and other failures to a safe service error. It does not display server error bodies. Agree an error envelope such as {code, request_id} before exposing more granular failures. Cookie transport assumes HTTPS and server-side session isolation. A CSRF token exchange, SSE encoding, origin policy, upload limits, record approval rules, restoration semantics, expiry periods and cancellation support remain to be agreed. No secrets or original submitted content belong in a URL.
