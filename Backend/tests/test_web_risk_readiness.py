"""Web Risk provider behaviour using Google's documented harmless test URL."""

import httpx
import pytest

from app.agents.extractor import URL_RE
from app.config import settings
from app.engine.pipeline import Claims, link_checks_parallel
from app.tools.web_risk import check_web_risk

TEST_URL = "http://testsafebrowsing.appspot.com/s/malware.html"


def test_plain_domains_are_detected_without_treating_email_as_link():
    found = URL_RE.findall("See example.com or https://second.example/path; mail person@example.org")
    assert found == ["example.com", "https://second.example/path;"]


def test_lookup_uses_header_and_all_requested_categories(monkeypatch):
    monkeypatch.setattr(settings, "web_risk_api_key", "test-secret")
    calls = []
    def get(url, **kwargs):
        calls.append((url, kwargs))
        return httpx.Response(200, json={"threat": {"threatTypes": ["MALWARE"]}}, request=httpx.Request("GET", url))
    monkeypatch.setattr(httpx, "get", get)
    response = check_web_risk(TEST_URL)
    assert response["status"] == "threat_found"
    assert calls[0][1]["headers"]["x-goog-api-key"] == "test-secret"
    assert ("key", "test-secret") not in calls[0][1]["params"]
    assert {v for k, v in calls[0][1]["params"] if k == "threatTypes"} == {"MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE"}
    assert "test-secret" not in str(response)


@pytest.mark.parametrize("payload", [{"threat": {}}, {"threat": {"threatTypes": []}}, {"threat": {"threatTypes": "MALWARE"}}, []])
def test_malformed_provider_results_are_unavailable(monkeypatch, payload):
    monkeypatch.setattr(settings, "web_risk_api_key", "test-secret")
    monkeypatch.setattr(httpx, "get", lambda url, **kw: httpx.Response(200, json=payload, request=httpx.Request("GET", url)))
    assert check_web_risk(TEST_URL)["status"] == "unavailable"


def test_retry_quota_failure_is_bounded(monkeypatch):
    monkeypatch.setattr(settings, "web_risk_api_key", "test-secret")
    calls = []
    def get(url, **kwargs):
        calls.append(url)
        return httpx.Response(429, request=httpx.Request("GET", url))
    monkeypatch.setattr(httpx, "get", get)
    assert check_web_risk(TEST_URL)["status"] == "unavailable"
    assert len(calls) == 2


@pytest.mark.parametrize("status", [401, 403])
def test_authentication_errors_are_unavailable_and_not_retried(monkeypatch, status):
    monkeypatch.setattr(settings, "web_risk_api_key", "test-secret")
    calls = []
    def get(url, **kwargs):
        calls.append(url)
        return httpx.Response(status, request=httpx.Request("GET", url))
    monkeypatch.setattr(httpx, "get", get)
    response = check_web_risk(TEST_URL)
    assert response["status"] == "unavailable"
    assert len(calls) == 1
    assert "test-secret" not in str(response)


@pytest.mark.parametrize("error", [httpx.ConnectError("offline"), httpx.ReadTimeout("timeout")])
def test_network_failures_are_unavailable_after_bounded_attempts(monkeypatch, error):
    monkeypatch.setattr(settings, "web_risk_api_key", "test-secret")
    calls = []
    def get(*args, **kwargs):
        calls.append(1)
        raise error
    monkeypatch.setattr(httpx, "get", get)
    assert check_web_risk(TEST_URL)["status"] == "unavailable"
    assert len(calls) == 2


def test_transient_timeout_can_recover_without_reporting_a_false_threat(monkeypatch):
    monkeypatch.setattr(settings, "web_risk_api_key", "test-secret")
    calls = []
    def get(url, **kwargs):
        calls.append(url)
        if len(calls) == 1:
            raise httpx.ConnectTimeout("timeout")
        return httpx.Response(200, json={}, request=httpx.Request("GET", url))
    monkeypatch.setattr(httpx, "get", get)
    response = check_web_risk(TEST_URL)
    assert len(calls) == 2
    assert response["status"] == "no_threat_found"
    assert "NOT proof" in response["summary"]


def test_invalid_url_does_not_reach_provider(monkeypatch):
    monkeypatch.setattr(settings, "web_risk_api_key", "test-secret")
    def fail(*args, **kwargs):
        pytest.fail("invalid URLs must not reach the provider")
    monkeypatch.setattr(httpx, "get", fail)
    assert check_web_risk("ftp://example.com/file")["status"] == "not_applicable"


async def test_each_url_is_checked_independently(monkeypatch):
    monkeypatch.setattr(settings, "web_risk_api_key", "test-secret")
    calls = []
    def get(url, **kwargs):
        calls.append(dict(kwargs["params"])["uri"])
        return httpx.Response(200, json={}, request=httpx.Request("GET", url))
    monkeypatch.setattr(httpx, "get", get)
    results = await link_checks_parallel(Claims(service_query="", urls=[TEST_URL, "https://example.com/"]))
    assert len(calls) == 2
    assert [x["status"] for x in results if x["tool"] == "check_web_risk"] == ["no_threat_found"] * 2
