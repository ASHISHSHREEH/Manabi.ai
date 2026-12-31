"""Admin mock-examination oversight.

Per-exam attempt / completion / pass aggregates plus the most recent attempts across all
students, scoped to a trailing window. Pulled from exam_attempts + exam_results; the exam
blueprints (sections, pass rules) are surfaced separately in the Levels view. Admin-only
and aggregate, except the recent-attempts list which names the student (admins already see
per-student activity elsewhere) — never any answer content.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ExamAttempt, ExamResult, User
from app.schemas import AdminMockOverview, MockExamStat, MockRecentAttempt
from app.services.blueprints import EXAM_BLUEPRINTS

RECENT_LIMIT = 20


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _exam_name(code: str) -> str:
    bp = EXAM_BLUEPRINTS.get(code)
    return bp.name if bp else code


def build_mock_overview(db: Session, days: int) -> AdminMockOverview:
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=days)

    results_by_attempt = {r.attempt_id: r for r in db.scalars(select(ExamResult)).all()}
    users = {u.id: u for u in db.scalars(select(User)).all()}

    window_attempts = [
        a for a in db.scalars(select(ExamAttempt)).all() if _as_utc(a.started_at) >= cutoff
    ]

    # Per-exam aggregation.
    buckets: dict[str, dict] = {}
    for a in window_attempts:
        b = buckets.setdefault(
            a.exam_code,
            {"started": 0, "completed": 0, "passed": 0, "score_sum": 0, "scored": 0,
             "acc_sum": 0.0, "in_progress": 0},
        )
        b["started"] += 1
        b["in_progress"] += a.status == "in_progress"
        res = results_by_attempt.get(a.id)
        if a.submitted_at is not None and res is not None:
            b["completed"] += 1
            if res.passed:
                b["passed"] += 1
            # Section mocks and papers without listening are scored out of less, so they
            # would drag the average down without the students doing any worse.
            bp = EXAM_BLUEPRINTS.get(a.exam_code)
            if a.mode == "full" and bp and res.max_score == bp.max_score:
                b["score_sum"] += res.scaled_score
                b["scored"] += 1
            b["acc_sum"] += res.accuracy_pct

    exams = []
    for code, b in buckets.items():
        completed = b["completed"]
        started = b["started"]
        exams.append(
            MockExamStat(
                exam_code=code,
                exam_name=_exam_name(code),
                started=started,
                completed=completed,
                in_progress=b["in_progress"],
                completion_rate=round(completed / started * 100, 1) if started else 0.0,
                passed=b["passed"],
                pass_rate=round(b["passed"] / completed * 100, 1) if completed else 0.0,
                avg_scaled_score=round(b["score_sum"] / b["scored"], 1) if b["scored"] else None,
                avg_accuracy_pct=round(b["acc_sum"] / completed, 1) if completed else None,
            )
        )
    exams.sort(key=lambda e: e.exam_code)

    # Most recent attempts across all students.
    recent_sorted = sorted(
        window_attempts, key=lambda a: _as_utc(a.started_at), reverse=True
    )[:RECENT_LIMIT]
    recent: list[MockRecentAttempt] = []
    for a in recent_sorted:
        res = results_by_attempt.get(a.id)
        u = users.get(a.user_id)
        recent.append(
            MockRecentAttempt(
                id=a.id,
                exam_code=a.exam_code,
                user_id=a.user_id,
                student_email=u.email if u else "—",
                student_name=u.display_name if u else "—",
                mode=a.mode,
                status=a.status,
                started_at=a.started_at,
                submitted_at=a.submitted_at,
                scaled_score=res.scaled_score if res else None,
                max_score=res.max_score if res else None,
                passed=res.passed if res else None,
                accuracy_pct=res.accuracy_pct if res else None,
            )
        )

    return AdminMockOverview(
        window_days=days,
        total_attempts=len(window_attempts),
        total_completed=sum(e.completed for e in exams),
        exams=exams,
        recent=recent,
        generated_at=now,
    )
