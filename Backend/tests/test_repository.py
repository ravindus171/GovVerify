import json
import shutil

import pytest

from app.config import settings
from app.data.repository import DataIntegrityError, JSONRepository, load_test_cases

DATA = settings.data_path


@pytest.fixture
def dev_repo():
    return JSONRepository(DATA, include_pending=True)


@pytest.fixture
def strict_repo():
    return JSONRepository(DATA, include_pending=False)


def test_loads_every_file(dev_repo):
    assert len(dev_repo.list_institutions()) == 11
    assert len(dev_repo.list_services()) == 8
    assert len(dev_repo.list_advisories()) == 2
    assert len(dev_repo.list_guidance()) == 5


def test_strict_mode_hides_pending_records(strict_repo):
    # The draft dataset has nothing approved yet.
    assert strict_repo.list_services() == []
    assert strict_repo.get_service("traffic") is None
    assert strict_repo.rules_for_service("traffic") == []
    assert strict_repo.find_institution_by_host("govpay.lk") is None


def test_traffic_service_links(dev_repo):
    traffic = dev_repo.get_service("traffic")
    assert traffic.institution_id == "police"
    assert {r.id for r in dev_repo.rules_for_service("traffic")} >= {"R01", "R02", "R03", "R04"}
    assert "C01" in {c.id for c in dev_repo.channels_for_service("traffic")}
    assert "A01" in {a.id for a in dev_repo.advisories_for_service("traffic")}
    assert {e.id for e in dev_repo.evidence_for(traffic)} == {"E01", "E03", "E05"}


def test_find_institution_by_name_and_alias(dev_repo):
    assert dev_repo.find_institution_by_name("police").id == "police"
    assert dev_repo.find_institution_by_name("Sri Lanka Police").id == "police"
    assert dev_repo.find_institution_by_name("unknown office") is None


@pytest.mark.parametrize(
    ("host", "expected"),
    [
        ("govpay.lk", "govpay"),
        ("WWW.GovPay.lk", "govpay"),
        ("eservices.police.lk", "police"),
        ("govpay.lk.fine-pay.com", None),
        ("g0vpay.lk", None),
    ],
)
def test_find_institution_by_host(dev_repo, host, expected):
    inst = dev_repo.find_institution_by_host(host)
    assert (inst.id if inst else None) == expected


def test_guidance_by_scenario(dev_repo):
    assert [g.id for g in dev_repo.list_guidance("already_paid")] == ["G05"]


def test_translation(dev_repo):
    assert dev_repo.translate("unverified", "en") == "Unverified"
    assert dev_repo.translate("unverified", "si")
    assert dev_repo.translate("missing-key") is None


def test_indexed_only_evidence_is_flagged(dev_repo):
    assert dev_repo.get_evidence("E01").directly_fetched is True
    assert dev_repo.get_evidence("E05").directly_fetched is False


def test_rule_needs_approval_and_enabled(tmp_path):
    shutil.copytree(DATA, tmp_path, dirs_exist_ok=True)
    rules_file = tmp_path / "procedure_rules.json"
    rules = json.loads(rules_file.read_text(encoding="utf-8"))
    for r in rules:
        if r["id"] == "R01":
            r["review_status"] = "approved"  # approved but still disabled
        if r["id"] == "R02":
            r["review_status"], r["enabled"] = "approved", True
    rules_file.write_text(json.dumps(rules), encoding="utf-8")

    repo = JSONRepository(tmp_path, include_pending=False)
    assert [r.id for r in repo.rules_for_service("traffic")] == ["R02"]


def test_broken_link_is_rejected(tmp_path):
    shutil.copytree(DATA, tmp_path, dirs_exist_ok=True)
    services_file = tmp_path / "services.json"
    services = json.loads(services_file.read_text(encoding="utf-8"))
    services[0]["institution_id"] = "no_such_institution"
    services_file.write_text(json.dumps(services), encoding="utf-8")

    with pytest.raises(DataIntegrityError):
        JSONRepository(tmp_path)


def test_test_cases_load():
    cases = load_test_cases(DATA)
    assert len(cases) == 21
    assert all(c.synthetic for c in cases)
