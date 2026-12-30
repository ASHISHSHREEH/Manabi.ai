from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_ROOT))

from app.database import Base, get_db
from app.main import app
from app.services.seeder import bootstrap_database
from app.services.admin import create_admin_account
from app.services.totp import generate_totp_secret, totp_now


@pytest.fixture()
def env(tmp_path):
    engine = create_engine(
        f"sqlite:///{(tmp_path / 'content.db').as_posix()}",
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


def _admin_header(client, Session, email="admin@manabi.jp", password="adminpass123"):
    secret = generate_totp_secret()
    with Session() as db:
        create_admin_account(
            db, email=email, password=password, display_name="Admin", mfa_secret=secret
        )
        db.commit()
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password, "mfa_code": totp_now(secret)},
    )
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['token']}"}


def _student_header(client, email="learner@manabi.jp"):
    resp = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "studentpass1", "display_name": "Learner"},
    )
    assert resp.status_code == 201, resp.text
    return {"Authorization": f"Bearer {resp.json()['token']}"}


def test_announcement_admin_crud_and_audit(env):
    client, Session = env
    hdr = _admin_header(client, Session)

    # Create as a draft.
    create = client.post(
        "/api/v1/admin/announcements",
        headers=hdr,
        json={"title": "Scheduled maintenance", "body": "Back by 5pm.", "level": "warning"},
    )
    assert create.status_code == 200, create.text
    ann = create.json()
    assert ann["is_published"] is False
    assert ann["level"] == "warning"
    aid = ann["id"]

    # It appears in the admin list.
    listed = client.get("/api/v1/admin/announcements", headers=hdr)
    assert listed.status_code == 200
    assert any(a["id"] == aid for a in listed.json())

    # Edit it.
    edit = client.put(
        f"/api/v1/admin/announcements/{aid}",
        headers=hdr,
        json={"title": "Scheduled maintenance tonight", "body": "Back by 6pm.", "level": "info"},
    )
    assert edit.status_code == 200, edit.text
    assert edit.json()["title"] == "Scheduled maintenance tonight"

    # The mutations are in the audit trail.
    logs = client.get("/api/v1/admin/activity-logs?q=announcement", headers=hdr)
    assert logs.status_code == 200
    actions = {row["action"] for row in logs.json()["items"]}
    assert "announcement.create" in actions
    assert "announcement.update" in actions

    # Delete it.
    deleted = client.delete(f"/api/v1/admin/announcements/{aid}", headers=hdr)
    assert deleted.status_code == 200
    assert deleted.json() == {"ok": True}
    assert not any(a["id"] == aid for a in client.get("/api/v1/admin/announcements", headers=hdr).json())


def test_announcement_window_and_publish_gate_visibility(env):
    client, Session = env
    hdr = _admin_header(client, Session)
    now = datetime.now(timezone.utc)

    # Draft (never visible).
    client.post(
        "/api/v1/admin/announcements",
        headers=hdr,
        json={"title": "Draft only", "body": "", "is_published": False},
    )
    # Published, open-ended (visible).
    client.post(
        "/api/v1/admin/announcements",
        headers=hdr,
        json={"title": "Live now", "body": "Welcome", "is_published": True},
    )
    # Published but window is entirely in the future (not visible yet).
    client.post(
        "/api/v1/admin/announcements",
        headers=hdr,
        json={
            "title": "Future",
            "body": "",
            "is_published": True,
            "starts_at": (now + timedelta(days=1)).isoformat(),
        },
    )
    # Published but window already ended (not visible).
    client.post(
        "/api/v1/admin/announcements",
        headers=hdr,
        json={
            "title": "Expired",
            "body": "",
            "is_published": True,
            "ends_at": (now - timedelta(days=1)).isoformat(),
        },
    )

    student = _student_header(client)
    public = client.get("/api/v1/content/announcements", headers=student)
    assert public.status_code == 200, public.text
    titles = [a["title"] for a in public.json()]
    assert titles == ["Live now"]
    # Public shape is answer-free: no draft/window/author fields leak.
    assert set(public.json()[0].keys()) == {
        "id", "title", "body", "level", "tone_name", "tone_color", "starts_at", "updated_at"
    }


def test_guests_cannot_read_announcements(env):
    client, Session = env
    client.post(
        "/api/v1/admin/announcements",
        headers=_admin_header(client, Session),
        json={"title": "Students only", "body": "Secret", "is_published": True},
    )
    client.cookies.clear()  # signing in left a session cookie behind

    guest = client.get("/api/v1/content/announcements")
    assert guest.status_code == 401
    assert "Students only" not in guest.text
    stale = client.get(
        "/api/v1/content/announcements", headers={"Authorization": "Bearer not-a-token"}
    )
    assert stale.status_code == 401


def test_announcement_rejects_inverted_window(env):
    client, Session = env
    hdr = _admin_header(client, Session)
    now = datetime.now(timezone.utc)
    resp = client.post(
        "/api/v1/admin/announcements",
        headers=hdr,
        json={
            "title": "Bad window",
            "is_published": True,
            "starts_at": (now + timedelta(days=2)).isoformat(),
            "ends_at": (now + timedelta(days=1)).isoformat(),
        },
    )
    assert resp.status_code == 400


def test_announcements_require_admin(env):
    client, Session = env
    student = _student_header(client)
    assert client.get("/api/v1/admin/announcements").status_code == 401
    assert client.get("/api/v1/admin/announcements", headers=student).status_code == 403
    assert (
        client.post(
            "/api/v1/admin/announcements",
            headers=student,
            json={"title": "nope"},
        ).status_code
        == 403
    )


def test_learning_analytics_shape_and_gating(env):
    client, Session = env
    hdr = _admin_header(client, Session)

    # Students / guests cannot reach it.
    assert client.get("/api/v1/admin/learning-analytics").status_code == 401
    student = _student_header(client)
    assert (
        client.get("/api/v1/admin/learning-analytics", headers=student).status_code == 403
    )

    resp = client.get("/api/v1/admin/learning-analytics?days=30", headers=hdr)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    # Real, empty-safe aggregates on a fresh DB.
    for key in (
        "overall_accuracy_pct",
        "overall_pass_rate_pct",
        "sections",
        "missed_questions",
        "accuracy_by_day",
        "mocks_by_exam",
    ):
        assert key in data
    assert data["window_days"] == 30
    assert len(data["accuracy_by_day"]) == 30
    assert data["total_answered"] == 0  # nobody has studied yet


def test_target_exam_defaults_null_and_round_trips(env):
    client, _ = env
    reg = client.post(
        "/api/v1/auth/register",
        json={"email": "tgt@manabi.jp", "password": "studentpass1", "display_name": "Tgt"},
    )
    assert reg.status_code == 201, reg.text
    hdr = {"Authorization": f"Bearer {reg.json()['token']}"}

    # New student: no target level yet.
    snap = client.get("/api/v1/progress/me", headers=hdr).json()
    assert snap["target_exam"] is None

    # Set it, and it persists in the snapshot.
    upd = client.patch("/api/v1/progress/settings", headers=hdr, json={"target_exam": "N2"})
    assert upd.status_code == 200, upd.text
    assert upd.json()["target_exam"] == "N2"
    assert client.get("/api/v1/progress/me", headers=hdr).json()["target_exam"] == "N2"

    # Clearing with "" resets to null; an unknown level is rejected.
    assert (
        client.patch("/api/v1/progress/settings", headers=hdr, json={"target_exam": ""})
        .json()["target_exam"]
        is None
    )
    assert client.patch(
        "/api/v1/progress/settings", headers=hdr, json={"target_exam": "N9"}
    ).status_code == 422


def test_new_student_has_no_exam_dates(env):
    # Regression: new accounts must NOT be seeded with a phantom N2 date (2027-07-04).
    client, _ = env
    resp = client.post(
        "/api/v1/auth/register",
        json={"email": "fresh@manabi.jp", "password": "studentpass1", "display_name": "Fresh"},
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["user"]["exam_dates"] == {}


def test_platform_flags_toggle_and_public_config(env):
    client, Session = env
    hdr = _admin_header(client, Session)

    flags = client.get("/api/v1/admin/platform-flags", headers=hdr)
    assert flags.status_code == 200, flags.text
    keys = {f["key"] for f in flags.json()["flags"]}
    assert "feature.mock_exams" in keys
    assert "lang.en" in keys

    # Public config starts with mock_exams on and English available.
    cfg = client.get("/api/v1/content/config").json()
    assert cfg["features"]["mock_exams"] is True
    assert "en" in cfg["languages"]
    assert cfg["default_language"] == "en"

    # Disable the mock-exams feature; public config reflects it.
    r = client.put(
        "/api/v1/admin/platform-flags/feature.mock_exams",
        headers=hdr,
        json={"enabled": False},
    )
    assert r.status_code == 200, r.text
    assert client.get("/api/v1/content/config").json()["features"]["mock_exams"] is False

    # Enable Japanese, then it shows up as an available language.
    client.put("/api/v1/admin/platform-flags/lang.ja", headers=hdr, json={"enabled": True})
    assert "ja" in client.get("/api/v1/content/config").json()["languages"]


def test_cannot_disable_default_or_last_language(env):
    client, Session = env
    hdr = _admin_header(client, Session)
    # English is the default — disabling it is refused.
    r = client.put("/api/v1/admin/platform-flags/lang.en", headers=hdr, json={"enabled": False})
    assert r.status_code == 400


def test_platform_flags_require_admin(env):
    client, Session = env
    student = _student_header(client)
    assert client.get("/api/v1/admin/platform-flags").status_code == 401
    assert client.get("/api/v1/admin/platform-flags", headers=student).status_code == 403


def test_app_logs_endpoint_and_gating(env):
    client, Session = env
    hdr = _admin_header(client, Session)

    # Empty on a fresh DB.
    first = client.get("/api/v1/admin/app-logs", headers=hdr)
    assert first.status_code == 200, first.text
    assert first.json()["total"] == 0

    # Seed one server-error row directly, then it shows up newest-first.
    from app.models import AppLog

    with Session() as db:
        db.add(AppLog(level="error", method="GET", path="/boom", status=500, message="kaboom"))
        db.commit()

    page = client.get("/api/v1/admin/app-logs", headers=hdr).json()
    assert page["total"] == 1
    assert page["items"][0]["path"] == "/boom"
    assert page["items"][0]["status"] == 500

    # Level filter works; non-matching returns nothing.
    assert client.get("/api/v1/admin/app-logs?level=warning", headers=hdr).json()["total"] == 0

    # Students / guests can't read it.
    assert client.get("/api/v1/admin/app-logs").status_code == 401
    student = _student_header(client)
    assert client.get("/api/v1/admin/app-logs", headers=student).status_code == 403


def test_mock_overview_shape_and_gating(env):
    client, Session = env
    hdr = _admin_header(client, Session)

    assert client.get("/api/v1/admin/mock-exams").status_code == 401
    student = _student_header(client)
    assert client.get("/api/v1/admin/mock-exams", headers=student).status_code == 403

    resp = client.get("/api/v1/admin/mock-exams?days=30", headers=hdr)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["window_days"] == 30
    assert data["total_attempts"] == 0  # none on a fresh DB
    assert data["exams"] == []
    assert data["recent"] == []


def test_page_content_catalogue_and_update(env):
    client, Session = env
    hdr = _admin_header(client, Session)

    listed = client.get("/api/v1/admin/page-content", headers=hdr)
    assert listed.status_code == 200
    keys = {row["key"] for row in listed.json()}
    assert "landing.hero.title" in keys
    # Unedited keys come back with empty values, never missing.
    assert all("value" in row for row in listed.json())

    upd = client.put(
        "/api/v1/admin/page-content/landing.hero.title",
        headers=hdr,
        json={"value": "Pass your JFT with Manabi"},
    )
    assert upd.status_code == 200, upd.text
    assert upd.json()["value"] == "Pass your JFT with Manabi"

    # Unknown keys are rejected — the store isn't an open dumping ground.
    bad = client.put(
        "/api/v1/admin/page-content/some.unknown.key",
        headers=hdr,
        json={"value": "x"},
    )
    assert bad.status_code == 404
