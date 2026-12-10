# GovVerify frontend

GovVerify checks communications claiming to come from Sri Lankan government services. Its React interface supports English, Sinhala and Tamil.

## Run locally

From `Backend`, install the locked Python dependencies with `uv sync --locked` and start `uv run uvicorn app.main:app --port 8000`. From `frontend`, run `npm ci --ignore-scripts` and `npm run dev`. Vite forwards local `/api` requests to port 8000. For a production build, serve the API on the same origin or configure `VITE_API_BASE_URL` and the backend’s permitted origins.

The default transport is live. For the fictional demonstration, use `npm run dev -- --mode competition` or `npm run build:demo`. The demo accepts predefined cases. Its development-only fixture chooser is at `/__dev/scenarios`. Set `VITE_ENABLE_EXAMPLES=false` to hide the composer’s sample action.

## Routes

| Route | Function |
| --- | --- |
| `/`, `/verify` | Unified composer, local screenshot redaction and optional check settings |
| `/investigation/:id` | Live events, clarification, verdict, evidence, follow-up and report drafting |
| `/alerts` | Approved campaign warnings, filters and details |
| `/services`, `/services/:id` | Registry, documented procedures and service context |
| `/emergency` | Five recovery scenarios and available reviewed contacts |
| `/about` | Methodology, independence, privacy, limitations and terms |

## Validation

Run `npm run lint`, `npm run typecheck`, `npm run test:contract`, `npm run build` and `npm run build:demo`. Production hosting must serve the application entry point for deep links and route API requests to FastAPI. Every `VITE_` setting is public.

See [backend integration](docs/backend-integration.md) for API behavior and deployment dependencies.

## Scam Campaign Review Portal

Run `npm run dev:reviewer` in a second terminal for the separate reviewer frontend at `http://localhost:5174`. The citizen frontend stays on `http://localhost:5173` with `npm run dev`. Both forward `/api` to FastAPI on port 8000. Each dev server has its own dependency cache and a strict port.

The reviewer app uses Firebase email/password sign-in. The backend verifies Firebase ID tokens and authorizes only configured reviewer UIDs; the citizen app remains public. See `Backend/FIREBASE_REVIEWER_SETUP.md` for provisioning and configuration. Firebase web configuration is public; never put backend service-account credentials in `VITE_` variables.

For separate Vercel citizen and reviewer projects, set the root directory to `frontend`, set `VITE_API_MODE=real` and `VITE_API_BASE_URL` to the HTTPS Render backend origin, and configure that origin's exact frontend URLs in backend `CORS_ORIGINS`. Build the citizen project with `npm run build` and output `dist`; build the reviewer project with `npm run build:reviewer` and output `dist-reviewer`. The SPA rewrite in `vercel.json` supports direct navigation and refresh. Add the reviewer deployment domain to Firebase Authentication's authorized domains. Test these settings in a preview deployment before release.

The reviewer frontend loads real campaign records, derives counts, shows pending/published/rejected queues, supporting reports, indicators and multilingual warnings, and confirms approval or rejection. Production data is never seeded by the UI. Empty queues stay empty. Missing backend reviewer configuration produces an unavailable message.

Build it with `npm run build:reviewer` into `dist-reviewer/`; `npm run preview:reviewer` serves that build on 5174. Citizen and reviewer builds are separate artifacts. Hosting must route API requests to the backend through a same-origin proxy, or use a configured API origin with the appropriate backend CORS allowlist.

## Dependency advisory baseline

The production npm audit on 2026-12-10 reported four high-severity package entries stemming from two `@grpc/grpc-js` server advisories: [certificate authorization](https://github.com/advisories/GHSA-m9gg-hp2v-232j) and [server error disclosure](https://github.com/advisories/GHSA-f596-whhp-79r4). The installed path is `firebase@12.10.0` → `@firebase/firestore@4.12.0` → `@grpc/grpc-js@1.9.16`. The application imports Firebase App and Auth, not Firestore. An inspection of the reviewer production build's module graph found no Firestore or `@grpc/grpc-js` modules; it did include Firebase Auth. These findings therefore do not establish exposure of the browser app to the affected gRPC server behaviours. This assessment does not cover future imports, other builds, or dependency uses outside this frontend.

The installed Firestore package declares `@grpc/grpc-js` as `~1.9.0`, which excludes the patched releases for these advisories. The audit proposed upgrading Firebase to 13.5.0, a major-version change. Defer that upgrade and any out-of-range override until a deliberate compatibility review verifies Firebase Auth sign-in, session restoration, token refresh, sign-out, production builds and the updated audit. Reassess if Firestore or a Node gRPC server is added; do not treat the audit entries as resolved. The backend's separate locked production dependency audit found no known vulnerabilities in 76 packages at the same review.
