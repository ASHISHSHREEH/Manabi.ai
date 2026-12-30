"""A class behind one address (the test client always has the same one) must not be refused,
and password guessing from that address must still be."""
from __future__ import annotations

from tests.test_mock_engine import client  # noqa: F401  (shared fixture)

GOOD = "password-1"


def _register(client, i: int) -> dict[str, str]:  # noqa: F811
    r = client.post(
        "/api/v1/auth/register",
        json={"email": f"class{i}@manabi.jp", "password": GOOD, "display_name": f"S{i}"},
    )
    client.cookies.clear()
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def _login(client, email: str, password: str) -> int:  # noqa: F811
    status = client.post(
        "/api/v1/auth/login", json={"email": email, "password": password}
    ).status_code
    client.cookies.clear()
    return status


def _index(client, headers=None) -> int:  # noqa: F811
    return client.get("/api/v1/practice/index", headers=headers or {}).status_code


def test_one_busy_student_does_not_use_up_a_classmates_budget(client):  # noqa: F811
    busy, classmate = _register(client, 1), _register(client, 2)
    assert [_index(client, busy) for _ in range(31)] == [200] * 30 + [429]
    assert _index(client, classmate) == 200
    assert _index(client) == 200


def test_made_up_tokens_share_the_guest_budget(client):  # noqa: F811
    codes = [_index(client, {"Authorization": f"Bearer fake-{i}"}) for i in range(201)]
    assert codes == [200] * 200 + [429]


def test_only_failed_logins_use_up_the_address(client):  # noqa: F811
    for i in range(8):
        _register(client, i)
    # 70 good sign-ins within a minute: more than the 60 failures allowed.
    for n in range(70):
        assert _login(client, f"class{n % 8}@manabi.jp", GOOD) == 200
    # Trying one password on many accounts stops at 60, even for a right password after that.
    assert [_login(client, f"nobody{n}@manabi.jp", "guess") for n in range(61)] == [401] * 60 + [429]
    assert _login(client, "class0@manabi.jp", GOOD) == 429
