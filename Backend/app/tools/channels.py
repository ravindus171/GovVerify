"""Check a claimed payment/application method against the service's authorised channels."""

from typing import Any

from app.tools.common import evidence_refs, repo, result
from app.tools.urls import parse_url

METHODS = {
    "bank_or_fintech_app": "Independently opened bank or fintech app (e.g. via GovPay)",
    "message_link": "A link sent in an SMS, WhatsApp, email or social media message",
    "website": "A website the citizen was told to visit",
    "card_on_website": "Entering card details directly on a web page",
    "qr_code": "Scanning a QR code",
    "phone_call": "Paying or sharing details over a phone call",
    "bank_transfer": "Bank-to-bank transfer",
    "in_person": "At an office or counter",
    "other": "Anything else",
}

# Channel kinds that cover each claimed method.
_KIND_FOR_METHOD = {"bank_or_fintech_app": "integrated_banking_or_fintech"}
# Methods that deliver a web destination, so a URL can be compared.
_WEB_METHODS = {"message_link", "website", "card_on_website", "qr_code"}


def _same_destination(url: str, destination: str) -> bool:
    a, b = parse_url(url), parse_url(destination)
    if not a or not b:
        return False
    return a.host.removeprefix("www.") == b.host.removeprefix("www.")


def verify_channel(service_id: str, method: str, url: str = "") -> dict[str, Any]:
    """Check whether the method a message asks you to use is an authorised channel.

    Args:
        service_id: Service ID from lookup_service (e.g. "traffic").
        method: One of bank_or_fintech_app, message_link, website, card_on_website, qr_code,
            phone_call, bank_transfer, in_person, other.
        url: The link or destination given in the message, if any.

    Returns:
        status:
          "matches_payment_channel"   - method is a documented payment channel
          "matches_discovery_reference" - URL host matches a published reference page
                                        (discovery only, NOT proof of payment authorisation)
          "not_listed"                - method/URL is not among the documented channels
                                        (not proof of fraud by itself)
          "no_channels_on_record"     - nothing to compare against
          "unknown_service" / "invalid_method"
    """
    method = method.strip().lower()
    res = _verify_channel(service_id, method, url)
    return {**res, "service_id": service_id, "method": method, "url": url}


def _verify_channel(service_id: str, method: str, url: str) -> dict[str, Any]:
    r = repo()
    if method not in METHODS:
        return result(
            "verify_channel",
            "invalid_method",
            f"Unknown method '{method}'.",
            allowed_methods=sorted(METHODS),
        )
    service = r.get_service(service_id)
    if service is None:
        return result("verify_channel", "unknown_service", f"Unknown service '{service_id}'.")
    channels = r.channels_for_service(service_id)
    if not channels:
        return result(
            "verify_channel",
            "no_channels_on_record",
            f"No approved channels for {service.name}; cannot confirm or contradict.",
        )

    payment_channels = [c for c in channels if c.purpose == "payment"]
    app_only_payment = bool(payment_channels) and all(
        c.destination is None for c in payment_channels
    )

    def channel_info(c) -> dict[str, Any]:
        return {
            "id": c.id,
            "kind": c.kind,
            "purpose": c.purpose,
            "destination": c.destination,
            "scope": c.scope,
            "review_status": c.review_status,
            "evidence": evidence_refs(c),
        }

    wanted_kind = _KIND_FOR_METHOD.get(method)
    for c in payment_channels:
        if wanted_kind and c.kind == wanted_kind:
            return result(
                "verify_channel",
                "matches_payment_channel",
                f"'{METHODS[method]}' is a documented payment channel for {service.name}.",
                channel=channel_info(c),
            )
        if url and c.destination and _same_destination(url, c.destination):
            return result(
                "verify_channel",
                "matches_payment_channel",
                f"The URL matches the documented payment destination for {service.name}.",
                channel=channel_info(c),
            )

    if url and method in _WEB_METHODS:
        for c in channels:
            if c.destination and _same_destination(url, c.destination):
                return result(
                    "verify_channel",
                    "matches_discovery_reference",
                    "URL host matches a published reference page. This is discovery only, "
                    "not proof that payment there is authorised.",
                    channel=channel_info(c),
                )

    note = "Not listed is not proof of fraud on its own."
    if method == "bank_transfer":
        note += " Bank transfers are a normal payment method; do not treat them as a scam sign."
    return result(
        "verify_channel",
        "not_listed",
        f"'{METHODS[method]}' is not among the documented channels for {service.name}.",
        payment_channels_are_app_only=app_only_payment,
        documented_channels=[channel_info(c) for c in channels],
        note=note,
    )
