# GovVerify Backend: Setup Guide

## 1. Requirements

- Python 3.12 or newer
- [uv](https://docs.astral.sh/uv/) (Python package manager)
  - Windows (PowerShell): `powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"`
  - macOS / Linux: `curl -LsSf https://astral.sh/uv/install.sh | sh`
- A Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey)

## 2. Install

```bash
git clone https://github.com/ravindus171/GovVerify.git
cd GovVerify/Backend
uv sync
```

`uv sync` creates `.venv` and installs all packages (including test tools).

## 3. Configure

Copy the example settings file and add your key:

```bash
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
```

Open `.env` and set:

| Setting | What to put |
|---|---|
| `GOOGLE_API_KEY` | Your Gemini API key |
| `GEMINI_MODEL` | `gemini-2.5-flash` (free tier: 20 requests/day) or `gemini-3.5-flash-lite` (higher free limit) |
| `GEMINI_FALLBACK_MODEL` | Used automatically when the main model is busy or out of quota |
| `ALLOW_NO_AI_FALLBACK` | `false` while testing (shows real Gemini errors), `true` for a demo |
| `WEB_RISK_API_KEY` | Optional. Google Web Risk key; leave empty to skip that check |
| `DEV_USE_PENDING_RECORDS` | `true` uses draft dataset records; `false` uses only approved ones |
| `CORS_ORIGINS` | Frontend address, e.g. `["http://localhost:5173"]` |
| `FIREBASE_PROJECT_ID` | Firebase project ID for verifying reviewer ID tokens |
| `FIREBASE_REVIEWER_UIDS` | JSON array of explicitly approved reviewer UIDs; empty disables reviewer access |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Optional secret service-account JSON; otherwise use application default credentials |
| `RADAR_ENABLED` | `true` runs the Scam Campaign Radar in the background after each check |

Never commit `.env`. It is already in `.gitignore`.

Check the key works:

```bash
uv run python scripts/check_gemini.py
```

## 4. Run the server

```bash
uv run uvicorn app.main:app --reload --port 8000
```

| URL | What it is |
|---|---|
| http://localhost:8000/docs | API documentation (try every endpoint here) |
| http://localhost:8000/dev | Manual test page (live timeline, verdict, follow-up, report draft) |
| http://localhost:8000/api/health | Shows the model, key and data settings |

Set `DEV_PAGE=false` in `.env` to turn off the `/dev` page in production.

To see the agent graph step by step, run `uv run adk web playground` and pick `govverify`.

## 5. Main API endpoints (for the frontend)

| Method | Path | Use |
|---|---|---|
| POST | `/api/investigate` | Start a check. Multipart form: `text`, `image`, `citizen_note`, `service_hint`, `mode` (`fast`/`agent`). Add `?wait=true` to get the result directly. |
| GET | `/api/investigations/{id}/events` | Live timeline (Server-Sent Events) |
| GET | `/api/investigations/{id}/result` | Status and final result |
| POST | `/api/investigations/{id}/clarify` | Answer "which service?" and re-check. JSON: `{"answer": "traffic fine"}` |
| POST | `/api/investigations/{id}/follow-up` | Ask a question about the result. JSON: `{"question": "..."}` |
| POST | `/api/report-draft` | Report draft to copy. JSON: `{"investigation_id": "..."}` |
| GET | `/api/services`, `/api/guidance` | Registry data |
| GET | `/api/campaigns` | Approved scam campaign warnings |
| GET | `/api/admin/campaigns?status=pending` | Campaigns waiting for approval. Header `Authorization: Bearer <Firebase ID token>` |
| POST | `/api/admin/campaigns/{id}/approve` | Publish a campaign warning. Bearer ID token; optional JSON `{"note": "..."}` |
| POST | `/api/admin/campaigns/{id}/reject` | Reject a campaign. Same as approve |

In the clarify endpoint, the answer is used as the service, or as the sender when the
`clarification_needed` event has `"field": "sender"`.

Full request and response shapes are in `/docs`.

## 6. Tests and lint

```bash
uv run pytest                 # all tests (no Gemini needed)
uv run pytest --cov           # with coverage
uv run ruff check .           # lint
uv run ruff format .          # format
```

Live test with real Gemini (uses quota, about 1 request per case):

```bash
uv run python scripts/eval_live.py            # all message cases, writes eval_report.md
uv run python scripts/eval_live.py TC01 TC04  # only some cases
```

## 7. Other useful scripts

```bash
uv run python scripts/try_tools.py            # run each tool without Gemini
uv run python scripts/try_investigation.py    # one full check in the terminal
uv run python scripts/debug_gemini.py gemini-3.5-flash-lite   # test a model name
uv run adk web playground                     # ADK practice agents in the browser
```
