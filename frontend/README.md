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

The reviewer frontend loads real campaign records, derives counts, shows pending/published/rejected queues, supporting reports, indicators and multilingual warnings, and confirms approval or rejection. Production data is never seeded by the UI. Empty queues stay empty. Missing backend reviewer configuration produces an unavailable message.

Build it with `npm run build:reviewer` into `dist-reviewer/`; `npm run preview:reviewer` serves that build on 5174. Citizen and reviewer builds are separate artifacts. Hosting must route API requests to the backend through a same-origin proxy, or use a configured API origin with the appropriate backend CORS allowlist.
