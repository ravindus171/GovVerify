"""Registry lookups: institution, service, procedure rules."""

import re
from typing import Any

from rapidfuzz import fuzz, process

from app.tools.common import evidence_refs, repo, result
from app.tools.urls import parse_url

# Extra search words per service ID (how citizens actually describe them).
SERVICE_SEARCH_ALIASES: dict[str, list[str]] = {
    "traffic": ["traffic fine", "spot fine", "police fine", "fine payment", "driving offence"],
    "govpay_general": ["govpay", "government payment", "gov pay"],
    "clearance": ["police clearance", "police report", "clearance certificate"],
    "passport": ["passport", "travel document", "immigration"],
    "revenue": ["revenue licence", "vehicle licence", "license renewal", "erl"],
    "cmc_rates": ["rates", "municipal", "colombo municipal council", "assessment tax"],
    "water_bill": ["water bill", "water board", "nwsdb"],
    "electricity": ["electricity bill", "ceb", "light bill", "power bill"],
}

MATCH_THRESHOLD = 75
AMBIGUITY_MARGIN = 5

# Words too common in institution names to tell them apart ("Ministry of ...").
_GENERIC_WORDS = {
    "ministry", "of", "the", "department", "sri", "lanka", "and", "national", "government",
}  # fmt: skip


def _core_words(text: str) -> str:
    return " ".join(w for w in text.lower().split() if w not in _GENERIC_WORDS)


def lookup_institution(query: str) -> dict[str, Any]:
    """Find a Sri Lankan government institution in the evidence registry.

    Args:
        query: Institution name, alias (e.g. "Sri Lanka Police", "GovPay") or a website host/URL.

    Returns:
        status "found" with the institution's name, aliases and official hosts seen in
        sources, or "not_found". A found host is not proof a specific link is authorised.
    """
    r = repo()
    inst = r.find_institution_by_name(query)
    matched_by = "name"
    if inst is None and "." in query:
        parsed = parse_url(query)
        inst = r.find_institution_by_host(parsed.host) if parsed else None
        matched_by = "host"
    if inst is None and _core_words(query):
        choices = {i.id: _core_words(" ".join([i.name, *i.aliases])) for i in r.list_institutions()}
        best = (
            process.extractOne(_core_words(query), choices, scorer=fuzz.token_set_ratio)
            if choices
            else None
        )
        if best and best[1] >= MATCH_THRESHOLD:
            inst, matched_by = r.get_institution(best[2]), "fuzzy_name"
    if inst is None:
        return result("lookup_institution", "not_found", f"No institution matches '{query}'.")
    return result(
        "lookup_institution",
        "found",
        f"Matched {inst.name} by {matched_by}.",
        matched_by=matched_by,
        institution={
            "id": inst.id,
            "name": inst.name,
            "aliases": inst.aliases,
            "observed_hosts": inst.observed_hosts,
            "review_status": inst.review_status,
        },
        services=[{"id": s.id, "name": s.name} for s in r.list_services(inst.id)],
        evidence=evidence_refs(inst),
    )


def lookup_service(query: str) -> dict[str, Any]:
    """Identify which government service a message is about.

    Args:
        query: Short English description, e.g. "traffic fine payment" or "CEB electricity bill".

    Returns:
        status "matched" with the service, "ambiguous" with candidates, or "not_found".
    """
    r = repo()
    services = r.list_services()
    if not services:
        return result("lookup_service", "not_found", "No approved services in the registry.")

    q = query.strip().lower()
    scores: dict[str, float] = {}
    for s in services:
        texts = [s.id.replace("_", " "), s.name, *SERVICE_SEARCH_ALIASES.get(s.id, [])]
        # Token-set similarity treats a generic subset such as "payment" as a perfect
        # match for "government payment". Require a complete service phrase, or a
        # close match to the whole query, rather than matching an institution alone.
        best = max(fuzz.ratio(q, t.lower()) for t in texts)
        if any(re.search(r"(?<!\w)" + re.escape(t.lower()) + r"(?!\w)", q) for t in texts):
            best = max(best, 95)
        scores[s.id] = best

    ranked = sorted(scores.items(), key=lambda kv: kv[1], reverse=True)
    candidates = [
        {"id": sid, "name": r.get_service(sid).name, "score": round(score)}
        for sid, score in ranked[:3]
        if score >= MATCH_THRESHOLD - 15
    ]
    top_id, top_score = ranked[0]
    second = ranked[1][1] if len(ranked) > 1 else 0
    if top_score < MATCH_THRESHOLD:
        return result(
            "lookup_service", "not_found", f"No service matches '{query}'.", candidates=candidates
        )
    if top_score - second < AMBIGUITY_MARGIN:
        return result(
            "lookup_service",
            "ambiguous",
            "Several services match; ask the citizen which one.",
            candidates=candidates,
        )
    s = r.get_service(top_id)
    return result(
        "lookup_service",
        "matched",
        f"Matched service: {s.name}.",
        service={
            "id": s.id,
            "name": s.name,
            "institution_id": s.institution_id,
            "reference_url": s.reference_url,
            "coverage": s.coverage,
            "review_status": s.review_status,
        },
        evidence=evidence_refs(s),
    )


def lookup_procedure(service_id: str) -> dict[str, Any]:
    """Get the officially documented procedure rules for a service.

    Args:
        service_id: Service ID from lookup_service (e.g. "traffic").

    Returns:
        Rules grouped as procedures, fees, contradictions (what official sources say is NOT
        how the service works) and unresolved points. A missing rule is not a contradiction.
    """
    r = repo()
    service = r.get_service(service_id)
    if service is None:
        return result("lookup_procedure", "unknown_service", f"Unknown service '{service_id}'.")
    rules = r.rules_for_service(service_id)
    if not rules:
        return result(
            "lookup_procedure",
            "no_approved_rules",
            f"No approved procedure rules for {service.name}; cannot confirm or contradict.",
            coverage=service.coverage,
        )

    grouped: dict[str, list[dict[str, Any]]] = {
        "procedure": [],
        "fee": [],
        "contradiction": [],
        "unresolved": [],
    }
    for rule in rules:
        grouped.setdefault(rule.kind, []).append(
            {
                "id": rule.id,
                "claim": rule.claim,
                "conditions": rule.conditions,
                "amount_lkr": rule.amount_lkr,
                "charge_type": rule.charge_type,
                "review_status": rule.review_status,
                "enabled": rule.enabled,
                "evidence": evidence_refs(rule),
            }
        )
    status = "unresolved_points" if grouped["unresolved"] else "documented"
    return result(
        "lookup_procedure",
        status,
        f"{len(rules)} rule(s) on record for {service.name}.",
        service_id=service_id,
        coverage=service.coverage,
        procedures=grouped["procedure"],
        fees=grouped["fee"],
        contradictions=grouped["contradiction"],
        unresolved=grouped["unresolved"],
    )
