"""Verification tools: plain Python functions over the evidence registry.

Pass INVESTIGATOR_TOOLS / HELPER_TOOLS to ADK agents as `tools=[...]`.
"""

from app.tools.advisories import match_advisories
from app.tools.campaigns import check_active_campaigns
from app.tools.channels import verify_channel
from app.tools.domains import detect_lookalike, verify_domain
from app.tools.freshness import check_freshness
from app.tools.guidance import get_guidance
from app.tools.lookup import lookup_institution, lookup_procedure, lookup_service
from app.tools.sender import check_sender_identity
from app.tools.web_risk import check_web_risk

INVESTIGATOR_TOOLS = [
    lookup_institution,
    lookup_service,
    lookup_procedure,
    verify_channel,
    verify_domain,
    detect_lookalike,
    check_web_risk,
    match_advisories,
    check_sender_identity,
    check_active_campaigns,
    check_freshness,
]
HELPER_TOOLS = [get_guidance, lookup_service, lookup_procedure]

__all__ = [
    "HELPER_TOOLS",
    "INVESTIGATOR_TOOLS",
    "check_active_campaigns",
    "check_freshness",
    "check_sender_identity",
    "check_web_risk",
    "detect_lookalike",
    "get_guidance",
    "lookup_institution",
    "lookup_procedure",
    "lookup_service",
    "match_advisories",
    "verify_channel",
    "verify_domain",
]
