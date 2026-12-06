"""Evidence Reviewer rules: when it runs, and which requests code accepts."""

from app.agents.reviewer import CheckRequest, ReviewDecision, allowed_requests, find_gaps

NOT_FOUND = [{"tool": "lookup_service", "status": "not_found", "summary": ""}]
MATCHED = [{"tool": "lookup_service", "status": "matched", "summary": ""}]


def test_no_gaps_means_no_review():
    assert find_gaps({"sender": ""}, MATCHED) == []


def test_missing_service_is_a_gap_until_two_searches_were_tried():
    assert find_gaps({}, NOT_FOUND) == ["service_not_identified"]
    assert find_gaps({}, NOT_FOUND, tried=["a"]) == ["service_not_identified"]
    assert find_gaps({}, NOT_FOUND, tried=["a", "b"]) == []
    assert find_gaps({}, NOT_FOUND, service_hint="traffic fine") == []


def test_confirmation_without_sender_is_a_gap():
    claims = {"claims_to_be_confirmation": True, "sender": ""}
    assert find_gaps(claims, MATCHED) == ["sender_missing"]
    assert find_gaps(claims | {"sender": "GOVPAY"}, MATCHED) == []


def test_once_the_citizen_is_asked_nothing_else_runs():
    assert find_gaps({}, NOT_FOUND, asked=True) == []


def test_only_useful_new_requests_are_accepted():
    decision = ReviewDecision(
        enough=False,
        reason="",
        requests=[
            CheckRequest(check="lookup_service", value="traffic fine"),  # already tried
            CheckRequest(check="lookup_service", value="  GovPay   payment "),
            CheckRequest(check="lookup_institution", value="x" * 500),
            CheckRequest(check="ask_citizen", value="Which service?"),
        ],
    )
    out = allowed_requests(decision, ["service_not_identified"], tried=["Traffic Fine"])
    assert [(r.check, r.value) for r in out] == [
        ("lookup_service", "GovPay payment"),
        ("lookup_institution", "x" * 200),
    ]  # at most 3 requests are read, so the 4th is ignored


def test_service_searches_need_a_service_gap():
    decision = ReviewDecision(
        enough=False, reason="", requests=[CheckRequest(check="lookup_service", value="tax")]
    )
    assert allowed_requests(decision, ["sender_missing"], tried=[]) == []
