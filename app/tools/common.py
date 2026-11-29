"""Shared helpers for the verification tools.

Every tool returns a plain dict (JSON-safe, so ADK can pass it to Gemini) shaped like:
    {"tool": "...", "status": "<code the rule engine reads>", "summary": "...", ...details}
Tools report facts only. The rule engine decides the verdict.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

from app.data.models import EvidenceLinked
from app.data.repository import Repository, get_repository

_override: Repository | None = None


def repo() -> Repository:
    return _override or get_repository()


@contextmanager
def use_repository(repository: Repository) -> Iterator[None]:
    """Make the tools use another repository (tests, or a Firestore one later)."""
    global _override
    previous, _override = _override, repository
    try:
        yield
    finally:
        _override = previous


def evidence_refs(record: EvidenceLinked) -> list[dict[str, Any]]:
    return [
        {
            "id": e.id,
            "publisher": e.publisher,
            "url": e.url,
            "review_status": e.review_status,
            "last_verified_at": e.last_verified_at.isoformat() if e.last_verified_at else None,
            "directly_fetched": e.directly_fetched,
        }
        for e in repo().evidence_for(record)
    ]


def result(tool: str, status: str, summary: str, **details: Any) -> dict[str, Any]:
    return {"tool": tool, "status": status, "summary": summary, **details}
