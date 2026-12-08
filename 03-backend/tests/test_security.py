"""Wave 1 security hardening: CORS origin gating, trusted client-IP resolution, and
rate-limiter key hygiene. These are unit-level so they stay fast and deterministic
(no PBKDF2 login loops, no wall-clock sleeps)."""
from __future__ import annotations

import re
import time

import pytest
from fastapi import HTTPException

from app.services import rate_limit as rl
from app.services.rate_limit import SlidingWindowRateLimiter, client_key


class _FakeClient:
    def __init__(self, host: str | None) -> None:
        self.host = host


class _FakeRequest:
    """Minimal stand-in for starlette Request: just .headers and .client."""

    def __init__(self, headers: dict[str, str] | None = None, host: str | None = "1.2.3.4") -> None:
        self.headers = headers or {}
        self.client = _FakeClient(host) if host is not None else None


# --- client_key: X-Forwarded-For must never be trusted -----------------------------

def test_client_key_ignores_spoofed_forwarded_for():
    # Two requests from the same socket peer with different (attacker-set) XFF values
    # must resolve to the SAME key, so rotating the header can't dodge the limit.
    r1 = _FakeRequest(headers={"x-forwarded-for": "9.9.9.9"}, host="1.2.3.4")
    r2 = _FakeRequest(headers={"x-forwarded-for": "8.8.8.8"}, host="1.2.3.4")
    assert client_key(r1) == client_key(r2) == "1.2.3.4"


def test_client_key_uses_trusted_header_when_configured(monkeypatch):
    monkeypatch.setattr(rl, "CLIENT_IP_HEADER", "CF-Connecting-IP")
    r = _FakeRequest(
        headers={"CF-Connecting-IP": "5.6.7.8", "x-forwarded-for": "9.9.9.9"},
        host="1.2.3.4",
    )
    assert client_key(r) == "5.6.7.8"


def test_client_key_falls_back_to_peer_when_trusted_header_absent(monkeypatch):
    # Direct-to-origin request that bypassed the edge: trust the socket, not XFF.
    monkeypatch.setattr(rl, "CLIENT_IP_HEADER", "CF-Connecting-IP")
    r = _FakeRequest(headers={"x-forwarded-for": "9.9.9.9"}, host="1.2.3.4")
    assert client_key(r) == "1.2.3.4"


def test_client_key_unknown_when_no_peer():
    r = _FakeRequest(headers={}, host=None)
    assert client_key(r) == "unknown"


# --- limiter: window behaviour + unbounded-map fix ---------------------------------

def test_limiter_blocks_after_max_and_keys_are_independent():
    lim = SlidingWindowRateLimiter(max_requests=2, window_seconds=60)
    lim.check("a")
    lim.check("a")
    with pytest.raises(HTTPException) as exc:
        lim.check("a")
    assert exc.value.status_code == 429
    # A different key has its own budget.
    lim.check("b")


def test_sweep_evicts_fully_expired_keys_but_keeps_active_ones():
    lim = SlidingWindowRateLimiter(max_requests=5, window_seconds=60)
    lim.check("fresh")
    # Inject a key whose only hit is far outside the window.
    lim._hits["ghost"].append(time.monotonic() - 10_000)
    assert "ghost" in lim._hits

    lim._sweep_expired(time.monotonic() - 60)

    assert "ghost" not in lim._hits
    assert "fresh" in lim._hits


def test_check_runs_periodic_sweep():
    lim = SlidingWindowRateLimiter(max_requests=5, window_seconds=60)
    lim._SWEEP_EVERY = 2
    lim._hits["ghost"].append(time.monotonic() - 10_000)

    lim.check("live")  # ops=1, no sweep yet
    assert "ghost" in lim._hits
    lim.check("live")  # ops=2 -> sweep -> stale key dropped
    assert "ghost" not in lim._hits


# --- CORS: public-platform wildcards off unless DEV_PREVIEW -------------------------

def test_cors_regex_excludes_public_platforms_by_default():
    # Tests run with DEV_PREVIEW unset, i.e. the production posture.
    from app.config import CORS_ORIGIN_REGEX

    pat = re.compile(CORS_ORIGIN_REGEX)
    assert pat.match("http://localhost:3000")
    assert pat.match("http://192.168.1.50:3000")
    assert pat.match("http://127.0.0.1:8080")
    # Any site anyone can deploy must NOT be trusted for credentialed requests.
    assert not pat.match("https://evil.vercel.app")
    assert not pat.match("https://attacker.trycloudflare.com")


# --- TOTP: matched-step is what the login replay guard keys on ----------------------

def test_totp_matched_step_is_deterministic_and_monotonic():
    from app.services.totp import generate_totp_secret, totp_matched_step, totp_now

    secret = generate_totp_secret()
    now = 1_000_000  # fixed moment -> deterministic step
    code = totp_now(secret, now=now)

    step = totp_matched_step(secret, code, now=now)
    assert step == now // 30
    # Same code at the same moment resolves to the same step, so a guard storing the last
    # accepted step will reject the second use (step <= last_step).
    assert totp_matched_step(secret, code, now=now) == step
    # The next window's code resolves to a strictly greater step.
    later = now + 30
    step2 = totp_matched_step(secret, totp_now(secret, now=later), now=later)
    assert step2 == step + 1

    # Garbage / empty never matches.
    assert totp_matched_step(secret, "nope", now=now) is None
    assert totp_matched_step("", code, now=now) is None
