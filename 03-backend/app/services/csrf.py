"""Blocks other websites from using a signed-in student's session cookie.

In production the cookie is SameSite=None (frontend and API are on different domains), so
the browser also attaches it to a form that some OTHER website submits to this API. CORS
only stops that site reading the reply; a body-less POST such as /progress/reset would still
run. Browsers always send the real Origin on such requests, so an unknown Origin is refused.
"""
from __future__ import annotations

import re
from collections.abc import Collection
from urllib.parse import urlsplit

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def is_cross_site_cookie_write(
    *,
    method: str,
    origin: str | None,
    host: str | None,
    has_session_cookie: bool,
    has_bearer: bool,
    allowed_origins: Collection[str],
    allowed_origin_regex: str,
) -> bool:
    if method.upper() in SAFE_METHODS or not has_session_cookie:
        return False
    # Another site cannot set the Authorization header, and tools like curl send no Origin.
    if has_bearer or not origin:
        return False
    if origin in allowed_origins or re.fullmatch(allowed_origin_regex, origin):
        return False
    # Same-origin deployment (frontend and API behind one host).
    return urlsplit(origin).netloc != (host or "")
