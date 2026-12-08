from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from collections.abc import Callable

from fastapi import HTTPException, Request, status

# Registry of every limiter created in this process, so tests can reset state between
# cases (the limiters are module-level singletons shared across requests by design).
_ALL_LIMITERS: list["SlidingWindowRateLimiter"] = []


def reset_rate_limiters() -> None:
    """Clear all limiter state. Intended for tests only, not request handling."""
    for limiter in _ALL_LIMITERS:
        with limiter._lock:
            limiter._hits.clear()


class SlidingWindowRateLimiter:
    """Process-local sliding-window limiter.

    Adequate for the single FastAPI process this platform runs today (see root
    CLAUDE.md: stay on one process until real concurrent load appears). If/when the
    app scales to multiple workers, swap this for a shared store (e.g. Redis) behind
    the same ``check`` interface.
    """

    def __init__(self, max_requests: int, window_seconds: float) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str) -> None:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            hits = self._hits[key]
            while hits and hits[0] < cutoff:
                hits.popleft()
            if len(hits) >= self.max_requests:
                retry_after = max(1, int(hits[0] + self.window_seconds - now) + 1)
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many requests. Please slow down and try again shortly.",
                    headers={"Retry-After": str(retry_after)},
                )
            hits.append(now)


def client_key(request: Request) -> str:
    """Best-effort per-client identity for rate limiting.

    Honors a single proxy hop via X-Forwarded-For; falls back to the socket peer.
    """
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first = forwarded.split(",")[0].strip()
        if first:
            return first
    return request.client.host if request.client else "unknown"


def rate_limit(max_requests: int, window_seconds: float, scope: str) -> Callable[[Request], None]:
    """Build a FastAPI dependency that enforces ``max_requests`` per ``window_seconds``
    per client, isolated under ``scope`` so different endpoints don't share a budget."""
    limiter = SlidingWindowRateLimiter(max_requests, window_seconds)
    _ALL_LIMITERS.append(limiter)

    def dependency(request: Request) -> None:
        limiter.check(f"{scope}:{client_key(request)}")

    return dependency
