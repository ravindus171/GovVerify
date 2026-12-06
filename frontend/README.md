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
| `/admin` | Restricted campaign review using a reviewer-supplied credential held in memory |

## Validation

Run `npm run lint`, `npm run typecheck`, `npm run test:contract`, `npm run build` and `npm run build:demo`. Production hosting must serve the application entry point for deep links and route API requests to FastAPI. Every `VITE_` setting is public.

See [backend integration](docs/backend-integration.md) for API behavior and deployment dependencies.
