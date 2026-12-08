from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from collections.abc import Callable

from fastapi import HTTPException, Request, status

from app.config import CLIENT_IP_HEADER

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

    # How many check() calls between sweeps of fully-expired keys. A key is only ever
    # created by a real request, so this bounds the map to keys seen within roughly the
    # last window; without it, every distinct client key would live forever.
    _SWEEP_EVERY = 1000

    def __init__(self, max_requests: int, window_seconds: float) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()
        self._ops_since_sweep = 0

    def _sweep_expired(self, cutoff: float) -> None:
        """Drop keys whose most recent hit is older than the window — their deques would
        trim to empty on next access anyway, so they hold no live state. Caller holds the
        lock. O(keys), run only every _SWEEP_EVERY ops so it stays amortized-cheap."""
        stale = [k for k, dq in self._hits.items() if not dq or dq[-1] < cutoff]
        for k in stale:
            del self._hits[k]

    def check(self, key: str) -> None:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            self._ops_since_sweep += 1
            if self._ops_since_sweep >= self._SWEEP_EVERY:
                self._ops_since_sweep = 0
                self._sweep_expired(cutoff)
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
    """Per-client identity for rate limiting.

    Deliberately does NOT trust X-Forwarded-For: clients can send it themselves and
    platforms like Render keep the client-supplied value, so the leftmost entry is
    attacker-controlled and the rightmost is the platform's own proxy. Instead, when
    CLIENT_IP_HEADER names an edge-set, unspoofable header (e.g. CF-Connecting-IP on
    Render) we trust exactly that; otherwise we fall back to the socket peer, which is
    correct for local dev and any direct-to-origin deployment.
    """
    if CLIENT_IP_HEADER:
        trusted = request.headers.get(CLIENT_IP_HEADER)
        if trusted and trusted.strip():
            return trusted.strip()
    return request.client.host if request.client else "unknown"


def rate_limit(max_requests: int, window_seconds: float, scope: str) -> Callable[[Request], None]:
    """Build a FastAPI dependency that enforces ``max_requests`` per ``window_seconds``
    per client, isolated under ``scope`` so different endpoints don't share a budget."""
    limiter = SlidingWindowRateLimiter(max_requests, window_seconds)
    _ALL_LIMITERS.append(limiter)

    def dependency(request: Request) -> None:
        limiter.check(f"{scope}:{client_key(request)}")

    return dependency
