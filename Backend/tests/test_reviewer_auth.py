"""Reviewer endpoints fail closed and accept only verified, allowlisted Firebase users."""

import pytest
from fastapi.testclient import TestClient
from firebase_admin import auth, exceptions

from app.api import reviewer_auth
from app.config import settings
from app.main import app


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(settings, "firebase_project_id", "test-project")
    monkeypatch.setattr(settings, "firebase_reviewer_uids", ["approved-uid"])
    monkeypatch.setattr(reviewer_auth, "firebase_app", lambda: object())
    with TestClient(app) as instance:
        yield instance


@pytest.mark.parametrize("method,path", [
    ("get", "/api/admin/campaigns"),
    ("post", "/api/admin/campaigns/x/approve"),
    ("post", "/api/admin/campaigns/x/reject"),
    ("post", "/api/admin/campaigns/x/hide"),
    ("post", "/api/admin/campaigns/x/unhide"),
    ("post", "/api/admin/campaigns/x/warning-draft"),
    ("post", "/api/admin/campaigns/x/approve-warning"),
    ("post", "/api/admin/demo/seed"),
    ("get", "/api/admin/demo/status"),
    ("post", "/api/admin/demo/reset"),
])
def test_every_admin_route_rejects_missing_and_legacy_credentials(client, method, path):
    for headers in ({}, {"X-Admin-Token": "old-shared-secret"}):
        response = getattr(client, method)(path, headers=headers)
        assert response.status_code == 401


def test_allowlisted_user_is_verified_with_revocation_checks(client, monkeypatch):
    seen = []
    def verify(token, **kwargs):
        seen.append((token, kwargs))
        return {"uid": "approved-uid"}
    monkeypatch.setattr(reviewer_auth.auth, "verify_id_token", verify)
    response = client.get("/api/admin/campaigns", headers={"Authorization": "Bearer test-id-token"})
    assert response.status_code == 200
    assert seen[0][1]["check_revoked"] is True
    assert "test-id-token" not in response.text


def test_authenticated_but_unapproved_user_is_forbidden(client, monkeypatch):
    monkeypatch.setattr(reviewer_auth.auth, "verify_id_token", lambda *a, **k: {"uid": "other"})
    assert client.get("/api/admin/campaigns", headers={"Authorization": "Bearer valid"}).status_code == 403


@pytest.mark.parametrize("error", [
    auth.InvalidIdTokenError("invalid"),
    auth.ExpiredIdTokenError("expired", None),
    auth.RevokedIdTokenError("revoked"),
    auth.UserDisabledError("disabled"),
])
def test_invalid_expired_revoked_and_disabled_tokens_are_rejected(client, monkeypatch, error):
    def verify(*args, **kwargs):
        raise error
    monkeypatch.setattr(reviewer_auth.auth, "verify_id_token", verify)
    assert client.get("/api/admin/campaigns", headers={"Authorization": "Bearer invalid"}).status_code == 401


def test_provider_failure_is_unavailable_not_authorized(client, monkeypatch):
    def verify(*args, **kwargs):
        raise exceptions.UnavailableError("unavailable")
    monkeypatch.setattr(reviewer_auth.auth, "verify_id_token", verify)
    assert client.get("/api/admin/campaigns", headers={"Authorization": "Bearer valid"}).status_code == 503


def test_empty_allowlist_and_emulator_fail_closed(client, monkeypatch):
    monkeypatch.setattr(settings, "firebase_reviewer_uids", [])
    assert client.get("/api/admin/campaigns", headers={"Authorization": "Bearer valid"}).status_code == 503
    monkeypatch.setattr(settings, "firebase_reviewer_uids", ["approved-uid"])
    monkeypatch.setenv("FIREBASE_AUTH_EMULATOR_HOST", "localhost:9099")
    assert client.get("/api/admin/campaigns", headers={"Authorization": "Bearer valid"}).status_code == 503


def test_citizen_endpoints_remain_public(client):
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/campaigns").status_code == 200


def test_admin_initialization_supports_environment_json_and_default_credentials(monkeypatch):
    calls = []
    def missing(_name):
        raise ValueError("not initialized")
    monkeypatch.setattr(reviewer_auth.firebase_admin, "get_app", missing)
    monkeypatch.setattr(reviewer_auth.credentials, "Certificate", lambda data: ("certificate", data["project_id"]))
    monkeypatch.setattr(reviewer_auth.firebase_admin, "initialize_app", lambda credential, options, name: calls.append((credential, options, name)) or object())
    monkeypatch.setattr(settings, "firebase_project_id", "test-project")
    monkeypatch.setattr(settings, "firebase_service_account_json", '{"project_id":"test-project"}')
    reviewer_auth.firebase_app()
    assert calls[-1][0] == ("certificate", "test-project")
    assert calls[-1][1]["projectId"] == "test-project"
    monkeypatch.setattr(settings, "firebase_service_account_json", "")
    reviewer_auth.firebase_app()
    assert calls[-1][0] is None  # Firebase Admin uses ADC, including GOOGLE_APPLICATION_CREDENTIALS.
