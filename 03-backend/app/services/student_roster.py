"""Who is studying and who has gone quiet: one row per student for the admin Overview.

Only aggregates the student's own tables already hold. "Last active" comes from what a
student did (signed in, answered, sat a mock), not from sessions: a session lives for 30
days, so an open one says nothing about whether the student is there.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.config import DEFAULT_USER_ID
from app.models import (
    ExamAttempt,
    LearningProgress,
    StudentAnswer,
    StudentDailyActivity,
    User,
    UserSession,
)
from app.schemas import AdminStudentRow, StudentMockAttemptItem

# Seen doing something this recently counts as "active now".
ACTIVE_NOW = timedelta(minutes=15)
# No studying for this many days flags the student as quiet.
QUIET_AFTER = timedelta(days=3)
# Fewer answers than this in a section is too little to call it a weakness.
MIN_ANSWERS_FOR_WEAKEST = 5


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _latest(db: Session, *queries) -> dict[str, datetime]:
    """Newest time per user across queries that each return (user_id, time)."""
    out: dict[str, datetime] = {}
    for query in queries:
        for user_id, when in db.execute(query).all():
            if when is not None:
                when = _as_utc(when)
                out[user_id] = max(out.get(user_id, when), when)
    return out


def last_studied(db: Session) -> dict[str, datetime]:
    """When each user last answered a question or used a mock exam."""
    return _latest(
        db,
        select(StudentDailyActivity.user_id, func.max(StudentDailyActivity.updated_at)).group_by(
            StudentDailyActivity.user_id
        ),
        select(ExamAttempt.user_id, func.max(ExamAttempt.started_at)).group_by(ExamAttempt.user_id),
        select(ExamAttempt.user_id, func.max(StudentAnswer.answered_at))
        .join(StudentAnswer, StudentAnswer.attempt_id == ExamAttempt.id)
        .group_by(ExamAttempt.user_id),
    )


def last_active(db: Session, studied: dict[str, datetime] | None = None) -> dict[str, datetime]:
    """Like last_studied, but signing in counts too."""
    active = _latest(
        db,
        select(UserSession.user_id, func.max(UserSession.created_at)).group_by(UserSession.user_id),
    )
    for user_id, when in (studied if studied is not None else last_studied(db)).items():
        active[user_id] = max(active.get(user_id, when), when)
    return active


def _level(user: User, rows: list[LearningProgress]) -> str | None:
    """The level the student is preparing for. The website does not save a chosen level yet,
    so without one this is the level they have answered most."""
    if user.target_exam:
        return user.target_exam
    answers: dict[str, int] = {}
    for lp in rows:
        answers[lp.exam_code] = answers.get(lp.exam_code, 0) + lp.attempts_count
    return max(answers, key=answers.__getitem__, default=None)


def _weakest(level: str | None, rows: list[LearningProgress]) -> LearningProgress | None:
    """Lowest-accuracy section of that level."""
    enough = [
        lp for lp in rows if lp.exam_code == level and lp.attempts_count >= MIN_ANSWERS_FOR_WEAKEST
    ]
    return min(enough, key=lambda lp: lp.accuracy_pct, default=None)


def build_student_roster(db: Session) -> list[AdminStudentRow]:
    """Active student accounts: quiet ones first (longest silence on top), then the rest."""
    now = datetime.now(timezone.utc)
    students = db.scalars(
        select(User).where(
            User.role == "student", User.is_active.is_(True), User.id != DEFAULT_USER_ID
        )
    ).all()
    studied = last_studied(db)
    active = last_active(db, studied)

    # Days are the student's own calendar days, so in Japan or Nepal "today" can already be
    # tomorrow in UTC. No upper bound, or this morning's work would be missing.
    since = (now.date() - timedelta(days=6)).isoformat()
    week = {
        user_id: (answered, correct)
        for user_id, answered, correct in db.execute(
            select(
                StudentDailyActivity.user_id,
                func.sum(StudentDailyActivity.answered),
                func.sum(StudentDailyActivity.correct),
            )
            .where(StudentDailyActivity.date_key >= since)
            .group_by(StudentDailyActivity.user_id)
        ).all()
    }
    progress: dict[str, list[LearningProgress]] = {}
    for lp in db.scalars(select(LearningProgress)).all():
        progress.setdefault(lp.user_id, []).append(lp)
    newest_mock: dict[str, ExamAttempt] = {}
    for at in db.scalars(
        select(ExamAttempt)
        .options(selectinload(ExamAttempt.result))
        .where(ExamAttempt.status != "abandoned")
        .order_by(ExamAttempt.started_at.desc())
    ).all():
        newest_mock.setdefault(at.user_id, at)

    rows: list[AdminStudentRow] = []
    for u in students:
        answered, correct = week.get(u.id, (0, 0))
        level = _level(u, progress.get(u.id, []))
        weakest = _weakest(level, progress.get(u.id, []))
        mock = newest_mock.get(u.id)
        result = mock.result if mock else None
        when = studied.get(u.id)
        rows.append(
            AdminStudentRow(
                id=u.id,
                email=u.email,
                display_name=u.display_name,
                level=level,
                created_at=u.created_at,
                last_active_at=active.get(u.id),
                last_studied_at=when,
                is_quiet=now - (when or _as_utc(u.created_at)) >= QUIET_AFTER,
                answered_7d=answered,
                accuracy_7d=round(correct / answered * 100, 1) if answered else None,
                weakest_section=weakest.section if weakest else None,
                weakest_accuracy_pct=weakest.accuracy_pct if weakest else None,
                last_mock=StudentMockAttemptItem(
                    exam_code=mock.exam_code,
                    mode=mock.mode,
                    status=mock.status,
                    started_at=mock.started_at,
                    submitted_at=mock.submitted_at,
                    scaled_score=result.scaled_score if result else None,
                    max_score=result.max_score if result else None,
                    passed=result.passed if result else None,
                    accuracy_pct=result.accuracy_pct if result else None,
                )
                if mock
                else None,
            )
        )
    rows.sort(key=lambda r: (not r.is_quiet, _as_utc(r.last_studied_at or r.created_at)))
    return rows
