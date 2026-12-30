from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

BACKEND_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_ROOT))

from app.database import Base, get_db
from app.main import app
from app.models import AdminActivityLog, ExamAttempt, User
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


def test_admin_overview_returns_real_counts(env):
    client, Session = env
    _student_token(client, email="s1@manabi.jp")
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}

    r = client.get("/api/v1/admin/overview", headers=hdr)
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["total_admins"] >= 1
    assert data["total_students"] >= 1
    # The seeder loads the real question bank + exam configs, so these are non-zero.
    assert data["total_questions"] > 0
    assert data["total_exams"] > 0
    # The per-exam breakdown must reconcile with the headline question count.
    assert sum(e["questions"] for e in data["questions_by_exam"]) == data["total_questions"]
    # The admin just logged in, so at least one live session is counted.
    assert data["active_now"] >= 1
    # No secret ever leaks into the payload.
    assert "password_hash" not in str(data) and "token_hash" not in str(data)


def test_admin_overview_denied_for_non_admin(env):
    client, Session = env
    assert client.get("/api/v1/admin/overview").status_code == 401
    token = _student_token(client)
    assert client.get(
        "/api/v1/admin/overview", headers={"Authorization": f"Bearer {token}"}
    ).status_code == 403


def test_admin_users_denied_for_non_admin(env):
    client, Session = env
    assert client.get("/api/v1/admin/users").status_code == 401
    token = _student_token(client)
    assert client.get("/api/v1/admin/users", headers={"Authorization": f"Bearer {token}"}).status_code == 403


def test_platform_settings_defaults_and_denial(env):
    client, Session = env
    # Non-admin cannot read platform settings.
    assert client.get("/api/v1/admin/settings").status_code == 401
    student = _student_token(client)
    assert client.get(
        "/api/v1/admin/settings", headers={"Authorization": f"Bearer {student}"}
    ).status_code == 403

    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    r = client.get("/api/v1/admin/settings", headers=hdr)
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["site_name"] == "Manabi Prep"
    assert data["registration_enabled"] is True
    assert data["guest_access_enabled"] is True
    assert data["maintenance_mode"] is False
    assert data["default_language"] == "en"


def test_platform_settings_update_is_validated_and_audited(env):
    client, Session = env
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}

    # Unknown key rejected (extra="forbid"); bad language rejected (Literal).
    assert client.put("/api/v1/admin/settings", headers=hdr, json={"hacked": True}).status_code == 422
    assert client.put(
        "/api/v1/admin/settings", headers=hdr, json={"default_language": "fr"}
    ).status_code == 422

    # Valid partial update applies and persists across a re-read.
    resp = client.put(
        "/api/v1/admin/settings",
        headers=hdr,
        json={"site_name": "Manabi Prep JP", "maintenance_mode": True, "default_language": "ja"},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["site_name"] == "Manabi Prep JP"
    assert body["maintenance_mode"] is True
    assert body["default_language"] == "ja"
    assert body["updated_by"] == "admin@manabi.jp"

    again = client.get("/api/v1/admin/settings", headers=hdr).json()
    assert again["site_name"] == "Manabi Prep JP" and again["maintenance_mode"] is True

    # The change produced an append-only audit entry with a safe summary (no secrets).
    with Session() as db:
        logs = db.scalars(select(AdminActivityLog)).all()
    settings_logs = [l for l in logs if l.action == "settings.update"]
    assert len(settings_logs) == 1
    entry = settings_logs[0]
    assert entry.actor_email == "admin@manabi.jp"
    assert "site_name" in entry.summary and "maintenance_mode" in entry.summary
    assert "password" not in entry.summary.lower() and "token" not in entry.summary.lower()


def test_registration_toggle_is_enforced_by_backend(env):
    client, Session = env
    # Registration works by default.
    assert client.post(
        "/api/v1/auth/register",
        json={"email": "early@manabi.jp", "password": "studentpass1", "display_name": "Early"},
    ).status_code == 201

    # Admin turns registration OFF.
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    assert client.put(
        "/api/v1/admin/settings", headers=hdr, json={"registration_enabled": False}
    ).status_code == 200

    # New signups are now blocked server-side (not just hidden in the UI).
    blocked = client.post(
        "/api/v1/auth/register",
        json={"email": "late@manabi.jp", "password": "studentpass1", "display_name": "Late"},
    )
    assert blocked.status_code == 403

    # Re-enabling restores registration.
    assert client.put(
        "/api/v1/admin/settings", headers=hdr, json={"registration_enabled": True}
    ).status_code == 200
    assert client.post(
        "/api/v1/auth/register",
        json={"email": "later@manabi.jp", "password": "studentpass1", "display_name": "Later"},
    ).status_code == 201


def test_platform_settings_update_denied_for_non_admin(env):
    client, Session = env
    token = _student_token(client)
    assert client.put(
        "/api/v1/admin/settings",
        headers={"Authorization": f"Bearer {token}"},
        json={"site_name": "Hacked"},
    ).status_code == 403


def test_activity_logs_viewer(env):
    client, Session = env
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}

    # Produce two audited actions.
    client.put("/api/v1/admin/settings", headers=hdr, json={"site_name": "Manabi One"})
    client.put("/api/v1/admin/settings", headers=hdr, json={"maintenance_mode": True})

    page = client.get("/api/v1/admin/activity-logs", headers=hdr)
    assert page.status_code == 200, page.text
    body = page.json()
    assert body["total"] >= 2
    assert len(body["items"]) >= 2
    # Newest first.
    assert body["items"][0]["action"] == "settings.update"
    # Pagination is bounded.
    assert len(client.get("/api/v1/admin/activity-logs?limit=1", headers=hdr).json()["items"]) == 1
    # Search by summary text narrows results.
    filtered = client.get("/api/v1/admin/activity-logs?q=maintenance_mode", headers=hdr).json()
    assert filtered["total"] >= 1
    assert all("maintenance_mode" in i["summary"] for i in filtered["items"])
    # No secrets anywhere in the payload.
    assert "password" not in str(body).lower() and "token" not in str(body).lower()


def test_activity_logs_denied_for_non_admin(env):
    client, Session = env
    assert client.get("/api/v1/admin/activity-logs").status_code == 401
    token = _student_token(client)
    assert client.get(
        "/api/v1/admin/activity-logs", headers={"Authorization": f"Bearer {token}"}
    ).status_code == 403


def test_analytics_returns_real_aggregates(env):
    client, Session = env
    _student_token(client, email="a1@manabi.jp")
    _student_token(client, email="a2@manabi.jp")
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}

    r = client.get("/api/v1/admin/analytics?days=30", headers=hdr)
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["window_days"] == 30
    assert data["registered_students"] >= 2
    # New sign-ups today fall inside the window.
    assert data["new_registrations"] >= 2
    # One bucket per day in the window.
    assert len(data["activity_by_day"]) == 30
    assert len(data["registrations_by_day"]) == 30
    # Honest about guest instrumentation — no fabricated guest numbers.
    assert data["guest_tracking_enabled"] is False
    # Nobody has answered anything, so there is no accuracy to show.
    assert data["accuracy_pct"] is None


def test_analytics_denied_for_non_admin(env):
    client, Session = env
    assert client.get("/api/v1/admin/analytics").status_code == 401
    token = _student_token(client)
    assert client.get(
        "/api/v1/admin/analytics", headers={"Authorization": f"Bearer {token}"}
    ).status_code == 403


def _first_question_id(client, hdr) -> str:
    # The seeder loads the real question bank, so the admin list always has rows.
    return client.get("/api/v1/admin/questions?limit=1", headers=hdr).json()["items"][0]["id"]


def test_student_activity_returns_data(env):
    client, Session = env
    # A student signs up, then records one answer via the self-service progress endpoint.
    student_token = _student_token(client, email="active@manabi.jp")
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    shdr = {"Authorization": f"Bearer {student_token}"}

    qid = _first_question_id(client, hdr)
    today = datetime.now(timezone.utc).date().isoformat()
    rec = client.post(
        "/api/v1/progress/answer",
        headers=shdr,
        json={"question_id": qid, "is_correct": True, "date_key": today},
    )
    assert rec.status_code == 200, rec.text

    target_id = _find_user_id(client, hdr, "active@manabi.jp")
    r = client.get(f"/api/v1/admin/users/{target_id}/activity?days=30", headers=hdr)
    assert r.status_code == 200, r.text
    data = r.json()

    # Identity echoes the student (no password/session hashes anywhere in the payload).
    assert data["id"] == target_id
    assert data["email"] == "active@manabi.jp"
    assert data["role"] == "student"
    assert "password_hash" not in str(data) and "token_hash" not in str(data)

    # One bucket per day in the window, oldest -> newest, ending today (UTC).
    assert data["window_days"] == 30
    assert len(data["activity_by_day"]) == 30
    assert data["activity_by_day"][-1]["date"] == today

    # Totals reflect the single recorded (correct) answer.
    assert data["total_answered"] == 1
    assert data["total_correct"] == 1
    assert data["accuracy_pct"] == 100.0
    # And the per-section rollup captured it too.
    assert any(s["attempts"] >= 1 for s in data["sections"])


def test_student_activity_denied_for_non_admin(env):
    client, Session = env
    # Guest: no token -> 401
    assert client.get("/api/v1/admin/users/anything/activity").status_code == 401
    # Student bearer -> 403
    token = _student_token(client)
    assert client.get(
        "/api/v1/admin/users/anything/activity",
        headers={"Authorization": f"Bearer {token}"},
    ).status_code == 403


def test_student_activity_unknown_user_returns_404(env):
    client, Session = env
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    assert client.get("/api/v1/admin/users/no-such-id/activity", headers=hdr).status_code == 404


def _find_user_id(client, hdr, email: str) -> str:
    rows = client.get("/api/v1/admin/users", headers=hdr).json()
    return next(r["id"] for r in rows if r["email"] == email)


def test_grant_admin_promotes_and_new_admin_can_log_in(env):
    client, Session = env
    _student_token(client, email="promote.me@gmail.com")
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    target_id = _find_user_id(client, hdr, "promote.me@gmail.com")

    resp = client.post(f"/api/v1/admin/users/{target_id}/grant-admin", headers=hdr)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["email"] == "promote.me@gmail.com"
    assert body["mfa_secret"] and body["otpauth_uri"].startswith("otpauth://")

    # The promoted account is now an admin...
    rows = {r["email"]: r for r in client.get("/api/v1/admin/users", headers=hdr).json()}
    assert rows["promote.me@gmail.com"]["role"] == "admin"

    # ...and can actually log in with their existing password + the new TOTP code.
    login = client.post(
        "/api/v1/auth/login",
        json={
            "email": "promote.me@gmail.com",
            "password": "studentpass1",
            "mfa_code": totp_now(body["mfa_secret"]),
        },
    )
    assert login.status_code == 200, login.text
    new_token = login.json()["token"]
    assert client.get(
        "/api/v1/admin/me", headers={"Authorization": f"Bearer {new_token}"}
    ).status_code == 200

    # The promotion was audit-logged.
    logs = client.get("/api/v1/admin/activity-logs?q=grant", headers=hdr).json()
    assert any(i["action"] == "user.grant_admin" for i in logs["items"])


def test_grant_admin_rejects_existing_admin(env):
    client, Session = env
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    self_id = client.get("/api/v1/admin/me", headers=hdr).json()["id"]
    # Acting admin is already an admin -> 400.
    assert client.post(
        f"/api/v1/admin/users/{self_id}/grant-admin", headers=hdr
    ).status_code == 400


def test_revoke_admin_guards(env):
    client, Session = env
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    self_id = client.get("/api/v1/admin/me", headers=hdr).json()["id"]

    # Cannot revoke yourself.
    assert client.post(
        f"/api/v1/admin/users/{self_id}/revoke-admin", headers=hdr
    ).status_code == 400

    # Promote a second admin, then revoking them succeeds (one admin remains).
    _student_token(client, email="second.admin@gmail.com")
    second_id = _find_user_id(client, hdr, "second.admin@gmail.com")
    assert client.post(f"/api/v1/admin/users/{second_id}/grant-admin", headers=hdr).status_code == 200
    assert client.post(f"/api/v1/admin/users/{second_id}/revoke-admin", headers=hdr).status_code == 200
    rows = {r["email"]: r for r in client.get("/api/v1/admin/users", headers=hdr).json()}
    assert rows["second.admin@gmail.com"]["role"] == "student"


def test_suspend_revokes_sessions_and_blocks_access(env):
    client, Session = env
    student_token = _student_token(client, email="suspendme@manabi.jp")
    admin_token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {admin_token}"}
    target_id = _find_user_id(client, hdr, "suspendme@manabi.jp")

    # The student's token works before suspension (self-service profile fetch).
    shdr = {"Authorization": f"Bearer {student_token}"}
    assert client.get("/api/v1/auth/me", headers=shdr).json()["user"] is not None

    # Suspend -> their live session is revoked immediately.
    assert client.post(
        f"/api/v1/admin/users/{target_id}/status", headers=hdr, json={"is_active": False}
    ).status_code == 200
    me_after = client.get("/api/v1/auth/me", headers=shdr).json()
    assert me_after["user"] is None  # session no longer valid

    # Re-activate.
    assert client.post(
        f"/api/v1/admin/users/{target_id}/status", headers=hdr, json={"is_active": True}
    ).status_code == 200


def test_cannot_change_own_status(env):
    client, Session = env
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    self_id = client.get("/api/v1/admin/me", headers=hdr).json()["id"]
    assert client.post(
        f"/api/v1/admin/users/{self_id}/status", headers=hdr, json={"is_active": False}
    ).status_code == 400


def test_edit_display_name(env):
    client, Session = env
    _student_token(client, email="rename@manabi.jp")
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    target_id = _find_user_id(client, hdr, "rename@manabi.jp")
    assert client.patch(
        f"/api/v1/admin/users/{target_id}", headers=hdr, json={"display_name": "Renamed Learner"}
    ).status_code == 200
    rows = {r["email"]: r for r in client.get("/api/v1/admin/users", headers=hdr).json()}
    assert rows["rename@manabi.jp"]["display_name"] == "Renamed Learner"


def test_user_status_denied_for_non_admin(env):
    client, Session = env
    token = _student_token(client)
    assert client.post(
        "/api/v1/admin/users/x/status",
        headers={"Authorization": f"Bearer {token}"},
        json={"is_active": False},
    ).status_code == 403


def test_my_mfa_requires_step_up_reauth(env):
    client, Session = env
    token, secret = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}

    # A valid bearer token alone is NOT enough — a wrong/absent code is rejected, so a
    # stolen token can't exfiltrate the TOTP seed.
    assert client.post("/api/v1/admin/me/mfa", headers=hdr, json={"mfa_code": "000000"}).status_code == 401

    # With a current authenticator code, the enrolment details are returned.
    r = client.post("/api/v1/admin/me/mfa", headers=hdr, json={"mfa_code": totp_now(secret)})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["email"] == "admin@manabi.jp"
    assert data["mfa_secret"] == secret
    assert data["otpauth_uri"].startswith("otpauth://totp/")
    assert secret in data["otpauth_uri"]


def test_my_mfa_denied_for_non_admin(env):
    client, Session = env
    # Unauthenticated and wrong-role are rejected by the admin guard regardless of body.
    assert client.post("/api/v1/admin/me/mfa", json={"mfa_code": "123456"}).status_code == 401
    token = _student_token(client)
    assert client.post(
        "/api/v1/admin/me/mfa",
        headers={"Authorization": f"Bearer {token}"},
        json={"mfa_code": "123456"},
    ).status_code == 403


def test_grant_revoke_denied_for_non_admin(env):
    client, Session = env
    token = _student_token(client)
    hdr = {"Authorization": f"Bearer {token}"}
    assert client.post("/api/v1/admin/users/anything/grant-admin", headers=hdr).status_code == 403
    assert client.post("/api/v1/admin/users/anything/revoke-admin", headers=hdr).status_code == 403


def _q_payload(**over):
    base = {
        "exam_code": "N4",
        "section": "vocabulary",
        "topic_tag": "test",
        "prompt": "Test prompt?",
        "explanation": "because",
        "options": [
            {"text": "choice one", "is_correct": True},
            {"text": "choice two", "is_correct": False},
        ],
    }
    base.update(over)
    return base


def test_question_crud_lifecycle(env):
    client, Session = env
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}

    created = client.post("/api/v1/admin/questions", headers=hdr, json=_q_payload())
    assert created.status_code == 200, created.text
    qid = created.json()["id"]
    assert created.json()["exam_code"] == "N4"
    assert sum(1 for o in created.json()["options"] if o["is_correct"]) == 1

    assert client.get(f"/api/v1/admin/questions/{qid}", headers=hdr).json()["prompt"] == "Test prompt?"

    lst = client.get(
        "/api/v1/admin/questions",
        headers=hdr,
        params={"exam": "N4", "section": "vocabulary", "q": "Test prompt"},
    )
    assert lst.status_code == 200 and any(i["id"] == qid for i in lst.json()["items"])

    edited = client.put(
        f"/api/v1/admin/questions/{qid}",
        headers=hdr,
        json=_q_payload(prompt="Edited prompt?", options=[
            {"text": "x", "is_correct": False},
            {"text": "y", "is_correct": True},
        ]),
    )
    assert edited.status_code == 200 and edited.json()["prompt"] == "Edited prompt?"

    arch = client.post(f"/api/v1/admin/questions/{qid}/archive", headers=hdr, json={"is_active": False})
    assert arch.status_code == 200 and arch.json()["is_active"] is False

    # Unused question deletes cleanly.
    assert client.delete(f"/api/v1/admin/questions/{qid}", headers=hdr).status_code == 200
    assert client.get(f"/api/v1/admin/questions/{qid}", headers=hdr).status_code == 404


def test_question_requires_exactly_one_correct(env):
    client, Session = env
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    two = _q_payload(options=[{"text": "a", "is_correct": True}, {"text": "b", "is_correct": True}])
    assert client.post("/api/v1/admin/questions", headers=hdr, json=two).status_code == 400
    none = _q_payload(options=[{"text": "a", "is_correct": False}, {"text": "b", "is_correct": False}])
    assert client.post("/api/v1/admin/questions", headers=hdr, json=none).status_code == 400


def test_question_csv_import_dry_run_then_commit(env):
    client, Session = env
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    csv_text = (
        "exam_code,section,topic_tag,prompt,explanation,source,choice_a,choice_b,choice_c,choice_d,correct\n"
        "N3,grammar,teform,Unique CSV prompt alpha,expl,src,aa,bb,cc,dd,B\n"
    )
    dry = client.post(
        "/api/v1/admin/questions/import", headers=hdr, json={"csv_text": csv_text, "commit": False}
    )
    assert dry.status_code == 200, dry.text
    assert dry.json()["valid_rows"] == 1
    assert dry.json()["error_rows"] == 0
    assert dry.json()["committed"] is False

    committed = client.post(
        "/api/v1/admin/questions/import", headers=hdr, json={"csv_text": csv_text, "commit": True}
    )
    assert committed.json()["committed"] is True and committed.json()["imported"] == 1
    found = client.get(
        "/api/v1/admin/questions",
        headers=hdr,
        params={"exam": "N3", "q": "Unique CSV prompt alpha"},
    ).json()
    assert found["total"] >= 1


def test_question_csv_import_rejects_bad_rows_without_committing(env):
    client, Session = env
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    bad = (
        "exam_code,section,topic_tag,prompt,explanation,source,choice_a,choice_b,choice_c,choice_d,correct\n"
        ",,,,,,only_one,,,,Z\n"
    )
    r = client.post("/api/v1/admin/questions/import", headers=hdr, json={"csv_text": bad, "commit": True})
    assert r.status_code == 200
    body = r.json()
    assert body["error_rows"] >= 1
    assert body["committed"] is False
    assert body["imported"] == 0


def test_question_endpoints_denied_for_non_admin(env):
    client, Session = env
    assert client.get("/api/v1/admin/questions/import/template").status_code == 401
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    assert "exam_code" in client.get("/api/v1/admin/questions/import/template", headers=hdr).text
    stu = _student_token(client)
    assert client.get(
        "/api/v1/admin/questions", headers={"Authorization": f"Bearer {stu}"}
    ).status_code == 403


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


# --- Audit fix #1: promotion/demotion must revoke pre-existing sessions ----------------

def test_grant_admin_revokes_preexisting_student_sessions(env):
    client, Session = env
    # A student signs up and holds a Bearer token issued BEFORE any MFA existed.
    pre_token = _student_token(client, email="pre.mfa@manabi.jp")
    shdr = {"Authorization": f"Bearer {pre_token}"}
    assert client.get("/api/v1/auth/me", headers=shdr).json()["user"] is not None

    admin_token, _ = _admin_login(client, Session)
    ahdr = {"Authorization": f"Bearer {admin_token}"}
    target_id = _find_user_id(client, ahdr, "pre.mfa@manabi.jp")
    assert client.post(f"/api/v1/admin/users/{target_id}/grant-admin", headers=ahdr).status_code == 200

    # The pre-promotion token must be dead now — otherwise it would be a 30-day admin
    # token that never passed the TOTP gate.
    assert client.get("/api/v1/auth/me", headers=shdr).json()["user"] is None
    assert client.get("/api/v1/admin/me", headers=shdr).status_code == 401


def test_revoke_admin_revokes_sessions(env):
    client, Session = env
    admin_token, _ = _admin_login(client, Session)
    ahdr = {"Authorization": f"Bearer {admin_token}"}

    # Promote a second account and capture a live admin session for it.
    second_pre = _student_token(client, email="second@manabi.jp")
    second_id = _find_user_id(client, ahdr, "second@manabi.jp")
    body = client.post(f"/api/v1/admin/users/{second_id}/grant-admin", headers=ahdr).json()
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "second@manabi.jp", "password": "studentpass1", "mfa_code": totp_now(body["mfa_secret"])},
    )
    second_admin_token = login.json()["token"]
    assert client.get("/api/v1/admin/me", headers={"Authorization": f"Bearer {second_admin_token}"}).status_code == 200

    # Demote them -> their live admin session is cut immediately.
    assert client.post(f"/api/v1/admin/users/{second_id}/revoke-admin", headers=ahdr).status_code == 200
    assert client.get("/api/v1/admin/me", headers={"Authorization": f"Bearer {second_admin_token}"}).status_code == 401


# --- Audit fix #2: server supports cookie-only logout (frontend always calls it) -------

def test_logout_with_cookie_only_revokes_session(env):
    client, Session = env
    # Register logs in and sets the httponly session cookie on the TestClient.
    _student_token(client, email="bye@manabi.jp")
    assert client.get("/api/v1/auth/me").json()["user"] is not None  # cookie-authenticated

    # Logout with NO Authorization header — only the cookie. The server must still revoke.
    assert client.post("/api/v1/auth/logout").status_code == 200
    assert client.get("/api/v1/auth/me").json()["user"] is None


# --- Audit fix #4: guest-access + maintenance switches are enforced server-side --------

def test_guest_access_toggle_is_enforced(env):
    client, Session = env
    # Guests can browse the exam catalog by default.
    assert client.get("/api/v1/exams").status_code == 200

    admin_token, _ = _admin_login(client, Session)
    ahdr = {"Authorization": f"Bearer {admin_token}"}
    assert client.put("/api/v1/admin/settings", headers=ahdr, json={"guest_access_enabled": False}).status_code == 200

    # Now an unauthenticated request is refused, but a signed-in student still gets through.
    # Clear BOTH the header and the login cookie so this is a genuine guest.
    client.headers.pop("Authorization", None)
    client.cookies.clear()
    assert client.get("/api/v1/exams").status_code == 401
    student = _student_token(client, email="member@manabi.jp")
    assert client.get("/api/v1/exams", headers={"Authorization": f"Bearer {student}"}).status_code == 200


def test_maintenance_mode_blocks_non_admins_only(env):
    client, Session = env
    admin_token, _ = _admin_login(client, Session)
    ahdr = {"Authorization": f"Bearer {admin_token}"}
    student = _student_token(client, email="busy@manabi.jp")
    assert client.put("/api/v1/admin/settings", headers=ahdr, json={"maintenance_mode": True}).status_code == 200

    # Guests and students are turned away with 503...
    client.headers.pop("Authorization", None)
    client.cookies.clear()
    assert client.get("/api/v1/exams").status_code == 503
    assert client.get("/api/v1/exams", headers={"Authorization": f"Bearer {student}"}).status_code == 503
    # ...but an admin can still reach the content surface (so they can flip it back off).
    assert client.get("/api/v1/exams", headers=ahdr).status_code == 200


# --- Audit fix #5: a TOTP code cannot be replayed -------------------------------------

def test_totp_code_cannot_be_replayed(env):
    client, Session = env
    secret = _make_admin(Session)
    code = totp_now(secret)
    creds = {"email": "admin@manabi.jp", "password": "adminpass123", "mfa_code": code}

    assert client.post("/api/v1/auth/login", json=creds).status_code == 200
    # The exact same code, reused within its window, is now rejected as a replay.
    assert client.post("/api/v1/auth/login", json=creds).status_code == 401


# --- Audit fix #6: free-form self-service JSON payloads are size-bounded ---------------

def test_self_service_settings_payload_is_bounded(env):
    client, Session = env
    token = _student_token(client, email="bloat@manabi.jp")
    hdr = {"Authorization": f"Bearer {token}"}
    # Too many exam_dates entries is rejected before it can bloat the DB.
    too_many = {f"L{i}": "2027-01-01" for i in range(21)}
    assert client.patch("/api/v1/progress/settings", headers=hdr, json={"exam_dates": too_many}).status_code == 422
    # An oversized last_session blob is rejected.
    big = {"k": "x" * 21_000}
    assert client.patch("/api/v1/progress/settings", headers=hdr, json={"last_session": big}).status_code == 422
    # A normal small update still works.
    assert client.patch(
        "/api/v1/progress/settings", headers=hdr, json={"exam_dates": {"N2": "2027-07-04"}}
    ).status_code == 200


def test_question_csv_import_rejects_unknown_exam_or_section(env):
    client, Session = env
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    csv_text = (
        "exam_code,section,topic_tag,prompt,explanation,source,choice_a,choice_b,choice_c,choice_d,correct\n"
        "N4S,vocab,general,Bad exam/section prompt,expl,src,aa,bb,cc,dd,A\n"
    )
    r = client.post("/api/v1/admin/questions/import", headers=hdr, json={"csv_text": csv_text, "commit": True})
    assert r.status_code == 200
    body = r.json()
    assert body["error_rows"] == 1
    assert body["committed"] is False
    assert body["imported"] == 0


def test_platform_settings_rejects_blank_site_name(env):
    client, Session = env
    token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {token}"}
    assert client.put("/api/v1/admin/settings", headers=hdr, json={"site_name": "   "}).status_code == 422


def test_analytics_completion_rate_bounded_with_older_attempt(env):
    client, Session = env
    _student_token(client, email="cohort@manabi.jp")
    admin_token, _ = _admin_login(client, Session)
    hdr = {"Authorization": f"Bearer {admin_token}"}
    with Session() as db:
        u = db.scalar(select(User).where(User.email == "cohort@manabi.jp"))
        old_start = datetime.now(timezone.utc) - timedelta(days=40)
        recent_submit = datetime.now(timezone.utc) - timedelta(days=1)
        db.add(
            ExamAttempt(
                user_id=u.id,
                exam_code="N4",
                mode="full",
                status="submitted",
                question_snapshot_json=[],
                duration_sec=1800,
                started_at=old_start,
                expires_at=old_start + timedelta(minutes=30),
                submitted_at=recent_submit,
            )
        )
        db.commit()

    data = client.get("/api/v1/admin/analytics?days=7", headers=hdr).json()
    # The mock was started before the window, so it is not one of this window's mocks.
    assert data["completion_rate"] is None
    assert data["mock_completed"] <= data["mock_started"]
