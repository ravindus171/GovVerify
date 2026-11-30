"""Rate limits.

1. Per-client API limit on the endpoints that use Gemini (stops one person draining the quota).
2. Gemini pacer: queues model calls so we stay under the key's requests-per-minute limit
   instead of hitting 429 errors (free tier gemini-2.5-flash = 5 per minute).
"""

import asyncio
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request

from app.config import settings


class SlidingWindow:
    def __init__(self, limit: int, window_seconds: float) -> None:
        self.limit = limit
        self.window = window_seconds
        self.hits: dict[str, deque[float]] = defaultdict(deque)

    def hit(self, key: str, now: float | None = None) -> float | None:
        """Record a hit. Returns seconds to wait if over the limit (hit not recorded)."""
        if self.limit <= 0:
            return None
        now = time.monotonic() if now is None else now
        q = self.hits[key]
        while q and q[0] <= now - self.window:
            q.popleft()
        if len(q) >= self.limit:
            return q[0] + self.window - now
        q.append(now)
        return None

    def reset(self) -> None:
        self.hits.clear()


per_minute = SlidingWindow(settings.rate_limit_per_minute, 60)
per_hour = SlidingWindow(settings.rate_limit_per_hour, 3600)


def client_key(request: Request) -> str:
    if settings.trust_proxy_headers:  # e.g. behind Cloud Run's load balancer
        forwarded = request.headers.get("x-forwarded-for", "")
        if forwarded:
            return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


async def limit_requests(request: Request) -> None:
    """FastAPI dependency for endpoints that call Gemini."""
    key = client_key(request)
    for window in (per_minute, per_hour):
        wait = window.hit(key)
        if wait is not None:
            raise HTTPException(
                429,
                "Too many checks from this device. Please wait and try again.",
                headers={"Retry-After": str(int(wait) + 1)},
            )


class GeminiBusyError(RuntimeError):
    pass


class GeminiPacer:
    """Keeps model calls under N per minute by waiting for a free slot."""

    def __init__(self, per_minute: int, max_wait: float) -> None:
        self.per_minute = per_minute
        self.max_wait = max_wait
        self.calls: deque[float] = deque()

    async def acquire(self) -> None:
        if self.per_minute <= 0:
            return
        # No lock needed: one event loop, and no await between the check and the append.
        deadline = time.monotonic() + self.max_wait
        while True:
            now = time.monotonic()
            while self.calls and self.calls[0] <= now - 60:
                self.calls.popleft()
            if len(self.calls) < self.per_minute:
                self.calls.append(now)
                return
            wait = self.calls[0] + 60 - now + 0.05
            if now + wait > deadline:
                raise GeminiBusyError("Gemini is busy right now. Please try again shortly.")
            await asyncio.sleep(wait)


gemini_pacer = GeminiPacer(settings.gemini_requests_per_minute, settings.gemini_max_wait_seconds)


async def pace_model_call(callback_context, llm_request) -> None:
    """ADK before_model_callback: wait for a Gemini slot before every model call."""
    await gemini_pacer.acquire()
