"""An admin gives a student who forgot their password a new one."""
from __future__ import annotations

from sqlalchemy import select

from app.models import AdminActivityLog
from tests.test_admin import _admin_login, _student_token, env  # noqa: F401  (shared fixture)
from tests.test_rbac import _id_of, _login, _make_admin


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _login_status(client, password: str) -> int:
    return client.post(
        "/api/v1/auth/login", json={"email": "student@manabi.jp", "password": password}
    ).status_code


def test_reset_replaces_password_and_ends_sessions(env):  # noqa: F811
    client, Session = env
    student = _bearer(_student_token(client))
    admin = _bearer(_admin_login(client, Session)[0])
    student_id = _id_of(client, admin, "student@manabi.jp")

    resp = client.post(f"/api/v1/admin/users/{student_id}/reset-password", headers=admin)
    assert resp.status_code == 200, resp.text
    assert resp.headers["cache-control"] == "no-store"
    password = resp.json()["temporary_password"]

    assert client.get("/api/v1/progress/me", headers=student).status_code == 401
    assert _login_status(client, "studentpass1") == 401
    assert _login_status(client, password) == 200

    # Logged for the audit trail, without the password.
    with Session() as db:
        entry = db.scalar(
            select(AdminActivityLog).where(AdminActivityLog.action == "user.reset_password")
        )
        assert entry is not None
        assert password not in entry.summary


def test_reset_is_refused_for_admins_students_and_limited_roles(env):  # noqa: F811
    client, Session = env
    student = _bearer(_student_token(client))
    owner = _bearer(_admin_login(client, Session)[0])
    analyst_secret = _make_admin(client, Session, "analyst@manabi.jp", admin_role="analyst")
    analyst = _login(client, "analyst@manabi.jp", analyst_secret)
    student_id = _id_of(client, owner, "student@manabi.jp")
    analyst_id = _id_of(client, owner, "analyst@manabi.jp")

    def reset(user_id: str, headers: dict[str, str]) -> int:
        return client.post(
            f"/api/v1/admin/users/{user_id}/reset-password", headers=headers
        ).status_code

    assert reset(student_id, student) == 403
    assert reset(student_id, analyst) == 403
    assert reset(analyst_id, owner) == 400  # an admin account
    assert reset("nobody", owner) == 400
    assert _login_status(client, "studentpass1") == 200
