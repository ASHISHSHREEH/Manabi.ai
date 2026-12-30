"""The admin Overview list: who is studying, who went quiet, where they are weak."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.models import ExamAttempt, LearningProgress, StudentDailyActivity, User, UserSession
from tests.test_admin import _admin_login, _student_token, env  # noqa: F401  (shared fixture)

NOW = datetime.now(timezone.utc)


def _signed_up_long_ago(Session, email: str) -> str:
    """Move a student's sign-up and sign-in to 10 days ago; their session stays open."""
    with Session() as db:
        user = db.scalar(select(User).where(User.email == email))
        user.created_at = NOW - timedelta(days=10)
        for s in db.scalars(select(UserSession).where(UserSession.user_id == user.id)):
            s.created_at = NOW - timedelta(days=10)
        db.commit()
        return user.id


def _studied(Session, user_id: str, when: datetime, date_key: str | None = None):
    with Session() as db:
        db.add(
            StudentDailyActivity(
                user_id=user_id,
                date_key=date_key or when.date().isoformat(),
                answered=10,
                correct=7,
                updated_at=when,
            )
        )
        db.commit()


def test_roster_flags_quiet_students_and_puts_them_first(env):  # noqa: F811
    client, Session = env
    for name in ("busy", "quiet", "never"):
        _student_token(client, f"{name}@manabi.jp")
    ids = {n: _signed_up_long_ago(Session, f"{n}@manabi.jp") for n in ("busy", "quiet", "never")}
    _studied(Session, ids["busy"], NOW)
    _studied(Session, ids["quiet"], NOW - timedelta(days=8))
    with Session() as db:
        for section, n, pct in (("grammar", 10, 40.0), ("reading", 10, 80.0), ("listening", 2, 0.0)):
            db.add(
                LearningProgress(
                    user_id=ids["busy"], exam_code="N2", section=section,
                    attempts_count=n, correct_count=int(n * pct / 100), accuracy_pct=pct,
                )
            )
        db.commit()
    student = {"Authorization": f"Bearer {_student_token(client)}"}
    assert client.get("/api/v1/admin/student-roster", headers=student).status_code == 403

    admin = {"Authorization": f"Bearer {_admin_login(client, Session)[0]}"}
    rows = client.get("/api/v1/admin/student-roster", headers=admin).json()
    # The built-in seed account is not a student, and admins are not listed.
    assert [r["email"].split("@")[0] for r in rows] == ["never", "quiet", "busy", "student"]
    by = {r["id"]: r for r in rows}
    assert [by[ids[n]]["is_quiet"] for n in ("never", "quiet", "busy")] == [True, True, False]
    assert by[ids["never"]]["last_studied_at"] is None
    busy = by[ids["busy"]]
    assert (busy["answered_7d"], busy["accuracy_7d"]) == (10, 70.0)
    # No level was chosen, so it is the one they practise.
    assert busy["level"] == "N2"
    assert by[ids["never"]]["level"] is None
    # Two listening answers are too few to call listening the weak section.
    assert (busy["weakest_section"], busy["weakest_accuracy_pct"]) == ("grammar", 40.0)
    assert by[ids["quiet"]]["answered_7d"] == 0


def test_an_open_session_is_not_active_now(env):  # noqa: F811
    client, Session = env
    _student_token(client, "gone@manabi.jp")
    _signed_up_long_ago(Session, "gone@manabi.jp")
    admin = {"Authorization": f"Bearer {_admin_login(client, Session)[0]}"}

    def gone() -> dict:
        users = client.get("/api/v1/admin/users", headers=admin).json()
        return next(u for u in users if u["email"] == "gone@manabi.jp")

    assert gone()["active_sessions"] == 1
    assert gone()["active_now"] is False
    overview = client.get("/api/v1/admin/overview", headers=admin).json()
    assert (overview["active_now"], overview["total_students"]) == (1, 1)  # the admin only

    # Opening a mock counts as activity and as studying.
    with Session() as db:
        db.add(
            ExamAttempt(
                user_id=gone()["id"], exam_code="N2", duration_sec=60,
                started_at=NOW, expires_at=NOW + timedelta(minutes=1),
            )
        )
        db.commit()
    assert gone()["active_now"] is True
    row = client.get("/api/v1/admin/student-roster", headers=admin).json()[0]
    assert row["is_quiet"] is False
    assert row["last_mock"]["status"] == "in_progress"


def test_todays_answers_show_when_it_is_already_tomorrow_in_japan(env):  # noqa: F811
    client, Session = env
    _student_token(client, "tokyo@manabi.jp")
    user_id = _signed_up_long_ago(Session, "tokyo@manabi.jp")
    tomorrow = (datetime.now(timezone.utc).date() + timedelta(days=1)).isoformat()
    _studied(Session, user_id, NOW, date_key=tomorrow)
    admin = {"Authorization": f"Bearer {_admin_login(client, Session)[0]}"}

    activity = client.get(f"/api/v1/admin/users/{user_id}/activity?days=7", headers=admin).json()
    assert activity["total_answered"] == 10
    assert len(activity["activity_by_day"]) == 7
    assert activity["activity_by_day"][-1]["date"] == tomorrow
    for path, key in (("analytics", "questions_answered"), ("learning-analytics", "total_answered")):
        assert client.get(f"/api/v1/admin/{path}?days=7", headers=admin).json()[key] == 10
    assert client.get("/api/v1/admin/student-roster", headers=admin).json()[0]["answered_7d"] == 10
