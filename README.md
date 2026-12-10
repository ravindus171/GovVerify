# Sentriq

You get an SMS: your traffic fine is overdue, pay within 24 hours or lose your licence, here's the link. It looks official. It isn't.

Sentriq is for that moment. Paste the message, a link or a screenshot, and it checks the claims against reviewed records of how Sri Lankan government services actually work: who runs the service, which websites are theirs, and how you're really supposed to pay. Then it shows you what it found, where each fact came from, and what it couldn't check.

Built for DevFest Sri Lanka 2026 AI Kasthiram.

**[Watch the 3-minute demo](https://drive.google.com/file/d/1pg_r4eqgszgfZzTtaFMBFjXokaaUF30o/view)**

**Live Application**
- [Citizen Portal](https://sentriq-three.vercel.app)
- [Reviewer Portal](https://sentriq-reviewer.vercel.app)

## What you get back

Every check ends in one of three results:

| Result | Meaning |
|---|---|
| **High risk** | Something in the message contradicts official records, or matches a known scam. Don't pay, don't click. |
| **Unverified** | Not enough evidence either way. Contact the institution through a channel you already trust. |
| **Consistent with official information** | The claims we checked match official records. |

Alongside the result you get the findings with their sources, the pressure tactics quoted from the message, and next steps. You can also:

- ask follow-up questions about the result
- get a report draft addressed to the right authority (it's never sent for you)
- download the whole investigation as a PDF
- use everything in English, Sinhala or Tamil

There's also a **Scam alerts** page with campaigns a person has reviewed, an **Already clicked or paid?** page for when it's too late to be careful, and an **Official services** page explaining how each covered service really works.

## How a check works

The AI reads and explains. Code decides the result.

```
message → intake → reader → link checks  ┐
                          → service checks┘→ investigator → reviewer ⇄ recheck → rules → helper
```

- **intake** cleans the input before any AI sees it: hidden characters are stripped, OTPs, card numbers and NIC numbers are masked, QR codes are decoded.
- **reader** (Gemini) pulls out the claims: who it says it's from, what it wants, links, amounts, pressure tactics. Every quote is checked against the original text in code.
- **link checks** and **service checks** run at the same time, using plain tools rather than AI: official domain lookup, lookalike detection, Google Web Risk, institution and service lookup, payment procedure and channel checks, active scam campaigns.
- **investigator** (Gemini, Detailed check only) digs into whatever is still missing or conflicting, using the same tools.
- **reviewer** (Gemini) decides whether there's enough evidence or asks for more checks.
- **rules** turn the evidence into the result. They're ordinary code, and no model can override them.
- **helper** (Gemini) explains the result in plain language. An output guard stops it from inventing contacts or calling anything safe.

**Quick check** runs every essential check. **Detailed check** adds the investigator. Both use the same rules.

Separately, the **Scam Campaign Radar** groups similar reports into campaigns in the background. Nothing is published until a reviewer approves it in the reviewer portal, and approved campaigns then feed back into new checks.

The pipeline is a [Google ADK](https://google.github.io/adk-docs/) Workflow running Gemini 2.5 Flash. The full graph is described at the top of `Backend/app/agents/workflow.py`.

## What's in the repo

```
Backend/    FastAPI service, the ADK workflow, tools, rule engine, radar, dataset, tests
frontend/   React app (citizen site) and the separate reviewer portal
```

- `Backend/data/` is the reference dataset: institutions, services, authorised channels, procedure rules and evidence sources, each linked to its source.
- `Backend/app/engine/rules.py` is where results are decided, if you want to see exactly why a message got its result.

## Running it locally

You'll need Python 3.12+, [uv](https://docs.astral.sh/uv/), Node 20+ and a [Gemini API key](https://aistudio.google.com/apikey).

Sentriq consists of a FastAPI backend and two separate frontend portals: the citizen portal and the authorised reviewer portal.

### 1. Backend (Terminal 1)

```bash
cd Backend
uv sync
cp .env.example .env
# Configure GOOGLE_API_KEY and other required environment variables in .env
uv run uvicorn app.main:app --reload --port 8000
```

### 2. Citizen Portal (Terminal 2)

```bash
cd frontend
npm ci --ignore-scripts
npm run dev
```

### 3. Reviewer Portal (Terminal 3)

```bash
cd frontend
npm run dev:reviewer
```

Both frontend portals share the same dependencies, so `npm ci` only needs to be executed once.

```

The reviewer portal runs separately (`npm run dev:reviewer`, port 5174) and needs Firebase. See `Backend/FIREBASE_REVIEWER_SETUP.md`.

Every setting is explained in [`Backend/README.md`](Backend/README.md), and the frontend is covered in [`frontend/README.md`](frontend/README.md).

## Tests

```bash
cd Backend && uv run pytest && uv run ruff check .
cd frontend && npm run lint && npm run typecheck && npm run test:contract
```

## Why we built it

Most people who lose money to these messages aren't careless. The message looked right, it used the right department's name, and it gave them a deadline and a link. Nobody stops to look up how traffic fines are actually paid when the text says their licence is about to be suspended.

Sentriq is the minute in between: long enough to check, and short enough that people will actually use it.

<p align="center"><b>Check before you trust.</b></p>
