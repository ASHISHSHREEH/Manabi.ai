"""The cross-site guard for cookie-authenticated writes. Pure logic, no app needed."""
from __future__ import annotations

import pytest

from app.services.csrf import is_cross_site_cookie_write

SITE = "https://manabi.example"
BASE = {
    "method": "POST",
    "origin": "https://evil.example",
    "host": "api.example",
    "has_session_cookie": True,
    "has_bearer": False,
    "allowed_origins": [SITE],
    "allowed_origin_regex": r"^https?://localhost(:\d+)?$",
}


@pytest.mark.parametrize("origin", ["https://evil.example", "null", SITE + ".evil.example"])
def test_unknown_origin_is_blocked(origin):
    assert is_cross_site_cookie_write(**{**BASE, "origin": origin})


@pytest.mark.parametrize(
    "change",
    [
        {"origin": SITE},
        {"origin": "http://localhost:3000"},
        {"origin": "https://api.example"},  # same host as the API
        {"origin": None},  # not a browser
        {"has_bearer": True},
        {"has_session_cookie": False},
        {"method": "GET"},
        {"method": "OPTIONS"},
    ],
)
def test_real_use_is_allowed(change):
    assert not is_cross_site_cookie_write(**{**BASE, **change})
