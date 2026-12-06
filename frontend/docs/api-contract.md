# Frontend API contract

The authoritative schemas and route definitions are in `Backend/app/api/schemas.py`, `investigations.py`, `registry.py` and `admin.py`. FastAPI also serves its generated OpenAPI specification at `/openapi.json`.

The frontend validates responses at the boundary in `src/api` and adapts them to the existing view models in `src/domain/models.ts`. The server decides all three verdicts. See [backend integration](backend-integration.md) for request fields, streaming behavior and deployment dependencies.
