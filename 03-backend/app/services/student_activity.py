"""Per-student activity drill-down for the admin console.

Read-only: every figure is aggregated from real tables for a SINGLE student — identity
(users), per-day study activity (student_daily_activity), per-section progress
(learning_progress), and recent mock attempts (exam_attempts + exam_results). Only
aggregates and non-sensitive metadata are exposed — never the student's password or
session-token hashes, and never raw answer text.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import (
    ExamAttempt,
    LearningProgress,
    StudentDailyActivity,
    User,
    UserSession,
)
from app.schemas import (
    StudentActivityDay,
    StudentActivityResponse,
    StudentActivitySection,
    StudentMockAttemptItem,
)


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def build_student_activity(db: Session, user_id: str, days: int = 30) -> StudentActivityResponse:
    user = db.get(User, user_id)
    if user is None:
        raise ValueError("No account with that id")

    now = datetime.now(timezone.utc)
    today = now.date()
    # Oldest -> newest window of calendar dates (UTC), one bucket per day.
    window_dates = [(today - timedelta(days=i)).isoformat() for i in range(days - 1, -1, -1)]
    window_set = set(window_dates)

    # --- Identity + last login (newest session creation, like list_users) ---
    user_sessions = db.scalars(
        select(UserSession).where(UserSession.user_id == user.id)
    ).all()
    last_login = max((s.created_at for s in user_sessions), default=None)

    # --- Study activity (per-day answered/correct for this student) ---
    acts = db.scalars(
        select(StudentDailyActivity).where(StudentDailyActivity.user_id == user.id)
    ).all()
    act_by_day = {d: [0, 0] for d in window_dates}  # [answered, correct]
    total_answered = 0
    total_correct = 0
    for a in acts:
        if a.date_key in window_set:
            act_by_day[a.date_key][0] += a.answered
            act_by_day[a.date_key][1] += a.correct
            total_answered += a.answered
            total_correct += a.correct
    accuracy_pct = round(total_correct / total_answered * 100, 1) if total_answered > 0 else 0.0

    # --- Per-section progress (this student), most attempts first ---
    sections = sorted(
        (
            StudentActivitySection(
                exam_code=lp.exam_code,
                section=lp.section,
                attempts=lp.attempts_count,
                correct=lp.correct_count,
                accuracy_pct=lp.accuracy_pct,
            )
            for lp in db.scalars(
                select(LearningProgress).where(LearningProgress.user_id == user.id)
            ).all()
        ),
        key=lambda s: s.attempts,
        reverse=True,
    )

    # --- Recent mock attempts (newest first, capped), score fields from ExamResult ---
    attempts = db.scalars(
        select(ExamAttempt)
        .options(selectinload(ExamAttempt.result))
        .where(ExamAttempt.user_id == user.id)
        .order_by(ExamAttempt.started_at.desc())
        .limit(10)
    ).all()
    recent_mocks = [
        StudentMockAttemptItem(
            exam_code=at.exam_code,
            mode=at.mode,
            status=at.status,
            started_at=at.started_at,
            submitted_at=at.submitted_at,
            scaled_score=at.result.scaled_score if at.result else None,
            max_score=at.result.max_score if at.result else None,
            passed=at.result.passed if at.result else None,
            accuracy_pct=at.result.accuracy_pct if at.result else None,
        )
        for at in attempts
    ]

    return StudentActivityResponse(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        role=user.role,
        created_at=user.created_at,
        last_login_at=last_login,
        window_days=days,
        total_answered=total_answered,
        total_correct=total_correct,
        accuracy_pct=accuracy_pct,
        activity_by_day=[
            StudentActivityDay(date=d, answered=act_by_day[d][0], correct=act_by_day[d][1])
            for d in window_dates
        ],
        sections=sections,
        recent_mocks=recent_mocks,
        generated_at=now,
    )
