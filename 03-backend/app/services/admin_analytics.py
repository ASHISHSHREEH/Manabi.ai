"""Admin usage analytics.

Every number here is aggregated from real tables — registrations (users), per-day study
activity (student_daily_activity), mock attempts (exam_attempts), and per-section progress
(learning_progress). Guests persist nothing server-side, so there is NO guest usage to
report; guest_tracking_enabled is False and the UI says so rather than inventing figures.
Individual students' private answers are never exposed — only aggregates.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import DEFAULT_USER_ID
from app.models import ExamAttempt, LearningProgress, StudentDailyActivity, User
from app.schemas import (
    AdminAnalytics,
    AnalyticsDayPoint,
    AnalyticsRegistrationDay,
    AnalyticsSection,
)
from app.services.day_window import recent_dates


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def build_analytics(db: Session, days: int) -> AdminAnalytics:
    now = datetime.now(timezone.utc)
    # Oldest -> newest window of calendar dates (UTC), one bucket per day.
    window_dates = recent_dates(db, days)
    window_set = set(window_dates)
    cutoff = now - timedelta(days=days)

    # --- Registrations (students only) ---
    users = db.scalars(select(User).where(User.id != DEFAULT_USER_ID)).all()
    registered_students = sum(1 for u in users if u.role == "student")
    reg_by_day = {d: 0 for d in window_dates}
    new_registrations = 0
    for u in users:
        if u.role != "student":
            continue
        d = _as_utc(u.created_at).date().isoformat()
        if d in reg_by_day:
            reg_by_day[d] += 1
            new_registrations += 1

    # --- Study activity (per-day answered/correct) ---
    acts = db.scalars(select(StudentDailyActivity)).all()
    act_by_day = {d: [0, 0] for d in window_dates}  # [answered, correct]
    answered = 0
    correct = 0
    active_ids: set[str] = set()
    for a in acts:
        if a.date_key in window_set:
            act_by_day[a.date_key][0] += a.answered
            act_by_day[a.date_key][1] += a.correct
            answered += a.answered
            correct += a.correct
            if a.answered > 0:
                active_ids.add(a.user_id)
    accuracy_pct = round(correct / answered * 100, 1) if answered > 0 else 0.0

    # --- Mock attempts ---
    attempts = db.scalars(select(ExamAttempt)).all()
    started_in_window = [at for at in attempts if _as_utc(at.started_at) >= cutoff]
    mock_started = len(started_in_window)
    mock_completed = sum(1 for at in started_in_window if at.submitted_at is not None)
    completion_rate = (
        round(mock_completed / mock_started * 100, 1) if mock_started > 0 else 0.0
    )

    # --- Most-practiced sections (aggregate across all students) ---
    section_totals: dict[str, list[int]] = {}
    for lp in db.scalars(select(LearningProgress)).all():
        bucket = section_totals.setdefault(lp.section, [0, 0])
        bucket[0] += lp.attempts_count
        bucket[1] += lp.correct_count
    top_sections = sorted(
        (
            AnalyticsSection(
                section=section,
                attempts=att,
                correct=cor,
                accuracy_pct=round(cor / att * 100, 1) if att > 0 else 0.0,
            )
            for section, (att, cor) in section_totals.items()
        ),
        key=lambda s: s.attempts,
        reverse=True,
    )[:6]

    return AdminAnalytics(
        window_days=days,
        registered_students=registered_students,
        new_registrations=new_registrations,
        active_students=len(active_ids),
        questions_answered=answered,
        questions_correct=correct,
        accuracy_pct=accuracy_pct,
        mock_started=mock_started,
        mock_completed=mock_completed,
        completion_rate=completion_rate,
        activity_by_day=[
            AnalyticsDayPoint(date=d, answered=act_by_day[d][0], correct=act_by_day[d][1])
            for d in window_dates
        ],
        registrations_by_day=[
            AnalyticsRegistrationDay(date=d, count=reg_by_day[d]) for d in window_dates
        ],
        top_sections=top_sections,
        guest_tracking_enabled=False,
        generated_at=now,
    )
