import httpx
import pytest

from app.config import settings
from app.data.repository import JSONRepository
from app.tools import (
    INVESTIGATOR_TOOLS,
    check_freshness,
    check_web_risk,
    detect_lookalike,
    get_guidance,
    lookup_institution,
    lookup_procedure,
    lookup_service,
    match_advisories,
    verify_channel,
    verify_domain,
)
from app.tools.common import use_repository
from tests.helpers import DRAFT

DEV_REPO = JSONRepository(DRAFT, include_pending=True)
STRICT_REPO = JSONRepository(DRAFT, include_pending=False)


@pytest.fixture(autouse=True)
def dev_registry():
    with use_repository(DEV_REPO):
        yield


# ---------- lookups ----------


@pytest.mark.parametrize(
    ("query", "expected"),
    [
        ("traffic fine payment", "traffic"),
        ("pay my spot fine", "traffic"),
        ("CEB electricity bill", "electricity"),
        ("light bill", "electricity"),
        ("passport application", "passport"),
        ("police clearance certificate", "clearance"),
    ],
)
def test_lookup_service_matches(query, expected):
    res = lookup_service(query)
    assert res["status"] == "matched"
    assert res["service"]["id"] == expected


def test_lookup_service_not_found():
    assert lookup_service("dog licence for my cat")["status"] == "not_found"


def test_lookup_institution_by_alias_and_host():
    assert lookup_institution("Sri Lanka Police")["institution"]["id"] == "police"
    assert lookup_institution("https://govpay.lk/en/spot-fine")["institution"]["id"] == "govpay"
    assert lookup_institution("Ministry of Magic")["status"] == "not_found"


def _enabled_rules_dataset(path, ids):
    """Copy of the dataset with some rules enabled (still pending review)."""
    import json
    import shutil

    shutil.copytree(DRAFT, path, dirs_exist_ok=True)
    file = path / "procedure_rules.json"
    rows = json.loads(file.read_text(encoding="utf-8"))
    for row in rows:
        row["enabled"] = row["id"] in ids
    file.write_text(json.dumps(rows), encoding="utf-8")
    return path


def test_disabled_rules_never_run_even_in_dev_mode():
    res = lookup_procedure("traffic")  # every rule in the dataset is disabled
    assert res["status"] == "no_approved_rules"


def test_lookup_procedure_traffic(tmp_path):
    data = _enabled_rules_dataset(tmp_path, {"R01", "R02", "R03", "R04"})
    with use_repository(JSONRepository(data, include_pending=True)):
        res = lookup_procedure("traffic")
    assert res["status"] == "documented"
    assert [r["id"] for r in res["contradictions"]] == ["R03"]
    assert {r["id"] for r in res["procedures"]} == {"R01", "R02", "R04"}


def test_lookup_procedure_unresolved_and_unknown(tmp_path):
    data = _enabled_rules_dataset(tmp_path, {"R06"})
    with use_repository(JSONRepository(data, include_pending=True)):
        assert lookup_procedure("clearance")["status"] == "unresolved_points"
        assert lookup_procedure("nope")["status"] == "unknown_service"


# ---------- channels ----------


def test_bank_app_is_a_payment_channel():
    assert verify_channel("traffic", "bank_or_fintech_app")["status"] == "matches_payment_channel"


@pytest.mark.parametrize("method", ["message_link", "card_on_website"])
def test_web_payment_for_traffic_is_not_listed(method):
    res = verify_channel("traffic", method, "https://fine-payment.example")
    assert res["status"] == "not_listed"
    assert res["payment_channels_are_app_only"] is True


def test_bank_transfer_is_not_flagged_as_scam():
    res = verify_channel("traffic", "bank_transfer")
    assert res["status"] == "not_listed"
    assert "not treat them as a scam" in res["note"]


def test_discovery_reference_is_not_payment_authorisation():
    res = verify_channel("passport", "website", "https://www.immigration.gov.lk/anything")
    assert res["status"] == "matches_discovery_reference"


def test_invalid_method():
    assert verify_channel("traffic", "carrier_pigeon")["status"] == "invalid_method"


# ---------- domains ----------


@pytest.mark.parametrize(
    ("url", "status"),
    [
        ("https://govpay.lk/en/spot-fine", "official_host"),
        ("https://eservices.police.lk/x", "official_host"),
        ("https://www.gov.lk", "official_host"),
        ("https://fine-payment.example", "unknown_host"),
        ("https://immigrati0n.gov.lk", "unknown_host"),  # *.gov.lk is not blanket-trusted
        ("not a url at all", "invalid_url"),
    ],
)
def test_verify_domain(url, status):
    assert verify_domain(url)["status"] == status


def test_verify_domain_flags():
    flags = verify_domain("http://bit.ly/abc")["flags"]
    assert "not_https" in flags and "url_shortener" in flags
    assert "ip_address_host" in verify_domain("http://192.168.1.5/pay")["flags"]


@pytest.mark.parametrize(
    ("url", "technique", "imitates"),
    [
        ("g0vpay.lk", "homoglyph", "govpay.lk"),
        ("https://xn--gvpay-jua.lk", "homoglyph", "govpay.lk"),  # punycode for "gövpay"
        ("http://govpay.lk.fine-pay.com/pay", "brand_in_subdomain", "govpay.lk"),
        ("govpay-lk.com", "brand_in_domain", "govpay.lk"),
        ("govpay.com", "different_suffix", "govpay.lk"),
        ("https://govpya.lk", "typo", "govpay.lk"),
        ("police-lk.net", "brand_in_domain", "police.lk"),
        ("https://immigrati0n.gov.lk", "homoglyph", "immigration.gov.lk"),
    ],
)
def test_detect_lookalike(url, technique, imitates):
    res = detect_lookalike(url)
    assert res["status"] == "lookalike"
    assert (res["technique"], res["imitates"]) == (technique, imitates)


@pytest.mark.parametrize(
    ("url", "status"),
    [
        ("https://govpay.lk", "official"),
        ("https://fine-payment.example", "no_lookalike"),
        ("https://www.google.com", "no_lookalike"),
    ],
)
def test_detect_lookalike_negatives(url, status):
    assert detect_lookalike(url)["status"] == status


# ---------- web risk ----------


def test_web_risk_unavailable_without_key(monkeypatch):
    monkeypatch.setattr(settings, "web_risk_api_key", "")
    assert check_web_risk("https://x.example")["status"] == "unavailable"


def _fake_get(payload=None, error=None):
    def fake(*args, **kwargs):
        if error:
            raise error
        return httpx.Response(200, json=payload, request=httpx.Request("GET", args[0]))

    return fake


def test_web_risk_threat_and_clean(monkeypatch):
    monkeypatch.setattr(settings, "web_risk_api_key", "test-key")
    monkeypatch.setattr(
        httpx, "get", _fake_get({"threat": {"threatTypes": ["SOCIAL_ENGINEERING"]}})
    )
    res = check_web_risk("https://bad.example")
    assert res["status"] == "threat_found"
    assert res["threat_types"] == ["SOCIAL_ENGINEERING"]

    monkeypatch.setattr(httpx, "get", _fake_get({}))
    res = check_web_risk("https://new-scam.example")
    assert res["status"] == "no_threat_found"
    assert "NOT proof" in res["summary"]  # a clean result is never "safe"


def test_web_risk_network_error_is_unavailable(monkeypatch):
    monkeypatch.setattr(settings, "web_risk_api_key", "test-key")
    monkeypatch.setattr(httpx, "get", _fake_get(error=httpx.ConnectTimeout("slow")))
    assert check_web_risk("https://x.example")["status"] == "unavailable"


# ---------- advisories, freshness, guidance ----------


def test_match_advisories():
    res = match_advisories("traffic", "pay fine via link")
    assert res["status"] == "advisory_match"
    assert [a["id"] for a in res["advisories"]] == ["A01"]
    assert [a["id"] for a in res["general_advisories"]] == ["A02"]
    assert match_advisories("passport")["status"] == "no_advisory_match"


def test_freshness_draft_evidence_is_unverified():
    res = check_freshness(["E01", "E05", "E99"])
    assert res["status"] == "stale_or_unverified"
    states = {s["id"]: s["state"] for s in res["sources"]}
    assert states == {"E01": "never_verified", "E05": "never_verified", "E99": "missing"}


def test_freshness_fresh_stale_and_indexed(tmp_path):
    import json
    import shutil

    shutil.copytree(DRAFT, tmp_path, dirs_exist_ok=True)
    path = tmp_path / "evidence_sources.json"
    rows = json.loads(path.read_text(encoding="utf-8"))
    for row in rows:
        if row["id"] in {"E01", "E02", "E05", "E06"}:
            row["review_status"] = "approved"
            row["last_verified_at"] = "2026-11-01"
        if row["id"] == "E02":
            row["last_verified_at"] = "2025-01-01"
        if row["id"] == "E06":
            row["last_verified_at"] = "2026-12-25"  # in the future: a data error
        if row["id"] == "E07":
            row["last_verified_at"] = "2026-11-01"  # dated, but the source is not approved
    path.write_text(json.dumps(rows), encoding="utf-8")

    with use_repository(JSONRepository(tmp_path, include_pending=True)):
        assert check_freshness(["E01"], today="2026-11-29")["status"] == "fresh"
        res = check_freshness(["E01", "E02", "E05", "E06", "E07"], today="2026-11-29")
    states = {s["id"]: s["state"] for s in res["sources"]}
    # E05 is indexed-only, but a reviewer verified it, so it counts.
    assert states == {
        "E01": "fresh",
        "E02": "stale",
        "E05": "fresh",
        "E06": "future_date",
        "E07": "not_approved",
    }
    assert res["status"] == "stale_or_unverified"


def test_guidance():
    res = get_guidance("already_paid")
    assert res["status"] == "found"
    assert res["guidance"][0]["id"] == "G05"
    assert len(get_guidance()["guidance"]) == 5
    assert get_guidance("alien_invasion")["status"] == "unknown_scenario"


# ---------- strict mode (nothing approved yet) ----------


def test_strict_mode_tools_cannot_confirm_anything():
    with use_repository(STRICT_REPO):
        assert lookup_service("traffic fine")["status"] == "not_found"
        assert verify_domain("https://govpay.lk")["status"] == "unknown_host"
        assert detect_lookalike("g0vpay.lk")["status"] == "no_reference_domains"
        assert get_guidance()["status"] == "not_found"


# ---------- ADK compatibility ----------


def test_tools_have_docstrings_for_adk():
    from google.adk.tools import FunctionTool

    for fn in INVESTIGATOR_TOOLS:
        assert fn.__doc__, fn.__name__
        decl = FunctionTool(fn)._get_declaration()
        assert decl.name == fn.__name__
