from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

BACKEND_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_ROOT))

from app.database import Base, get_db
from app.main import app
from app.models import User
from app.services.admin import create_admin_account
from app.services.seeder import bootstrap_database
from app.services.totp import generate_totp_secret, totp_now


@pytest.fixture()
def env(tmp_path):
    engine = create_engine(
        f"sqlite:///{(tmp_path / 'admin.db').as_posix()}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    TestingSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    Base.metadata.create_all(bind=engine)
    with TestingSession() as db:
        bootstrap_database(db)

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as tc:
        yield tc, TestingSession
    app.dependency_overrides.clear()
    engine.dispose()


def _make_admin(Session, email="admin@manabi.jp", password="adminpass123"):
    secret = generate_totp_secret()
    with Session() as db:
        create_admin_account(db, email=email, display_name="Admin", password=password, mfa_secret=secret)
    return secret


def _admin_login(client, Session, email="admin@manabi.jp", password="adminpass123"):
    secret = _make_admin(Session, email, password)
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password, "mfa_code": totp_now(secret)},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["token"], secret


def _student_token(client, email="student@manabi.jp"):
    resp = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "studentpass1", "display_name": "Student"},
    )
    assert resp.status_code == 201
    return resp.json()["token"]


def test_guest_and_student_are_denied_admin(env):
    client, Session = env
    # Guest: no token -> 401
    assert client.get("/api/v1/admin/me").status_code == 401
    # Student: authenticated but not admin -> 403
    token = _student_token(client)
    r = client.get("/api/v1/admin/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 403


def test_admin_login_requires_valid_mfa(env):
    client, Session = env
    secret = _make_admin(Session)
    # No code -> 401
    assert client.post("/api/v1/auth/login", json={"email": "admin@manabi.jp", "password": "adminpass123"}).status_code == 401
    # Wrong code -> 401
    assert client.post(
        "/api/v1/auth/login",
        json={"email": "admin@manabi.jp", "password": "adminpass123", "mfa_code": "000000"},
    ).status_code == 401
    # Valid code -> 200 and admin endpoint works
    ok = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@manabi.jp", "password": "adminpass123", "mfa_code": totp_now(secret)},
    )
    assert ok.status_code == 200
    token = ok.json()["token"]
    me = client.get("/api/v1/admin/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["role"] == "admin"


def test_admin_requires_bearer_header_not_cookie(env):
    client, Session = env
    token, _ = _admin_login(client, Session)
    # After login the client holds the session cookie. A cookie-only request (no
    # Authorization header) must be rejected -> CSRF-safe admin boundary.
    client.headers.pop("Authorization", None)
    assert client.get("/api/v1/admin/me").status_code == 401
    # Same session via the Bearer header is accepted.
    assert client.get("/api/v1/admin/me", headers={"Authorization": f"Bearer {token}"}).status_code == 200


def test_suspension_and_demotion_take_effect_immediately(env):
    client, Session = env
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    assert client.get("/api/v1/admin/me", headers=hdr).status_code == 200

    # Suspend -> next request on the SAME token fails (role/is_active re-read per request).
    with Session() as db:
        u = db.scalar(select(User).where(User.email == "admin@manabi.jp"))
        u.is_active = False
        db.commit()
    assert client.get("/api/v1/admin/me", headers=hdr).status_code == 401

    # Reactivate but demote to student -> 403 (authenticated, wrong role).
    with Session() as db:
        u = db.scalar(select(User).where(User.email == "admin@manabi.jp"))
        u.is_active = True
        u.role = "student"
        db.commit()
    assert client.get("/api/v1/admin/me", headers=hdr).status_code == 403


def test_admin_users_list(env):
    client, Session = env
    # A student signs up (and thereby logs in once), then an admin lists users.
    _student_token(client, email="learner@manabi.jp")
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}

    resp = client.get("/api/v1/admin/users", headers=hdr)
    assert resp.status_code == 200, resp.text
    rows = resp.json()
    by_email = {r["email"]: r for r in rows}

    # Both accounts appear; no password/token hash fields are leaked.
    assert "learner@manabi.jp" in by_email
    assert "admin@manabi.jp" in by_email
    assert by_email["admin@manabi.jp"]["role"] == "admin"
    assert by_email["learner@manabi.jp"]["role"] == "student"
    assert by_email["learner@manabi.jp"]["total_logins"] >= 1
    assert "password_hash" not in by_email["admin@manabi.jp"]
    assert "token_hash" not in by_email["admin@manabi.jp"]


def test_admin_users_denied_for_non_admin(env):
    client, Session = env
    assert client.get("/api/v1/admin/users").status_code == 401
    token = _student_token(client)
    assert client.get("/api/v1/admin/users", headers={"Authorization": f"Bearer {token}"}).status_code == 403


def test_self_service_settings_cannot_set_role_or_status(env):
    client, Session = env
    token = _student_token(client)
    hdr = {"Authorization": f"Bearer {token}"}
    # extra="forbid" rejects privileged fields on the self-service profile update.
    assert client.patch("/api/v1/progress/settings", headers=hdr, json={"role": "admin"}).status_code == 422
    assert client.patch("/api/v1/progress/settings", headers=hdr, json={"is_active": True}).status_code == 422
    # A legitimate field still works.
    assert client.patch("/api/v1/progress/settings", headers=hdr, json={"daily_target": 30}).status_code == 200
    # The student is still a student, not an admin.
    with Session() as db:
        u = db.scalar(select(User).where(User.email == "student@manabi.jp"))
        assert u.role == "student" and u.is_active is True
