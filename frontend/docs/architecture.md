# Architecture

React Router owns the public, investigation, restricted review and recovery routes. The shell loads investigation, directory and information pages on demand. The home page, local fonts and brand artwork ship with the app. Navigation, dialogs and form controls are usable without a citizen account.

## Input

Home and the dedicated verification route share one composer for text, URLs and one attachment. Changing a value clears the selected synthetic label. Exact text or URL matches to the predefined fixtures can still be demonstrated by submitting them directly. Arbitrary input never inherits the previously selected verdict. An in-flight request guard prevents duplicate creation. Validation failures leave the input editable. The HTTP adapter sends reviewed content only after an explicit submission.

The image editor checks declared type, signature, byte limit, actual browser decoding and a 24-megapixel pixel-count limit. Temporary decode URLs are revoked. Pointer coordinates use the current canvas bounding box and normalised values. The keyboard alternative accepts percentage rectangles. The renderer floors the top-left and rounds the far edges outward, paints opaque pixels, and re-encodes the composed canvas to PNG. Only that PNG enters the session or the multipart request. The original decoded image is needed while undo remains possible and is released with the editor.

The public sample action is controlled by `VITE_ENABLE_EXAMPLES` independently of API mode. Setting the flag to false hides the sample action. The competition build deliberately enables it. A replacement dialog checks text, URL and image editor state before loading the sample. The development scenario route carries a fixture ID and format in navigation state, never citizen input. Production omits this route.

## Investigation ownership

`src/domain` contains shared models and safety functions. `src/api/contract.ts` is the feature-facing interface. The HTTP adapter validates FastAPI payloads and maps named SSE events to snapshots. `mock.ts` owns a single temporary demonstration session. Fixture IDs select predetermined outcomes independently of citizen content. The fixtures form no official registry.

A reducer accepts newer snapshots for the active investigation, checks lifecycle progression and merges events by ID. Terminal snapshots stop polling or streaming. Network errors, backend failure, partial results and unresolved evidence have separate presentations. Requests and subscriptions are aborted on unmount. Stop waiting aborts the local subscription. A later resume reads the latest snapshot.

The React session context keeps reviewed input and a current snapshot in memory. The service directory and emergency guidance can be visited during an investigation. A return link restores that workspace. Starting over releases the current demo record and submitted context. Refreshing loses mock state. Connected restoration depends on server access checks. Follow-up conversations and editable drafts live within their workspace components.

## Content boundaries

React text rendering keeps submitted URLs, findings and conversational prose inert. Only approved registry evidence passes the HTTP/HTTPS link guard. Demo sources stay inert. Browser storage holds one locale key. All other session material is temporary. The language selector translates interface labels and selects available multilingual campaign warnings. Registry and investigation text retains the returned wording.

Deterministic simulated activity is labelled on screen. Backend decisions, evidence approval and intelligence lookups are server responsibilities.
