# Connecting the backend

1. Obtain the actual API specification, sample success/error payloads and test registry. Compare them with the provisional contract. Update schema validation, adapters and workflow together for behavioural changes.
2. Confirm session creation and restoration with a temporary HttpOnly, Secure cookie. Enforce ownership on every investigation, clarification, event, draft and follow-up request. Deny unauthorised access regardless of knowledge of an ID.
3. Agree the CSRF strategy. The custom request header allows a server-enforced custom-header defense with strict origin checks. Its presence alone offers no guarantee. Configure credentialed CORS for approved origins only, explicit accepted headers, SameSite policy and CSRF tokens if required by the deployment.
4. Enforce size/type/decoded image checks, quotas, rate limits and abuse controls server-side. Set retention, cache, audit and logging policy before processing citizen data. Keep submitted content and secrets out of logs. Supply HTTPS and security headers at the hosting layer.
5. Keep extraction, Web Risk, tool selection, lookalike evaluation, advisory matching, evidence reconciliation and final verdict rules on the server. Treat untrusted text, images and tool responses as data. Isolate tool permissions and defend against prompt injection.
6. Validate every evidence reference and approved destination using the reviewed registry. Distinguish institution ownership from service-specific authorisation. Return unknowns and limitations explicitly. Provide approved, local recovery procedures and reporting destinations before enabling live guidance.
7. Return language metadata on all prose. Validate English, Sinhala, Tamil and code-mixed sessions using genuine backend test fixtures. Agree how to handle unsupported preferred languages.
8. Set VITE_API_MODE=real and the reviewed backend origin. Enable SSE only after confirming replay cursors, event IDs, proxy buffering and terminal handling. Verify disconnects, session expiry, concurrent access and clarification retries using the real service.

The demo sends no messages or reports externally. Report drafts should be privacy-minimised by the service before reaching the client. The client masks common identifiers, presents an editable preview and requires a user gesture to copy or share.

General bank-contact and account-protection precautions are distinct from the Sri Lankan registry. Background reference for the general precautions: [FTC, What To Do if You Were Scammed](https://consumer.ftc.gov/articles/what-do-if-you-were-scammed). No US reporting contacts are presented as Sri Lankan destinations.
