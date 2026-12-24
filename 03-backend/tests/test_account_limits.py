"""Sign-in limits: strict per account, roomy enough for a class behind one address."""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi import HTTPException

from app.routers.auth import _account_login_rl
from tests.test_mock_engine import client  # noqa: F401  (shared fixture)

BACKEND = Path(__file__).resolve().parent.parent


def test_one_account_is_limited_without_blocking_classmates(client):  # noqa: F811
    def login(email: str) -> int:
        return client.post(
            "/api/v1/auth/login", json={"email": email, "password": "wrong-pass"}
        ).status_code

    assert [login("target@manabi.jp") for _ in range(10)] == [401] * 10
    assert login("target@manabi.jp") == 429
    # Same address, different student.
    assert login("classmate@manabi.jp") == 401


def test_account_budget_is_separate_per_address():
    for _ in range(10):
        _account_login_rl.check("auth_login_account:1.1.1.1:a@b.jp")
    with pytest.raises(HTTPException):
        _account_login_rl.check("auth_login_account:1.1.1.1:a@b.jp")
    # A stranger cannot lock the real student out from another address.
    _account_login_rl.check("auth_login_account:2.2.2.2:a@b.jp")


@pytest.mark.parametrize(
    "env, expected",
    [({"RENDER": "true"}, "CF-Connecting-IP"), ({}, "None"),
     ({"RENDER": "true", "CLIENT_IP_HEADER": "X-Real"}, "X-Real")],
)
def test_client_ip_header_default(env, expected):
    clean = {k: v for k, v in os.environ.items() if k not in {"RENDER", "CLIENT_IP_HEADER"}}
    out = subprocess.run(
        [sys.executable, "-c", "from app.config import CLIENT_IP_HEADER as h; print(h)"],
        cwd=BACKEND, env={**clean, **env}, capture_output=True, text=True, check=True,
    )
    assert out.stdout.strip() == expected
