# GovVerify frontend

A citizen-facing Sri Lankan verification workspace for messages, screenshots and service links. The working demonstration uses explicitly selected synthetic cases. Live investigations need a compatible backend and reviewed evidence.

## Run locally

Use Node 22.12 or newer in the Node 22 line and npm. Open a terminal in `frontend` and run:

```powershell
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Open the local address printed by Vite. This workspace already has the dependencies installed and a local mock configuration. Choose **Try an example** to load one fictional message. Review it, then select **Start investigation**. Replacing an existing message, link or attached image requires confirmation. Cancel keeps the original content. An example never changes the active transport.

In local mock development, open `/__dev/scenarios` directly to exercise clarification, interruption, partial results, expiry, multilingual, URL and screenshot fixtures. This developer page has no public navigation link and is excluded from production routing. Demo mode recognises only predefined synthetic content. Other messages receive an availability explanation.

## Pages

| Address | Purpose |
| --- | --- |
| / | Text, image and URL input, redaction and examples |
| /investigation/:id | Claims, live activity, clarification, findings, individual URLs, evidence, actions, follow-up and drafts |
| /services | Search and filter coverage |
| /services/:id | Procedure, channels, evidence and limitations |
| /emergency | Scenario-specific precautions and registry guidance |
| /about | Methodology, outcomes, independence, privacy and limitations |
| Other paths | Recovery link |

## Configuration

All `VITE_` values are public and compiled at build time. Use `VITE_API_MODE=mock` for a self-contained demonstration or `real` for the HTTP adapter. Development defaults to mock. A production build with no configured mode displays a configuration error. Supply the intended mode explicitly in CI. The local development config also applies to builds made in this checkout.

| Variable | Meaning |
| --- | --- |
| VITE_ENABLE_EXAMPLES | Optional independent flag. Unset uses the development default. True shows the single sample action, false hides it. |
| VITE_API_BASE_URL | Reviewed backend origin, or empty for same-origin endpoints |
| VITE_API_SSE | Set to true only for a backend that supports the documented event contract. Otherwise poll the result endpoint |
| VITE_MAX_CHARACTERS | Maximum input length for message and URL. Default 10,000 UTF-16 code units |
| VITE_MAX_IMAGE_MB | Maximum input file and flattened output size in MiB. Default 10 |

## Check and build

```sh
npm run lint
npm run typecheck
npm test
npm run e2e
npm run build
npm run build:demo
npm run test:builds
npm run preview
```

Playwright uses installed Microsoft Edge on Windows. Other platforms use Playwright Chromium (`npx playwright install chromium`). Set `PLAYWRIGHT_CHANNEL` to choose another installed channel. The suite starts mock and real-mode Vite instances on loopback ports 5341 and 5342. Real-mode tests intercept requests with synthetic responses. No live backend is required. `npm run format` formats source, tests and documentation with Prettier.

With the example flag unset, `npm run build` hides the example action in `dist/`. The explicit `npm run build:demo` preset in `.env.competition` selects mock transport and enables the action in `dist-demo/`. Shell or deployment environment variables take precedence over mode files. `npm run test:builds` checks these two built outputs on ports 5351 and 5352.

Serve the `dist/` output over HTTPS. Configure hosting to serve `index.html` for application paths, including deep links. Keep API routes and missing asset responses outside that rewrite.

## Engineering notes

- [Architecture](docs/architecture.md)
- [Provisional API contract](docs/api-contract.md)
- [Backend integration](docs/backend-integration.md)
- [Requirements and verification](docs/requirements-traceability.md)
- [Design system](docs/design-system.md)
- [Backlog](docs/backlog.md)

The backend contract, official registry, native-speaker review and competition rule review remain external dependencies.
