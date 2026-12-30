"""Custom tones and audiences. The rule that matters most: an announcement for admins never
reaches a student, whatever order it is created, edited and published in."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import create_engine, inspect, text

import app.main as main
from tests.test_content import _admin_header, _student_header, env  # noqa: F401  (fixture)

ADMIN = "/api/v1/admin/announcements"
STUDENT_FEED = "/api/v1/content/announcements"
ADMIN_FEED = "/api/v1/admin/notifications"


def _create(client, hdr, **fields):
    resp = client.post(ADMIN, headers=hdr, json={"title": "T", "is_published": True, **fields})
    assert resp.status_code == 200, resp.text
    return resp.json()


def _titles(client, url, hdr):
    resp = client.get(url, headers=hdr)
    assert resp.status_code == 200, resp.text
    return {a["title"] for a in resp.json()}


def test_each_audience_gets_only_its_announcements(env):
    client, Session = env
    admin = _admin_header(client, Session)
    student = _student_header(client)
    _create(client, admin, title="old style")  # no audience sent: students, as before
    for audience in ("students", "admins", "everyone"):
        _create(client, admin, title=audience, audience=audience)

    assert _titles(client, STUDENT_FEED, student) == {"old style", "students", "everyone"}
    assert _titles(client, ADMIN_FEED, admin) == {"admins", "everyone"}
    # The student feed stays a student feed even when an admin opens it.
    assert "admins" not in _titles(client, STUDENT_FEED, admin)


def test_students_and_guests_cannot_open_the_admin_feed(env):
    client, Session = env
    admin = _admin_header(client, Session)
    _create(client, admin, title="Secret plan", audience="admins")
    student = _student_header(client)
    refused = client.get(ADMIN_FEED, headers=student)
    assert refused.status_code == 403
    assert "Secret plan" not in refused.text
    client.cookies.clear()
    assert client.get(ADMIN_FEED).status_code == 401


def test_changing_the_audience_moves_it_at_once(env):
    client, Session = env
    admin = _admin_header(client, Session)
    student = _student_header(client)
    a = _create(client, admin, audience="everyone")

    def put(audience):
        r = client.put(
            f"{ADMIN}/{a['id']}",
            headers=admin,
            json={"title": "T", "is_published": True, "audience": audience},
        )
        assert r.status_code == 200, r.text

    put("admins")
    assert _titles(client, STUDENT_FEED, student) == set()
    assert _titles(client, ADMIN_FEED, admin) == {"T"}
    put("students")
    assert _titles(client, STUDENT_FEED, student) == {"T"}
    assert _titles(client, ADMIN_FEED, admin) == set()


def test_an_old_admin_page_cannot_leak_an_admin_announcement(env):
    client, Session = env
    admin = _admin_header(client, Session)
    student = _student_header(client)
    a = _create(client, admin, audience="admins", tone_name="Urgent", tone_color="#ff0000")

    # What the page sends when it was loaded before audiences existed.
    r = client.put(
        f"{ADMIN}/{a['id']}",
        headers=admin,
        json={"title": "T2", "body": "", "level": "info", "is_published": True,
              "starts_at": None, "ends_at": None},
    )
    assert r.status_code == 200
    assert (r.json()["audience"], r.json()["tone_name"]) == ("admins", "Urgent")
    for published in (False, True):
        client.post(f"{ADMIN}/{a['id']}/publish", headers=admin, json={"is_published": published})
    assert r.json()["title"] == "T2"
    assert _titles(client, STUDENT_FEED, student) == set()
    assert _titles(client, ADMIN_FEED, admin) == {"T2"}


def test_admin_feed_hides_drafts_and_closed_windows(env):
    client, Session = env
    admin = _admin_header(client, Session)
    now = datetime.now(timezone.utc)
    _create(client, admin, title="draft", audience="admins", is_published=False)
    _create(client, admin, title="later", audience="admins",
            starts_at=(now + timedelta(hours=1)).isoformat())
    _create(client, admin, title="over", audience="everyone",
            ends_at=(now - timedelta(hours=1)).isoformat())
    _create(client, admin, title="live", audience="admins",
            starts_at=(now - timedelta(hours=1)).isoformat(),
            ends_at=(now + timedelta(hours=1)).isoformat())
    assert _titles(client, ADMIN_FEED, admin) == {"live"}


def test_custom_tone_is_saved_shown_and_removed(env):
    client, Session = env
    admin = _admin_header(client, Session)
    student = _student_header(client)
    a = _create(client, admin, tone_name="  Holiday  ", tone_color="#7C3AED")
    assert (a["tone_name"], a["tone_color"]) == ("Holiday", "#7C3AED")
    shown = client.get(STUDENT_FEED, headers=student).json()[0]
    assert (shown["tone_name"], shown["tone_color"]) == ("Holiday", "#7C3AED")

    back = client.put(
        f"{ADMIN}/{a['id']}",
        headers=admin,
        json={"title": "T", "level": "warning", "tone_name": None, "tone_color": None},
    ).json()
    assert (back["level"], back["tone_name"], back["tone_color"]) == ("warning", None, None)


@pytest.mark.parametrize(
    "bad",
    [
        {"tone_name": "Holiday"},
        {"tone_color": "#112233"},
        {"tone_name": "   ", "tone_color": "#112233"},
        {"tone_name": "x" * 41, "tone_color": "#112233"},
        {"tone_name": "A", "tone_color": "red"},
        {"tone_name": "A", "tone_color": "#123"},
        {"tone_name": "A", "tone_color": "#112233;background:url(//evil)"},
        {"tone_name": "A", "tone_color": "#112233\n"},
        {"audience": "guests"},
        {"audience": None},
        {"audience": ""},
    ],
)
def test_bad_tones_and_audiences_are_refused(env, bad):
    client, Session = env
    admin = _admin_header(client, Session)
    assert client.post(ADMIN, headers=admin, json={"title": "T", **bad}).status_code == 422
    assert client.get(ADMIN, headers=admin).json() == []


def test_audit_log_says_who_it_was_for(env):
    client, Session = env
    admin = _admin_header(client, Session)
    _create(client, admin, title="Plan", audience="admins")
    logs = client.get("/api/v1/admin/activity-logs?q=announcement", headers=admin).json()["items"]
    assert "for admins only" in logs[0]["summary"]


def test_start_up_adds_the_columns_and_old_rows_stay_for_students(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{(tmp_path / 'old.db').as_posix()}")
    main.Base.metadata.create_all(engine)
    with engine.begin() as conn:
        for col in ("tone_name", "tone_color", "audience"):
            conn.execute(text(f"ALTER TABLE announcements DROP COLUMN {col}"))
        conn.execute(text(
            "INSERT INTO announcements (id, title, body, level, is_published, created_at) "
            "VALUES ('a', 'Old', '', 'info', 1, '2026-12-01')"
        ))
    monkeypatch.setattr(main, "engine", engine)
    main._ensure_runtime_columns()
    main._ensure_runtime_columns()  # the next start finds nothing to do
    cols = {c["name"] for c in inspect(engine).get_columns("announcements")}
    assert {"tone_name", "tone_color", "audience"} <= cols
    with engine.connect() as conn:
        row = conn.execute(text("SELECT audience, tone_name FROM announcements")).one()
    assert tuple(row) == ("students", None)
