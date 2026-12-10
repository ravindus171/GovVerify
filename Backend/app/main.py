"""FastAPI entry point. Run: uv run uvicorn app.main:app --reload   (API docs: /docs)"""

import logging
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from app.api import admin, investigations, registry
from app.config import settings

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")

app = FastAPI(
    title="GovVerify API",
    version="0.1.0",
    description="Checks suspicious Sri Lankan government messages against official evidence.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,  # React (Vite) dev server by default
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    for name, value in SECURITY_HEADERS.items():
        response.headers.setdefault(name, value)
    return response


app.include_router(investigations.router)
app.include_router(registry.router)
app.include_router(admin.router)


@app.get("/api/health", tags=["health"])
def health() -> dict:
    return {
        "status": "ok",
        "gemini_key_set": bool(settings.google_api_key),
        "gemini_model": settings.gemini_model,
        "gemini_fallback_model": settings.gemini_fallback_model,
        "no_ai_fallback": settings.allow_no_ai_fallback,
        "web_risk_key_set": bool(settings.web_risk_api_key),
        "dev_use_pending_records": settings.dev_use_pending_records,
        "data_dir_found": settings.data_path.is_dir(),
        "radar_enabled": settings.radar_enabled,
        "admin_api_enabled": bool(settings.firebase_project_id and settings.firebase_reviewer_uids),
    }


if settings.dev_page:

    @app.get("/dev", include_in_schema=False)
    def dev_page() -> FileResponse:
        """Manual test page (development only; DEV_PAGE=false turns it off)."""
        return FileResponse(Path(__file__).parent / "static" / "dev.html")
