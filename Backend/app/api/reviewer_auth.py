"""Firebase authentication and server-side authorization for reviewer endpoints."""

import json
import os
import threading

import firebase_admin
from fastapi import Header, HTTPException, Request
from firebase_admin import auth, credentials, exceptions

from app.config import settings
from app.safety.rate_limit import SlidingWindow, client_key

_failures = SlidingWindow(5, 300)
_init_lock = threading.Lock()
_APP_NAME = "govverify-reviewer"


def firebase_app():
    """Initialize one explicitly project-scoped Admin app; use ADC unless JSON is configured."""
    with _init_lock:
        try:
            return firebase_admin.get_app(_APP_NAME)
        except ValueError:
            credential = (
                credentials.Certificate(json.loads(settings.firebase_service_account_json))
                if settings.firebase_service_account_json else None
            )
            return firebase_admin.initialize_app(
                credential, {"projectId": settings.firebase_project_id}, name=_APP_NAME
            )


def _reject(request: Request, status: int, message: str) -> None:
    if _failures.hit(client_key(request)) is not None:
        raise HTTPException(429, "Too many unsuccessful reviewer requests. Try again later.")
    raise HTTPException(status, message)


def require_admin(request: Request, authorization: str = Header("")) -> str:
    """Verify signature, issuer, audience, expiry and revocation, then check the UID allowlist."""
    if (not settings.firebase_project_id.strip() or not settings.firebase_reviewer_uids
            or os.getenv("FIREBASE_AUTH_EMULATOR_HOST")):
        raise HTTPException(503, "Reviewer authentication is not configured.")
    parts = authorization.split()
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1]:
        _reject(request, 401, "Reviewer authentication required.")
    try:
        app = firebase_app()
    except Exception as exc:
        raise HTTPException(503, "Reviewer authentication is unavailable.") from exc
    try:
        claims = auth.verify_id_token(parts[1], app=app, check_revoked=True)
    except (auth.InvalidIdTokenError, auth.RevokedIdTokenError, auth.UserDisabledError,
            auth.UserNotFoundError, ValueError):
        _reject(request, 401, "Reviewer authentication required.")
    except exceptions.FirebaseError as exc:
        raise HTTPException(503, "Reviewer authentication is unavailable.") from exc
    except Exception as exc:
        raise HTTPException(503, "Reviewer authentication is unavailable.") from exc
    uid = claims.get("uid")
    if not isinstance(uid, str) or uid not in settings.firebase_reviewer_uids:
        _reject(request, 403, "Reviewer access is not authorized.")
    return uid
