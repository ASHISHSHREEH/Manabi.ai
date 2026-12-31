"""The student's own settings page: password, email, other devices and saved preferences."""
from __future__ import annotations

from sqlalchemy import select

from app.models import User
from tests.test_admin import _admin_login, _student_token, env  # noqa: F401  (shared fixture)

EMAIL = "student@manabi.jp"
OLD = "studentpass1"
NEW = "a-brand-new-one"


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _login(client, email: str, password: str):
    return client.post("/api/v1/auth/login", json={"email": email, "password": password})


def _me(client, headers) -> int:
    return client.get("/api/v1/progress/me", headers=headers).status_code


def _change_password(client, headers, current: str, new: str):
    return client.post(
        "/api/v1/account/password",
        headers=headers,
        json={"current_password": current, "new_password": new},
    )


def _change_email(client, headers, email: str, password: str = OLD):
    return client.post(
        "/api/v1/account/email",
        headers=headers,
        json={"current_password": password, "new_email": email},
    )


def _save(client, headers, **settings):
    return client.patch("/api/v1/progress/settings", headers=headers, json=settings)


def test_changing_the_password_keeps_this_device_and_signs_out_the_others(env):  # noqa: F811
    client, _ = env
    here = _bearer(_student_token(client))
    phone = _bearer(_login(client, EMAIL, OLD).json()["token"])
    client.cookies.clear()
    bystander = _bearer(_student_token(client, email="other@manabi.jp"))
    client.cookies.clear()

    account = client.get("/api/v1/account", headers=here).json()
    assert account["email"] == EMAIL
    assert account["other_devices"] == 1

    resp = _change_password(client, here, OLD, NEW)
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"signed_out": 1}
    assert _me(client, here) == 200
    assert _me(client, phone) == 401
    assert _me(client, bystander) == 200
    assert _login(client, EMAIL, OLD).status_code == 401
    assert _login(client, EMAIL, NEW).status_code == 200


def test_refused_password_changes_change_nothing(env):  # noqa: F811
    client, _ = env
    here = _bearer(_student_token(client))
    phone = _bearer(_login(client, EMAIL, OLD).json()["token"])
    client.cookies.clear()

    assert _change_password(client, here, "not-my-password", NEW).status_code == 400
    assert _change_password(client, here, OLD, "short").status_code == 422
    assert _change_password(client, here, OLD, OLD).status_code == 422
    assert _change_password(client, {}, OLD, NEW).status_code == 401
    assert _me(client, phone) == 200
    assert _login(client, EMAIL, OLD).status_code == 200


def test_the_current_password_cannot_be_guessed_without_limit(env):  # noqa: F811
    client, _ = env
    here = _bearer(_student_token(client))
    codes = [_change_password(client, here, f"guess-{i}", NEW).status_code for i in range(11)]
    assert codes == [400] * 10 + [429]


def test_changing_the_email(env):  # noqa: F811
    client, _ = env
    here = _bearer(_student_token(client))
    _student_token(client, email="taken@manabi.jp")
    client.cookies.clear()

    assert _change_email(client, here, "new@manabi.jp", "wrong-password").status_code == 400
    assert _change_email(client, here, "not-an-email").status_code == 422
    assert _change_email(client, here, "TAKEN@manabi.jp").status_code == 409
    assert client.get("/api/v1/account", headers=here).json()["email"] == EMAIL

    resp = _change_email(client, here, "  New@Manabi.jp ")
    assert resp.status_code == 200, resp.text
    assert resp.json()["email"] == "new@manabi.jp"
    assert _me(client, here) == 200
    assert _login(client, EMAIL, OLD).status_code == 401
    assert _login(client, "new@manabi.jp", OLD).status_code == 200


def test_an_admin_email_is_not_changed_here(env):  # noqa: F811
    client, Session = env
    admin = _bearer(_admin_login(client, Session)[0])
    assert _change_email(client, admin, "new@manabi.jp", "adminpass123").status_code == 403


def test_sign_out_other_devices(env):  # noqa: F811
    client, _ = env
    here = _bearer(_student_token(client))
    others = [_bearer(_login(client, EMAIL, OLD).json()["token"]) for _ in range(2)]
    client.cookies.clear()

    resp = client.post("/api/v1/account/sign-out-others", headers=here)
    assert resp.json() == {"signed_out": 2}
    assert [_me(client, h) for h in others] == [401, 401]
    assert _me(client, here) == 200
    assert client.get("/api/v1/account", headers=here).json()["other_devices"] == 0


def test_preferences_are_merged_and_survive_a_progress_reset(env):  # noqa: F811
    client, _ = env
    here = _bearer(_student_token(client))
    assert client.get("/api/v1/progress/me", headers=here).json()["preferences"] == {}

    _save(client, here, preferences={"furigana": False, "text_size": "large"})
    snap = _save(client, here, preferences={"language": "ne", "text_size": "xlarge"}, target_exam="N3")
    expected = {"furigana": False, "text_size": "xlarge", "language": "ne"}
    assert snap.json()["preferences"] == expected

    snap = client.post("/api/v1/progress/reset", headers=here).json()
    assert snap["preferences"] == expected
    assert snap["target_exam"] == "N3"


def test_unknown_preferences_are_refused(env):  # noqa: F811
    client, Session = env
    here = _bearer(_student_token(client))
    for bad in (
        {"text_size": "huge"},
        {"session_size": 1000},
        {"avatar_color": "red; background:url(x)"},
        {"role": "admin"},
    ):
        assert _save(client, here, preferences=bad).status_code == 422, bad
    with Session() as db:
        assert db.scalar(select(User).where(User.email == EMAIL)).preferences_json is None
