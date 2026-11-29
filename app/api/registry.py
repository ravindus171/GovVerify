"""Read-only registry endpoints: services and guidance (for the frontend's browse pages)."""

from typing import Any

from fastapi import APIRouter, HTTPException, Query

from app.tools import get_guidance, lookup_procedure
from app.tools.common import evidence_refs, repo

router = APIRouter(prefix="/api", tags=["registry"])


def _service_summary(s) -> dict[str, Any]:
    inst = repo().get_institution(s.institution_id)
    return {
        "id": s.id,
        "name": s.name,
        "institution": {"id": s.institution_id, "name": inst.name if inst else None},
        "coverage": s.coverage,
        "reference_url": s.reference_url,
        "review_status": s.review_status,
    }


@router.get("/services")
def list_services() -> list[dict[str, Any]]:
    """Services in the evidence registry (approved only, unless dev mode)."""
    return [_service_summary(s) for s in repo().list_services()]


@router.get("/services/{service_id}")
def get_service(service_id: str) -> dict[str, Any]:
    """One service with its documented procedure, channels and scam advisories."""
    r = repo()
    service = r.get_service(service_id)
    if service is None:
        raise HTTPException(404, "Service not found.")
    procedure = lookup_procedure(service_id)
    return {
        **_service_summary(service),
        "procedure": {k: procedure.get(k, []) for k in
                      ("procedures", "fees", "contradictions", "unresolved")},
        "channels": [
            {
                "id": c.id,
                "kind": c.kind,
                "purpose": c.purpose,
                "destination": c.destination,
                "scope": c.scope,
                "evidence": evidence_refs(c),
            }
            for c in r.channels_for_service(service_id)
        ],
        "advisories": [
            {"id": a.id, "summary": a.summary, "evidence": evidence_refs(a)}
            for a in r.advisories_for_service(service_id)
        ],
        "evidence": evidence_refs(service),
    }  # fmt: skip


@router.get("/guidance")
def guidance(scenario: str = Query("", description="Leave empty for all.")) -> dict[str, Any]:
    """Official next steps and reporting contacts."""
    res = get_guidance(scenario)
    if res["status"] == "unknown_scenario":
        raise HTTPException(400, res)
    return res
