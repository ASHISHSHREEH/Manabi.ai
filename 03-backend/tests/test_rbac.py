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
        f"sqlite:///{(tmp_path / 'rbac.db').as_posix()}",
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


def _make_admin(client, Session, email, password="adminpass123"):
    """Create an admin account WITHOUT logging in (so its one TOTP login can happen later,
    after any role change — the replay guard forbids reusing a code within its window)."""
    secret = generate_totp_secret()
    with Session() as db:
        create_admin_account(
            db, email=email, password=password, display_name=email.split("@")[0], mfa_secret=secret
        )
        db.commit()
    return secret


def _login(client, email, secret, password="adminpass123"):
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password, "mfa_code": totp_now(secret)},
    )
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['token']}"}


def _make_and_login(client, Session, email, password="adminpass123"):
    secret = _make_admin(client, Session, email, password)
    return _login(client, email, secret, password), secret


def _id_of(client, owner_hdr, email):
    users = client.get("/api/v1/admin/users", headers=owner_hdr).json()
    return next(u["id"] for u in users if u["email"] == email)


def test_preexisting_admin_is_owner_with_all_permissions(env):
    client, Session = env
    owner_hdr, _ = _make_and_login(client, Session, "owner@manabi.jp")
    me = client.get("/api/v1/admin/me", headers=owner_hdr).json()
    # NULL admin_role surfaces as owner with the full permission set — no lockout.
    assert me["admin_role"] == "owner"
    assert set(me["permissions"]) == {
        "users.manage",
        "admins.manage",
        "content.manage",
        "questions.manage",
        "settings.manage",
    }


def test_roles_catalogue(env):
    client, Session = env
    owner_hdr, _ = _make_and_login(client, Session, "owner@manabi.jp")
    cat = client.get("/api/v1/admin/roles", headers=owner_hdr).json()
    roles = {r["role"] for r in cat["roles"]}
    assert roles == {"owner", "manager", "editor", "analyst"}
    analyst = next(r for r in cat["roles"] if r["role"] == "analyst")
    assert analyst["permissions"] == []


def test_analyst_is_read_only(env):
    client, Session = env
    owner_hdr, _ = _make_and_login(client, Session, "owner@manabi.jp")
    staff_secret = _make_admin(client, Session, "staff@manabi.jp")
    staff_id = _id_of(client, owner_hdr, "staff@manabi.jp")

    # Owner restricts staff to analyst BEFORE staff's first login.
    r = client.post(
        f"/api/v1/admin/users/{staff_id}/admin-role",
        headers=owner_hdr,
        json={"admin_role": "analyst"},
    )
    assert r.status_code == 200, r.text
    staff_hdr = _login(client, "staff@manabi.jp", staff_secret)

    me = client.get("/api/v1/admin/me", headers=staff_hdr).json()
    assert me["admin_role"] == "analyst"
    assert me["permissions"] == []

    # Reads still work for an analyst.
    for path in ("/api/v1/admin/overview", "/api/v1/admin/users", "/api/v1/admin/analytics"):
        assert client.get(path, headers=staff_hdr).status_code == 200, path

    # Every mutation is denied with 403.
    assert client.put(
        "/api/v1/admin/settings", headers=staff_hdr, json={"site_name": "Hacked"}
    ).status_code == 403
    assert client.post(
        "/api/v1/admin/questions",
        headers=staff_hdr,
        json={
            "exam_code": "JFT",
            "section": "grammar",
            "prompt": "x",
            "options": [
                {"text": "a", "is_correct": True},
                {"text": "b", "is_correct": False},
            ],
        },
    ).status_code == 403
    assert client.post(
        "/api/v1/admin/announcements", headers=staff_hdr, json={"title": "Nope"}
    ).status_code == 403
    assert client.post(
        f"/api/v1/admin/users/{staff_id}/admin-role",
        headers=staff_hdr,
        json={"admin_role": "owner"},
    ).status_code == 403


def test_editor_can_manage_content_but_not_settings(env):
    client, Session = env
    owner_hdr, _ = _make_and_login(client, Session, "owner@manabi.jp")
    ed_secret = _make_admin(client, Session, "editor@manabi.jp")
    ed_id = _id_of(client, owner_hdr, "editor@manabi.jp")

    assert client.post(
        f"/api/v1/admin/users/{ed_id}/admin-role",
        headers=owner_hdr,
        json={"admin_role": "editor"},
    ).status_code == 200
    ed_hdr = _login(client, "editor@manabi.jp", ed_secret)

    # Editor can manage content...
    assert client.post(
        "/api/v1/admin/announcements",
        headers=ed_hdr,
        json={"title": "Editor made this", "is_published": True},
    ).status_code == 200
    # ...and the question bank...
    assert client.post(
        "/api/v1/admin/questions",
        headers=ed_hdr,
        json={
            "exam_code": "JFT",
            "section": "grammar",
            "prompt": "Editor question",
            "options": [
                {"text": "a", "is_correct": True},
                {"text": "b", "is_correct": False},
            ],
        },
    ).status_code == 200
    # ...but not platform settings or admin management.
    assert client.put(
        "/api/v1/admin/settings", headers=ed_hdr, json={"site_name": "Nope"}
    ).status_code == 403
    assert client.post(
        f"/api/v1/admin/users/{ed_id}/admin-role",
        headers=ed_hdr,
        json={"admin_role": "owner"},
    ).status_code == 403


def test_cannot_change_own_role(env):
    client, Session = env
    owner_hdr, _ = _make_and_login(client, Session, "owner@manabi.jp")
    owner_id = _id_of(client, owner_hdr, "owner@manabi.jp")
    r = client.post(
        f"/api/v1/admin/users/{owner_id}/admin-role",
        headers=owner_hdr,
        json={"admin_role": "analyst"},
    )
    assert r.status_code == 400
    assert "your own" in r.json()["detail"].lower()
