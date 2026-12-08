"""Parallel investigation: same results as running the checks one by one, but concurrent."""

import time

import pytest

from app.config import settings
from app.data.repository import JSONRepository
from app.engine import pipeline
from app.engine.pipeline import Claims, run_checks, run_checks_parallel
from app.tools.common import use_repository
from tests.helpers import DRAFT

CASES = [
    Claims(
        service_query="traffic fine payment",
        method="message_link",
        urls=["https://fine-payment.example/pay", "https://govpay.lk"],
        summary="Pay a traffic fine through a link.",
        sender="POLICE",
    ),
    Claims(service_query="traffic fine payment", method="bank_or_fintech_app"),
    Claims(service_query="zzqx unknown", urls=["http://gov-pay.lk.example/x"]),
    Claims(service_query="", claims_to_be_confirmation=True),
]


@pytest.fixture(autouse=True)
def data(monkeypatch):
    monkeypatch.setattr(settings, "web_risk_api_key", "")
    with use_repository(JSONRepository(DRAFT, include_pending=True)):
        yield


@pytest.mark.parametrize("claims", CASES)
async def test_parallel_gives_the_same_results_in_the_same_order(claims):
    one_by_one = run_checks(claims, today="2026-12-01")
    together = await run_checks_parallel(claims, today="2026-12-01")
    assert together == one_by_one


async def test_independent_checks_really_run_at_the_same_time(monkeypatch):
    delay = 0.3

    def slow(name):
        def tool(*args):
            time.sleep(delay)  # a blocking network call, like Web Risk
            return {"tool": name, "status": "ok", "summary": name}

        return tool

    monkeypatch.setattr(pipeline, "LINK_TOOLS", (slow("a"), slow("b"), slow("c")))
    monkeypatch.setattr(pipeline, "lookup_service", slow("lookup_service"))
    claims = Claims(service_query="x", urls=["https://one.example", "https://two.example"])

    start = time.perf_counter()
    results = await run_checks_parallel(claims)
    took = time.perf_counter() - start

    assert [r["tool"] for r in results] == ["lookup_service", "a", "b", "c", "a", "b", "c"]
    assert took < 3 * delay  # one by one would take 7 x 0.3 s


async def test_campaign_check_is_quiet_until_a_campaign_is_approved():
    claims = Claims(service_query="traffic fine payment", urls=["https://fine-payment.example"])
    tools = [r["tool"] for r in await run_checks_parallel(claims)]
    assert "check_active_campaigns" not in tools
