"""Regressions for reporter context, review boundaries, and warning scripts."""

from concurrent.futures import ThreadPoolExecutor

from app.radar.store import Case, RadarStore
from app.radar.workflow import _distinct_contexts, translation_problems


def test_reworded_same_context_and_normalised_host_count_once():
    store = RadarStore()
    first = store.add_case(Case(reporter_key="a", hosts=["example.com"], summary="First text"))
    repeat = store.add_case(Case(reporter_key="a", hosts=["https://EXAMPLE.com/path"], summary="Reworded"))
    independent = store.add_case(Case(reporter_key="b", hosts=["example.com"], summary="First text"))
    assert first.id == repeat.id
    assert independent.id != first.id
    assert len(store.cases) == 2


def test_reporter_context_requires_a_host_or_phone_match():
    store = RadarStore()
    first = store.add_case(Case(reporter_key="a", sender="POLICE", hosts=["one.example"]))
    second = store.add_case(Case(reporter_key="a", sender="POLICE", hosts=["two.example"]))
    assert first.id != second.id


def test_duplicate_context_and_phone_insertions_are_atomic():
    store = RadarStore()
    def add(i):
        return store.add_case(Case(reporter_key="a", phones=["+94 77 123 4567" if i % 2 else "0771234567"]))
    with ThreadPoolExecutor(max_workers=8) as pool:
        rows = list(pool.map(add, range(20)))
    assert len({row.id for row in rows}) == 1


def test_translation_script_flags_foreign_script_and_missing_language():
    assert translation_problems({"si": "මෙය වංචාවකි", "ta": "இது மோசடி"}) == []
    assert translation_problems({"si": "বিদ্যুৎ වංචාවකි", "ta": ""}) == [
        "si: unexpected Indic script", "ta: expected script missing"
    ]


def test_threshold_counts_each_known_reporter_context_once():
    cases = [Case(reporter_key="a"), Case(reporter_key="a"), Case(reporter_key="b"), Case()]
    assert len(_distinct_contexts(cases)) == 3
