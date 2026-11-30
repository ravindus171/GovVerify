"""Check an SMS sender name against documented sender identities."""

from typing import Any

from app.tools.common import evidence_refs, repo, result

# Services paid through GovPay share GovPay's confirmation messages.
_SHARED_IDENTITIES = {"traffic": "govpay_general"}


def check_sender_identity(service_id: str, sender: str = "") -> dict[str, Any]:
    """Check whether a message's sender name or number matches a documented official sender.

    Args:
        service_id: Service ID from lookup_service.
        sender: The SMS sender ID, number or account name shown on the message, if visible.

    Returns:
        status "sender_matches", "sender_mismatch", "identifier_unavailable" (official sources
        describe these messages but do not publish the exact sender, so the sender cannot prove
        anything) or "no_sender_on_record". Sender names can be spoofed, so even a match is
        never proof that a message is genuine.
    """
    r = repo()
    identities = r.sender_identities_for_service(service_id)
    if not identities and service_id in _SHARED_IDENTITIES:
        identities = r.sender_identities_for_service(_SHARED_IDENTITIES[service_id])
    if not identities:
        return result(
            "check_sender_identity",
            "no_sender_on_record",
            "No documented sender identity for this service.",
            sender=sender,
        )

    info = [
        {
            "id": s.id,
            "channel": s.channel,
            "purpose": s.purpose,
            "exact_sender_id": s.exact_sender_id,
            "status": s.status,
            "evidence": evidence_refs(s),
        }
        for s in identities
    ]
    known = [s.exact_sender_id for s in identities if s.exact_sender_id]
    if not known:
        return result(
            "check_sender_identity",
            "identifier_unavailable",
            "Official sources say confirmation messages are sent, but the exact sender name "
            "is not published, so the sender name cannot prove the message is genuine.",
            sender=sender,
            identities=info,
        )
    if sender and sender.strip().lower() in {k.lower() for k in known}:
        return result(
            "check_sender_identity",
            "sender_matches",
            "The sender name matches a documented sender. Sender names can be faked, so this "
            "is not proof on its own.",
            sender=sender,
            identities=info,
        )
    return result(
        "check_sender_identity",
        "sender_mismatch",
        "The sender name does not match the documented sender.",
        sender=sender,
        identities=info,
    )
