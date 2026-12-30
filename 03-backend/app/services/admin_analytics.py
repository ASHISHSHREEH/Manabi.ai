"""Admin usage analytics: is anyone using the site, how often, and which content.

Registered students only. Guests leave nothing on the server, so guest_tracking_enabled is
False and the page says so rather than inventing figures.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import and_, case, func, select
from sqlalchemy.orm import Session

from app.models import Question, StudentDailyActivity, StudentQuestionProgress, User
from app.schemas import (
    AdminAnalytics,
    AnalyticsContentUse,
    AnalyticsDayPoint,
    AnalyticsMockUse,
    AnalyticsRegistrationDay,
    AnalyticsStudyHabit,
)
from app.services.analytics_data import (
    IS_STUDENT,
    Window,
    daily_totals,
    day_of,
    latest_answers,
    mock_attempts,
    pct,
)
from app.services.exam_engine import is_resumable

# How many different days a student studied: (label, fewest days, most days).
HABITS = (
    ("Did not study", 0, 0),
    ("1 day", 1, 1),
    ("2 or 3 days", 2, 3),
    ("4 days or more", 4, None),
)


def _students(db: Session, window: Window) -> list:
    """One row per student: sign-up time, and on how many days they studied in this window,
    in the one before, and ever."""

    def days_from(first: str, last: str):
        return func.coalesce(
            func.sum(case((StudentDailyActivity.date_key.between(first, last), 1), else_=0)), 0
        )

    return list(
        db.execute(
            select(
                User.created_at,
                days_from(window.first, window.last).label("days"),
                days_from(window.previous[0], window.previous[-1]).label("days_before"),
                func.count(StudentDailyActivity.id).label("days_ever"),
            )
            .outerjoin(
                StudentDailyActivity,
                and_(StudentDailyActivity.user_id == User.id, StudentDailyActivity.answered > 0),
            )
            .where(*IS_STUDENT)
            .group_by(User.id, User.created_at)
        ).all()
    )


def _content_use(db: Session, window: Window) -> list[AnalyticsContentUse]:
    """Every level and section in the bank, most used first."""
    bank = db.execute(
        select(Question.exam_code, Question.section, func.count().label("questions"))
        .where(Question.is_active.is_(True))
        .group_by(Question.exam_code, Question.section)
    ).all()
    used = {
        (r.exam_code, r.section): r
        for r in db.execute(
            select(
                Question.exam_code,
                Question.section,
                func.count(StudentQuestionProgress.user_id.distinct()).label("students"),
                func.count(StudentQuestionProgress.question_id.distinct()).label("tried"),
            )
            .join(StudentQuestionProgress, StudentQuestionProgress.question_id == Question.id)
            .join(User, User.id == StudentQuestionProgress.user_id)
            .where(*latest_answers(window), Question.is_active.is_(True))
            .group_by(Question.exam_code, Question.section)
        )
    }
    rows = []
    for b in bank:
        u = used.get((b.exam_code, b.section))
        rows.append(
            AnalyticsContentUse(
                exam_code=b.exam_code,
                section=b.section,
                questions=b.questions,
                questions_tried=u.tried if u else 0,
                students=u.students if u else 0,
            )
        )
    rows.sort(key=lambda r: (-r.students, -r.questions_tried, r.exam_code, r.section))
    return rows


def _mock_use(mocks: list, now: datetime) -> list[AnalyticsMockUse]:
    """What became of the mocks started in the window, per level."""
    levels: dict[str, AnalyticsMockUse] = {}
    for m in mocks:
        row = levels.setdefault(
            m.exam_code,
            AnalyticsMockUse(exam_code=m.exam_code, started=0, finished=0, still_open=0, given_up=0),
        )
        row.started += 1
        if m.submitted_at is not None:
            row.finished += 1
        elif is_resumable(m, now):
            row.still_open += 1
        else:
            row.given_up += 1
    return sorted(levels.values(), key=lambda r: (-r.started, r.exam_code))


def build_analytics(db: Session, days: int) -> AdminAnalytics:
    now = datetime.now(timezone.utc)
    window = Window(db, days)
    mocks = mock_attempts(db, window.previous_start)
    daily = daily_totals(db, window.previous + window.current, mocks)
    students = _students(db, window)

    sign_ups = {d: 0 for d in window.previous + window.current}
    for s in students:
        day = day_of(s.created_at)
        if day in sign_ups:
            sign_ups[day] += 1

    right, wrong, blank, _ = (sum(col) for col in zip(*(daily[d] for d in window.current)))
    started = [m for m in mocks if day_of(m.started_at) >= window.first]
    mock_use = _mock_use(started, now)
    finished = sum(m.finished for m in mock_use)
    still_open = sum(m.still_open for m in mock_use)

    return AdminAnalytics(
        window_days=days,
        registered_students=len(students),
        new_registrations=sum(sign_ups[d] for d in window.current),
        previous_new_registrations=sum(sign_ups[d] for d in window.previous),
        active_students=sum(1 for s in students if s.days > 0),
        previous_active_students=sum(1 for s in students if s.days_before > 0),
        never_studied=sum(1 for s in students if s.days_ever == 0),
        questions_answered=right + wrong + blank,
        previous_questions_answered=sum(sum(daily[d][:3]) for d in window.previous),
        questions_correct=right,
        questions_blank=blank,
        accuracy_pct=pct(right, right + wrong),
        mock_started=len(started),
        mock_completed=finished,
        # Mocks someone is still sitting have not been given up on.
        completion_rate=pct(finished, len(started) - still_open),
        activity_by_day=[
            AnalyticsDayPoint(date=d, right=r, wrong=w, blank=b, students=n)
            for d, (r, w, b, n) in ((d, daily[d]) for d in window.current)
        ],
        registrations_by_day=[
            AnalyticsRegistrationDay(date=d, count=sign_ups[d]) for d in window.current
        ],
        study_habits=[
            AnalyticsStudyHabit(
                label=label,
                students=sum(
                    1 for s in students if s.days >= low and (high is None or s.days <= high)
                ),
            )
            for label, low, high in HABITS
        ],
        content_use=_content_use(db, window),
        mocks_by_exam=mock_use,
        guest_tracking_enabled=False,
        generated_at=now,
    )
