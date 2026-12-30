"""Shared building blocks for the two admin analytics pages.

Both pages cover registered students only: no admins, no built-in seed account. The grouping
is done by the database, so a page costs a handful of small queries however many students
there are.

Questions left blank in a mock are stored as wrong answers, because the exam scores them that
way. They say nothing about what a student knows, so they are counted on their own here.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import DEFAULT_USER_ID
from app.models import (
    ExamAttempt,
    ExamResult,
    StudentAnswer,
    StudentDailyActivity,
    StudentQuestionProgress,
    User,
)
from app.services.day_window import recent_dates

IS_STUDENT = (User.role == "student", User.id != DEFAULT_USER_ID)


def as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def day_of(dt: datetime) -> str:
    return as_utc(dt).date().isoformat()


def pct(part: int, whole: int) -> float | None:
    """None, not 0, when there is nothing to measure: 0% would read as a bad result."""
    return round(part / whole * 100, 1) if whole > 0 else None


class Window:
    """The last `days` calendar days, and the same number of days just before them."""

    def __init__(self, db: Session, days: int):
        dates = recent_dates(db, days * 2)
        self.previous, self.current = dates[:days], dates[days:]
        self.first, self.last = self.current[0], self.current[-1]
        # Study days carry the student's own date, times carry UTC. Both start on `first`.
        self.start = datetime.fromisoformat(self.first).replace(tzinfo=timezone.utc)
        self.previous_start = self.start - timedelta(days=days)


def mock_attempts(db: Session, since: datetime) -> list:
    """Students' mocks started or handed in since then, with result and blank count."""
    blanks = (
        select(func.count())
        .where(
            StudentAnswer.attempt_id == ExamAttempt.id,
            StudentAnswer.selected_option_id.is_(None),
        )
        .correlate(ExamAttempt)
        .scalar_subquery()
    )
    return list(
        db.execute(
            select(
                ExamAttempt.exam_code,
                ExamAttempt.mode,
                ExamAttempt.status,
                ExamAttempt.started_at,
                ExamAttempt.expires_at,
                ExamAttempt.paused_remaining_sec,
                ExamAttempt.submitted_at,
                ExamResult.raw_total,
                ExamResult.scaled_score,
                ExamResult.max_score,
                ExamResult.passed,
                blanks.label("blank"),
            )
            .join(User, User.id == ExamAttempt.user_id)
            .outerjoin(ExamResult, ExamResult.attempt_id == ExamAttempt.id)
            .where(
                *IS_STUDENT,
                (ExamAttempt.started_at >= since) | (ExamAttempt.submitted_at >= since),
            )
        ).all()
    )


def daily_totals(db: Session, dates: list[str], mocks: list) -> dict[str, tuple[int, int, int, int]]:
    """date -> (right, wrong, left blank, students) for every one of `dates`.

    `mocks` must reach back to the first date."""
    blank: dict[str, int] = {}
    for m in mocks:
        if m.submitted_at is not None:
            day = day_of(m.submitted_at)  # the day the exam engine books a mock on
            blank[day] = blank.get(day, 0) + m.blank
    rows = {
        r.date_key: r
        for r in db.execute(
            select(
                StudentDailyActivity.date_key,
                func.sum(StudentDailyActivity.answered).label("answered"),
                func.sum(StudentDailyActivity.correct).label("correct"),
                func.count().label("students"),
            )
            .join(User, User.id == StudentDailyActivity.user_id)
            .where(
                *IS_STUDENT,
                StudentDailyActivity.date_key >= dates[0],
                StudentDailyActivity.date_key <= dates[-1],
                StudentDailyActivity.answered > 0,
            )
            .group_by(StudentDailyActivity.date_key)
        )
    }
    out = {}
    for d in dates:
        r = rows.get(d)
        if r is None:
            out[d] = (0, 0, 0, 0)
            continue
        left = min(blank.get(d, 0), r.answered - r.correct)
        out[d] = (r.correct, r.answered - r.correct - left, left, r.students)
    return out


def latest_answers(window: Window) -> tuple:
    """Conditions on StudentQuestionProgress joined to User: each student's latest answer to
    each question, given inside the window. A question last left blank in a mock is skipped
    (handing in a mock stamps both rows with the same time)."""
    left_blank = (
        select(StudentAnswer.id)
        .join(ExamAttempt, ExamAttempt.id == StudentAnswer.attempt_id)
        .where(
            ExamAttempt.user_id == StudentQuestionProgress.user_id,
            ExamAttempt.submitted_at == StudentQuestionProgress.updated_at,
            StudentAnswer.question_id == StudentQuestionProgress.question_id,
            StudentAnswer.selected_option_id.is_(None),
        )
        .correlate(StudentQuestionProgress)
        .exists()
    )
    return (
        *IS_STUDENT,
        StudentQuestionProgress.last_seen >= window.first,
        StudentQuestionProgress.last_seen <= window.last,
        ~left_blank,
    )
