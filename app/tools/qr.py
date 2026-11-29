"""Decode QR codes in uploaded images (in code, not by Gemini, so links are read exactly)."""

import io
import logging

import zxingcpp
from PIL import Image, UnidentifiedImageError

log = logging.getLogger(__name__)
MAX_PIXELS = 20_000_000  # refuse absurdly large images (decompression bombs)


def decode_qr(image: bytes) -> list[str]:
    """Return the text of every QR code (and other barcodes) found in the image."""
    try:
        with Image.open(io.BytesIO(image)) as img:
            if img.width * img.height > MAX_PIXELS:
                return []
            codes = zxingcpp.read_barcodes(img.convert("RGB"))
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        log.warning("QR decode failed: %s", exc)
        return []
    return list(dict.fromkeys(c.text.strip() for c in codes if c.text.strip()))
