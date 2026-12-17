"""Per-question grade tokens for the public practice API.

/practice/session hands out a short-lived HMAC token with every question it serves.
/practice/grade only reveals an answer key for a question the caller was actually served
(token bound to that question id, not expired). This stops the old pattern of reading
every id from /practice/index and grading them all without ever opening a session.

The secret is PRACTICE_TOKEN_SECRET when set; otherwise it is derived from DATABASE_URL,
which is already a deploy secret and is stable across restarts (Render's free plan
restarts often, and a per-process random secret would break open practice sessions).
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import time

from app.config import DATABASE_URL

TOKEN_TTL_SECONDS = 6 * 60 * 60


def _secret() -> bytes:
    explicit = os.getenv("PRACTICE_TOKEN_SECRET", "").strip()
    if explicit:
        return explicit.encode()
    return hashlib.sha256(f"manabi-practice-token:{DATABASE_URL}".encode()).digest()


def _sign(message: bytes) -> str:
    mac = hmac.new(_secret(), message, hashlib.sha256).digest()[:18]
    return base64.urlsafe_b64encode(mac).decode().rstrip("=")


def issue_grade_token(question_id: str, now: float | None = None) -> str:
    exp = int((now if now is not None else time.time()) + TOKEN_TTL_SECONDS)
    return f"{exp}.{_sign(f'{question_id}|{exp}'.encode())}"


def verify_grade_token(question_id: str, token: str | None, now: float | None = None) -> bool:
    if not token or len(token) > 128 or "." not in token:
        return False
    exp_raw, sig = token.split(".", 1)
    if not exp_raw.isdigit():
        return False
    if int(exp_raw) < (now if now is not None else time.time()):
        return False
    return hmac.compare_digest(sig, _sign(f"{question_id}|{exp_raw}".encode()))
