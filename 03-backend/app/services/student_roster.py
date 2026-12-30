"""Who is studying and who has gone quiet: one row per student for the admin Overview.

Only aggregates the student's own tables already hold. "Last active" comes from what a
student did (signed in, answered, sat a mock), not from sessions: a session lives for 30
days, so an open one says nothing about whether the student is there.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.orm import Session, defer, selectinload

from app.config import DEFAULT_USER_ID
from app.models import (
    ExamAttempt,
    LearningProgress,
    StudentAnswer,
    StudentDailyActivity,
    User,
    UserSession,
)
from app.schemas import (
    AdminStudentCounts,
    AdminStudentPage,
    AdminStudentRow,
    StudentMockAttemptItem,
)
from app.services.mock_blanks import MockBlanks, really_answered

# Seen doing something this recently counts as "active now".
ACTIVE_NOW = timedelta(minutes=15)
# Studied this recently counts as "today". A plain 24 hours, because students live in
# different time zones and have no shared midnight.
STUDIED_TODAY = timedelta(hours=24)
# No studying for this many days flags the student as quiet.
QUIET_AFTER = timedelta(days=3)
# Fewer answers than this in a section is too little to call it a weakness.
MIN_ANSWERS_FOR_WEAKEST = 5

StudentGroup = Literal["all", "quiet", "active_now", "studied_today"]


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


def _weakest(
    level: str | None, rows: list[LearningProgress], blanks: MockBlanks
) -> tuple[str, float] | None:
    """Lowest-accuracy section of that level and its accuracy, empty mock questions apart."""
    found = []
    for lp in rows:
        blank = blanks.in_section(lp.user_id, lp.exam_code, lp.section)
        answered = really_answered(lp.attempts_count, lp.correct_count, blank)
        if lp.exam_code == level and answered >= MIN_ANSWERS_FOR_WEAKEST:
            found.append((lp.section, round(lp.correct_count / answered * 100, 1)))
    return min(found, key=lambda f: f[1], default=None)


@dataclass
class _Student:
    user: User
    studied: datetime | None
    active: datetime | None
    now: datetime

    @property
    def is_quiet(self) -> bool:
        """A deactivated account cannot study, so it is never a student to chase."""
        since = self.studied or _as_utc(self.user.created_at)
        return self.user.is_active and self.now - since >= QUIET_AFTER

    def is_in(self, group: StudentGroup) -> bool:
        if group == "quiet":
            return self.is_quiet
        if group == "active_now":
            return self.active is not None and self.now - self.active <= ACTIVE_NOW
        if group == "studied_today":
            return self.studied is not None and self.now - self.studied <= STUDIED_TODAY
        return True


def _all_students(db: Session) -> list[_Student]:
    now = datetime.now(timezone.utc)
    studied = last_studied(db)
    active = last_active(db, studied)
    return [
        _Student(user=u, studied=studied.get(u.id), active=active.get(u.id), now=now)
        for u in db.scalars(
            select(User).where(User.role == "student", User.id != DEFAULT_USER_ID)
        ).all()
    ]


def _count(students: list[_Student]) -> AdminStudentCounts:
    return AdminStudentCounts(
        **{g: sum(s.is_in(g) for s in students) for g in AdminStudentCounts.model_fields}
    )


def count_students(db: Session) -> AdminStudentCounts:
    return _count(_all_students(db))


def build_student_page(
    db: Session, *, q: str = "", group: StudentGroup = "all", limit: int = 25, offset: int = 0
) -> AdminStudentPage:
    """One page of students. Everyone: quiet ones first (longest silence on top), then the
    rest, deactivated accounts last. Active now / studied today: the newest first."""
    students = _all_students(db)
    counts = _count(students)
    needle = q.strip().casefold()
    found = [
        s
        for s in students
        if s.is_in(group)
        and (needle in s.user.email.casefold() or needle in s.user.display_name.casefold())
    ]
    if group == "active_now":
        found.sort(key=lambda s: (s.active, s.user.id), reverse=True)
    elif group == "studied_today":
        found.sort(key=lambda s: (s.studied, s.user.id), reverse=True)
    else:
        found.sort(
            key=lambda s: (
                not s.user.is_active,
                not s.is_quiet,
                s.studied or _as_utc(s.user.created_at),
                s.user.id,
            )
        )
    return AdminStudentPage(
        counts=counts,
        total=len(found),
        limit=limit,
        offset=offset,
        students=_rows(db, found[offset : offset + limit]),
    )


def _rows(db: Session, students: list[_Student]) -> list[AdminStudentRow]:
    """Study details, read only for the students on this page."""
    if not students:
        return []
    ids = [s.user.id for s in students]
    # Days are the student's own calendar days, so in Japan or Nepal "today" can already be
    # tomorrow in UTC. No upper bound, or this morning's work would be missing.
    since = (students[0].now.date() - timedelta(days=6)).isoformat()
    blanks = MockBlanks(db, ids)
    week: dict[str, tuple[int, int]] = {}
    for day in db.scalars(
        select(StudentDailyActivity).where(
            StudentDailyActivity.date_key >= since, StudentDailyActivity.user_id.in_(ids)
        )
    ).all():
        answered, correct = week.get(day.user_id, (0, 0))
        blank = blanks.on_day(day.user_id, day.date_key)
        week[day.user_id] = (
            answered + really_answered(day.answered, day.correct, blank),
            correct + day.correct,
        )
    progress: dict[str, list[LearningProgress]] = {}
    for lp in db.scalars(select(LearningProgress).where(LearningProgress.user_id.in_(ids))).all():
        progress.setdefault(lp.user_id, []).append(lp)
    newest_mock: dict[str, ExamAttempt] = {}
    for at in db.scalars(
        select(ExamAttempt)
        .options(selectinload(ExamAttempt.result), defer(ExamAttempt.question_snapshot_json))
        .where(ExamAttempt.status != "abandoned", ExamAttempt.user_id.in_(ids))
        .order_by(ExamAttempt.started_at.desc())
    ).all():
        newest_mock.setdefault(at.user_id, at)

    rows: list[AdminStudentRow] = []
    for s in students:
        u = s.user
        answered, correct = week.get(u.id, (0, 0))
        level = _level(u, progress.get(u.id, []))
        weakest = _weakest(level, progress.get(u.id, []), blanks)
        mock = newest_mock.get(u.id)
        result = mock.result if mock else None
        rows.append(
            AdminStudentRow(
                id=u.id,
                email=u.email,
                display_name=u.display_name,
                is_active=u.is_active,
                level=level,
                created_at=u.created_at,
                last_active_at=s.active,
                last_studied_at=s.studied,
                is_quiet=s.is_quiet,
                answered_7d=answered,
                accuracy_7d=round(correct / answered * 100, 1) if answered else None,
                weakest_section=weakest[0] if weakest else None,
                weakest_accuracy_pct=weakest[1] if weakest else None,
                last_mock=StudentMockAttemptItem(
                    id=mock.id,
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
    return rows
