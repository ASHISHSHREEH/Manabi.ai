"""General Settings that change what the website does, Student Support tools, and the
Overview's attention list."""
from __future__ import annotations

from datetime import timedelta

import pytest
from sqlalchemy import select

from app import config
from app.models import (
    AdminActivityLog,
    AppLog,
    ExamAttempt,
    PlatformSettings,
    Question,
    TutorExplanation,
    TutorRequest,
    utcnow,
)
from tests.test_admin import _admin_login, _student_token, env  # noqa: F401  (shared fixture)
from tests.test_rbac import _id_of, _login, _make_admin
from tests.test_tutor import GOOD, _ask, _finished_mock, _ok, ai  # noqa: F401


@pytest.fixture()
def admin(env):  # noqa: F811
    client, Session = env
    return {"Authorization": f"Bearer {_admin_login(client, Session)[0]}"}


def _save(client, admin, **changes):
    return client.put("/api/v1/admin/settings", headers=admin, json=changes)


def _config(client):
    return client.get("/api/v1/content/config").json()


def _register(client, email):
    return client.post("/api/v1/auth/register", json={
        "email": email, "password": "studentpass1", "display_name": "S"})


def _support(client, admin, user_id):
    r = client.get(f"/api/v1/admin/users/{user_id}/support", headers=admin)
    assert r.status_code == 200, r.text
    return r.json()


# ---------------------------------------------------------------- General Settings


def test_students_get_the_saved_texts(env, admin):  # noqa: F811
    client, _ = env
    before = _config(client)
    assert before["site_name"] == "Manabi Prep" and before["support_contact"] == ""
    assert before["texts"] == {} and before["maintenance"] is False

    assert _save(client, admin, site_name="Sakura", support_contact="  help@sakura.jp ").status_code == 200
    r = client.put("/api/v1/admin/page-content/footer.tagline", headers=admin, json={"value": " Hi "})
    assert r.status_code == 200
    after = _config(client)
    assert (after["site_name"], after["support_contact"]) == ("Sakura", "help@sakura.jp")
    assert after["texts"] == {"footer.tagline": "Hi"}

    # Emptying a text brings the website's own one back; too long a text is refused.
    client.put("/api/v1/admin/page-content/footer.tagline", headers=admin, json={"value": "  "})
    assert _config(client)["texts"] == {}
    r = client.put("/api/v1/admin/page-content/landing.cta.label", headers=admin, json={"value": "x" * 41})
    assert r.status_code == 400 and "40" in r.json()["detail"]


def test_maintenance_message_and_what_stays_open(env, admin, monkeypatch):  # noqa: F811
    client, _ = env
    logged = []
    monkeypatch.setattr("app.main._log_server_error", lambda *a: logged.append(a))
    hdr = {"Authorization": f"Bearer {_student_token(client)}"}
    start = {"exam_code": "N2", "mode": "section", "section": "grammar", "question_limit": 5}
    running = client.post("/api/v1/attempts", headers=hdr, json=start).json()["id"]

    _save(client, admin, maintenance_mode=True)
    assert "temporarily down" in client.get("/api/v1/exams", headers=hdr).json()["detail"]
    _save(client, admin, maintenance_message="Back at 21:00.")
    cfg = _config(client)
    assert (cfg["maintenance"], cfg["maintenance_message"]) == (True, "Back at 21:00.")
    r = client.post("/api/v1/attempts", headers=hdr, json=start)
    assert (r.status_code, r.json()["detail"]) == (503, "Back at 21:00.")
    assert logged == []  # closing the website is not a server error
    # Someone in the middle of an exam does not lose it.
    assert client.post(f"/api/v1/attempts/{running}/submit", headers=hdr, json={}).status_code == 200


def test_new_students_start_with_the_chosen_daily_goal(env, admin):  # noqa: F811
    client, _ = env
    assert _register(client, "a@x.jp").json()["user"]["daily_target"] == 20
    _save(client, admin, default_daily_target=35)
    assert _register(client, "b@x.jp").json()["user"]["daily_target"] == 35


def test_sign_ups_close_when_the_places_are_taken(env, admin):  # noqa: F811
    client, Session = env
    _register(client, "a@x.jp")
    _save(client, admin, max_students=2)
    assert _config(client)["signup_open"] is True
    # Neither the admin nor the built-in account takes a place.
    assert _register(client, "b@x.jp").status_code == 201
    r = _register(client, "c@x.jp")
    assert (r.status_code, r.json()["detail"]) == (403, "All student places are taken right now.")
    assert _config(client)["signup_open"] is False
    _save(client, admin, max_students=0)
    assert _register(client, "c@x.jp").status_code == 201
    _save(client, admin, registration_enabled=False)
    assert _config(client)["signup_open"] is False


def test_ai_limits_can_be_changed(env, admin, ai, monkeypatch):  # noqa: F811
    client, Session = env
    monkeypatch.setattr(config, "TUTOR_DAILY_PER_STUDENT", 7)
    shown = client.get("/api/v1/admin/settings", headers=admin).json()
    assert (shown["tutor_daily_limit"], shown["tutor_monthly_budget_usd"]) == (7, 5.0)

    hdr, attempt, ids = _finished_mock(env)
    _save(client, admin, tutor_daily_limit=1)
    assert _ask(client, hdr, attempt, ids[0]).status_code == 200
    r = _ask(client, hdr, attempt, ids[1])
    assert r.status_code == 429 and "your 1 new" in r.json()["detail"]
    _save(client, admin, tutor_daily_limit=2)
    assert _ask(client, hdr, attempt, ids[1]).status_code == 200

    _save(client, admin, tutor_daily_limit=50, tutor_monthly_budget_usd=0.001)
    r = _ask(client, hdr, attempt, ids[2])
    assert r.status_code == 503 and "this month" in r.json()["detail"]
    _save(client, admin, tutor_daily_limit=0, tutor_monthly_budget_usd=5)
    assert "switched off" in _ask(client, hdr, attempt, ids[2]).json()["detail"]
    # Saved ones are free and stay available.
    assert _ask(client, hdr, attempt, ids[0]).status_code == 200

    usage = client.get("/api/v1/admin/tutor-usage", headers=admin).json()
    assert (usage["answered"], usage["failed"], usage["saved"]) == (2, 0, 2)
    assert usage["spent_usd"] > 0


@pytest.mark.parametrize("bad", [
    {"default_daily_target": 4}, {"default_daily_target": 201}, {"max_students": -1},
    {"tutor_daily_limit": -1}, {"tutor_daily_limit": 1.5}, {"tutor_monthly_budget_usd": -1},
    {"support_contact": "x" * 201}, {"maintenance_message": "x" * 301}, {"unknown": 1},
])
def test_bad_settings_are_refused(env, admin, bad):  # noqa: F811
    client, _ = env
    assert _save(client, admin, **bad).status_code == 422


def test_settings_need_the_permission(env, admin):  # noqa: F811
    client, Session = env
    analyst = _login(client, "an@x.jp", _make_admin(client, Session, "an@x.jp", admin_role="analyst"))
    assert _save(client, analyst, max_students=1).status_code == 403


# ---------------------------------------------------------------- Student Support


def test_notes_and_history(env, admin):  # noqa: F811
    client, Session = env
    student = {"Authorization": f"Bearer {_student_token(client)}"}
    uid = _id_of(client, admin, "student@manabi.jp")
    base = f"/api/v1/admin/users/{uid}/support"
    assert _support(client, admin, uid)["notes"] == []

    r = client.post(f"{base}/notes", headers=admin, json={"body": "  Exam in July  "})
    [note] = r.json()["notes"]
    assert (note["body"], note["author_email"]) == ("Exam in July", "admin@manabi.jp")
    assert client.post(f"{base}/notes", headers=admin, json={"body": "   "}).status_code == 422
    assert [h["action"] for h in r.json()["history"]] == ["support.note_add"]
    with Session() as db:
        assert not any("July" in s for s in db.scalars(select(AdminActivityLog.summary)))

    other = _register(client, "o@x.jp").json()["user"]["id"]
    wrong = f"/api/v1/admin/users/{other}/support/notes/{note['id']}"
    assert client.delete(wrong, headers=admin).status_code == 404
    assert client.delete(f"{base}/notes/{note['id']}", headers=admin).json()["notes"] == []

    # Private: neither students nor admins without the permission can read them.
    analyst = _login(client, "an@x.jp", _make_admin(client, Session, "an@x.jp", admin_role="analyst"))
    assert client.get(base, headers=student).status_code == 403
    assert client.get(base, headers=analyst).status_code == 403
    assert client.post(f"{base}/sign-out", headers=analyst).status_code == 403


def test_sign_out_keeps_the_password(env, admin):  # noqa: F811
    client, _ = env
    student = {"Authorization": f"Bearer {_student_token(client)}"}
    uid = _id_of(client, admin, "student@manabi.jp")
    assert client.post(f"/api/v1/admin/users/{uid}/support/sign-out", headers=admin).status_code == 200
    assert client.get("/api/v1/progress/me", headers=student).status_code == 401
    assert client.post("/api/v1/auth/login", json={
        "email": "student@manabi.jp", "password": "studentpass1"}).status_code == 200


def test_change_email(env, admin):  # noqa: F811
    client, Session = env
    _student_token(client)
    _register(client, "taken@x.jp")
    uid = _id_of(client, admin, "student@manabi.jp")
    url = f"/api/v1/admin/users/{uid}/support/email"
    assert client.post(url, headers=admin, json={"email": "nonsense"}).status_code == 422
    r = client.post(url, headers=admin, json={"email": "TAKEN@x.jp"})
    assert r.status_code == 400 and "already uses" in r.json()["detail"]
    assert client.post(url, headers=admin, json={"email": " New@X.jp "}).status_code == 200

    def login(email):
        return client.post("/api/v1/auth/login", json={
            "email": email, "password": "studentpass1"}).status_code
    assert (login("new@x.jp"), login("student@manabi.jp")) == (200, 401)


def test_support_tools_refuse_admin_accounts(env, admin):  # noqa: F811
    client, Session = env
    _make_admin(client, Session, "boss@x.jp")
    uid = _id_of(client, admin, "boss@x.jp")
    base = f"/api/v1/admin/users/{uid}/support"
    assert client.get(base, headers=admin).status_code == 400
    assert client.post(f"{base}/sign-out", headers=admin).status_code == 400
    assert client.post(f"{base}/email", headers=admin, json={"email": "x@x.jp"}).status_code == 400
    assert client.get("/api/v1/admin/users/nobody/support", headers=admin).status_code == 404


def test_new_ai_allowance_still_counts_the_money(env, admin, ai):  # noqa: F811
    client, Session = env
    _save(client, admin, tutor_daily_limit=1)
    hdr, attempt, ids = _finished_mock(env)
    uid = _id_of(client, admin, "aya@manabi.jp")
    _ask(client, hdr, attempt, ids[0])
    assert _ask(client, hdr, attempt, ids[1]).status_code == 429
    info = _support(client, admin, uid)
    assert (info["ai_used_today"], info["ai_daily_limit"]) == (1, 1)
    spent = client.get("/api/v1/admin/tutor-usage", headers=admin).json()["spent_usd"]

    r = client.post(f"/api/v1/admin/users/{uid}/support/reset-ai", headers=admin)
    assert r.json()["ai_used_today"] == 0
    usage = client.get("/api/v1/admin/tutor-usage", headers=admin).json()
    assert (usage["spent_usd"], usage["answered"]) == (spent, 1)
    assert _ask(client, hdr, attempt, ids[1]).status_code == 200


def test_allowance_given_while_the_ai_is_writing(env, admin, ai):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    uid = _id_of(client, admin, "aya@manabi.jp")

    def reset_then_answer():
        with Session() as db:
            db.scalars(select(TutorRequest)).one().status = "forgiven"
            db.commit()
        return _ok()

    ai.answers["gemini-3.8-flash"] = reset_then_answer
    assert _ask(client, hdr, attempt, ids[0]).status_code == 200
    assert _support(client, admin, uid)["ai_used_today"] == 0


@pytest.mark.parametrize("grade", [True, False])
def test_close_a_stuck_mock(env, admin, grade):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env, submit=False)
    uid = _id_of(client, admin, "aya@manabi.jp")
    [mock] = _support(client, admin, uid)["open_mocks"]
    assert (mock["id"], mock["exam_code"], mock["answered"], mock["questions"]) == (attempt, "N2", 2, 5)
    assert mock["remaining_sec"] > 0

    url = f"/api/v1/admin/users/{uid}/support/mocks/{attempt}/close"
    r = client.post(url, headers=admin, json={"grade": grade})
    assert r.status_code == 200, r.text
    assert r.json()["open_mocks"] == []
    results = client.get(f"/api/v1/attempts/{attempt}/results", headers=hdr)
    if grade:
        assert results.json()["raw_correct"] == 1
    else:
        assert results.status_code == 400
    assert client.post(url, headers=admin, json={"grade": grade}).status_code == 400

    other = _register(client, "o@x.jp").json()["user"]["id"]
    assert client.post(f"/api/v1/admin/users/{other}/support/mocks/{attempt}/close",
                       headers=admin, json={"grade": True}).status_code == 404


def test_old_mocks_are_not_listed(env, admin):  # noqa: F811
    client, Session = env
    _hdr, attempt, _ids = _finished_mock(env, submit=False)
    uid = _id_of(client, admin, "aya@manabi.jp")
    with Session() as db:
        a = db.get(ExamAttempt, attempt)
        a.started_at = utcnow() - timedelta(hours=25)
        a.paused_remaining_sec = 600
        db.commit()
    assert _support(client, admin, uid)["open_mocks"] == []


# ---------------------------------------------------------------- Needs your attention


def test_attention_list(env, admin):  # noqa: F811
    client, Session = env

    def titles():
        return [i["title"] for i in client.get("/api/v1/admin/attention", headers=admin).json()
                if i["level"] != "info"]

    assert titles() == []
    _save(client, admin, maintenance_mode=True, registration_enabled=False)
    with Session() as db:
        db.add(AppLog(level="error", message="x"))
        db.add(AppLog(level="info", message="fine"))
        db.add(AppLog(level="error", message="old", created_at=utcnow() - timedelta(days=2)))
        db.add(TutorRequest(question_id="q", status="done", cost_usd=4.5))
        db.commit()
    assert titles() == [
        "Maintenance mode is on",
        "New students cannot sign up",
        "1 server error in the last 24 hours",
        "Manabi AI has used $4.50 of $5.00 this month",
    ]


def test_doubted_questions(env, admin, ai):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    ai.answers["gemini-3.8-flash"] = lambda: _ok({**GOOD, "doubt": "Both fit."})
    for qid in ids[:2]:
        assert _ask(client, hdr, attempt, qid).json()["needs_check"] is True
    url = "/api/v1/admin/questions/doubts"
    doubts = client.get(url, headers=admin).json()
    assert {d["question_id"] for d in doubts} == set(ids[:2]) and doubts[0]["doubt"] == "Both fit."
    assert any("doubts the answer of 2 questions" in i["title"]
               for i in client.get("/api/v1/admin/attention", headers=admin).json())

    # Checked and right: gone here, and the student no longer sees the warning.
    assert client.post(f"/api/v1/admin/questions/{ids[0]}/doubts/dismiss", headers=admin).status_code == 200
    assert _ask(client, hdr, attempt, ids[0]).json()["needs_check"] is False
    # Corrected: gone too.
    q = client.get(f"/api/v1/admin/questions/{ids[1]}", headers=admin).json()
    body = {k: q[k] for k in ("exam_code", "section", "topic_tag", "prompt", "explanation", "source", "is_active")}
    body["options"] = [{k: o[k] for k in ("text", "is_correct", "explanation")} for o in q["options"]]
    r = client.put(f"/api/v1/admin/questions/{ids[1]}", headers=admin, json=body)
    assert r.status_code == 200, r.text
    assert client.get(url, headers=admin).json() == []
    with Session() as db:
        assert len(list(db.scalars(select(TutorExplanation)))) == 2
