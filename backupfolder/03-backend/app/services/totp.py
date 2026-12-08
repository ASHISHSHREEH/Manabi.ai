"""RFC 6238 TOTP (and RFC 4226 HOTP) using only the standard library.

Compatible with Google Authenticator, Authy, 1Password, etc. (SHA-1, 6 digits,
30-second period). Kept dependency-free deliberately — see root CLAUDE.md "grow
infrastructure only when a real requirement appears".
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

_PERIOD = 30
_DIGITS = 6


def generate_totp_secret() -> str:
    """Return a fresh base32 secret (160 bits) with no padding, authenticator-ready."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def _hotp(secret_b32: str, counter: int, digits: int = _DIGITS) -> str:
    padding = "=" * ((8 - len(secret_b32) % 8) % 8)
    key = base64.b32decode(secret_b32.upper() + padding)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code = (struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF) % (10**digits)
    return str(code).zfill(digits)


def totp_now(secret_b32: str, now: int | None = None) -> str:
    """Current TOTP code — used by the setup CLI and tests."""
    moment = int(time.time()) if now is None else now
    return _hotp(secret_b32, moment // _PERIOD)


def verify_totp(
    secret_b32: str,
    code: str,
    *,
    window: int = 1,
    now: int | None = None,
) -> bool:
    """Verify a code allowing +/- ``window`` steps for clock drift. Constant-time compare."""
    if not secret_b32 or not code:
        return False
    cleaned = code.strip().replace(" ", "")
    if not cleaned.isdigit():
        return False
    moment = int(time.time()) if now is None else now
    counter = moment // _PERIOD
    expected = cleaned.zfill(_DIGITS)
    for drift in range(-window, window + 1):
        if hmac.compare_digest(_hotp(secret_b32, counter + drift), expected):
            return True
    return False


def provisioning_uri(secret_b32: str, account: str, issuer: str = "Manabi Prep") -> str:
    """otpauth:// URI for QR provisioning in an authenticator app."""
    label = quote(f"{issuer}:{account}")
    return (
        f"otpauth://totp/{label}"
        f"?secret={secret_b32}&issuer={quote(issuer)}&digits={_DIGITS}&period={_PERIOD}"
    )
