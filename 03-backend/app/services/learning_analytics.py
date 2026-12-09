"""Admin learning-outcome analytics.

Where admin_analytics answers "how much is the platform used", this answers "how well are
students doing". Everything is a cross-student aggregate from real tables — per-section
mastery (learning_progress), day-by-day accuracy (student_daily_activity), mock pass rates
(exam_results), and the hardest questions (student_question_progress). No individual's
private answers are ever exposed; the hardest-question ranking only considers questions
seen enough times across all students to be statistically meaningful.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    ExamAttempt,
    ExamResult,
    LearningProgress,
    Question,
    StudentDailyActivity,
    StudentQuestionProgress,
)
from app.schemas import (
    AdminLearningAnalytics,
    HardestQuestion,
    LearningDayPoint,
    LearningSectionMastery,
    MockPassRate,
)

# A question must have been seen at least this many times (summed across students) before
# it can appear in the "hardest questions" ranking — stops a single wrong answer on a
# rarely-seen item from topping the list.
MIN_ATTEMPTS_FOR_HARDEST = 5
HARDEST_LIMIT = 10


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def build_learning_analytics(db: Session, days: int) -> AdminLearningAnalytics:
    now = datetime.now(timezone.utc)
    today = now.date()
    window_dates = [(today - timedelta(days=i)).isoformat() for i in range(days - 1, -1, -1)]
    window_set = set(window_dates)
    cutoff = now - timedelta(days=days)

    # --- Day-by-day accuracy (study answers) ---
    day_buckets = {d: [0, 0] for d in window_dates}  # [answered, correct]
    total_answered = 0
    total_correct = 0
    for a in db.scalars(select(StudentDailyActivity)).all():
        if a.date_key in window_set:
            day_buckets[a.date_key][0] += a.answered
            day_buckets[a.date_key][1] += a.correct
            total_answered += a.answered
            total_correct += a.correct
    overall_accuracy = round(total_correct / total_answered * 100, 1) if total_answered else 0.0

    # --- Per-section mastery (aggregate across all students) ---
    section_totals: dict[str, list[int]] = {}
    for lp in db.scalars(select(LearningProgress)).all():
        bucket = section_totals.setdefault(lp.section, [0, 0])
        bucket[0] += lp.attempts_count
        bucket[1] += lp.correct_count
    section_mastery = sorted(
        (
            LearningSectionMastery(
                section=section,
                attempts=att,
                correct=cor,
                accuracy_pct=round(cor / att * 100, 1) if att else 0.0,
            )
            for section, (att, cor) in section_totals.items()
        ),
        key=lambda s: s.accuracy_pct,
    )

    # --- Mock pass rates (per exam + overall), scoped to results created in the window ---
    attempt_exam = {a.id: a.exam_code for a in db.scalars(select(ExamAttempt)).all()}
    exam_stats: dict[str, list[int]] = {}  # exam -> [completed, passed]
    mock_completed = 0
    mock_passed = 0
    for r in db.scalars(select(ExamResult)).all():
        if _as_utc(r.created_at) < cutoff:
            continue
        exam = attempt_exam.get(r.attempt_id, "?")
        bucket = exam_stats.setdefault(exam, [0, 0])
        bucket[0] += 1
        mock_completed += 1
        if r.passed:
            bucket[1] += 1
            mock_passed += 1
    # Started-in-window attempt counts per exam, for the completion denominator context.
    started_per_exam: dict[str, int] = {}
    for a in db.scalars(select(ExamAttempt)).all():
        if _as_utc(a.started_at) >= cutoff:
            started_per_exam[a.exam_code] = started_per_exam.get(a.exam_code, 0) + 1
    pass_rate_by_exam = sorted(
        (
            MockPassRate(
                exam_code=exam,
                attempts=started_per_exam.get(exam, completed),
                completed=completed,
                passed=passed,
                pass_rate_pct=round(passed / completed * 100, 1) if completed else 0.0,
            )
            for exam, (completed, passed) in exam_stats.items()
        ),
        key=lambda m: m.exam_code,
    )
    overall_pass_rate = round(mock_passed / mock_completed * 100, 1) if mock_completed else 0.0

    # --- Hardest questions (cross-student accuracy on sufficiently-seen questions) ---
    seen_correct: dict[str, list[int]] = {}  # question_id -> [seen, correct]
    for sqp in db.scalars(select(StudentQuestionProgress)).all():
        bucket = seen_correct.setdefault(sqp.question_id, [0, 0])
        bucket[0] += sqp.times_seen
        bucket[1] += sqp.times_correct
    candidates = [
        (qid, seen, correct)
        for qid, (seen, correct) in seen_correct.items()
        if seen >= MIN_ATTEMPTS_FOR_HARDEST
    ]
    candidates.sort(key=lambda c: (c[1] and c[2] / c[1], -c[1]))
    hardest: list[HardestQuestion] = []
    for qid, seen, correct in candidates[:HARDEST_LIMIT]:
        q = db.get(Question, qid)
        if q is None:
            continue
        hardest.append(
            HardestQuestion(
                question_id=qid,
                exam_code=q.exam_code,
                section=q.section,
                prompt=q.prompt,
                seen=seen,
                correct=correct,
                accuracy_pct=round(correct / seen * 100, 1) if seen else 0.0,
            )
        )

    return AdminLearningAnalytics(
        window_days=days,
        total_answered=total_answered,
        total_correct=total_correct,
        overall_accuracy_pct=overall_accuracy,
        mock_completed=mock_completed,
        mock_passed=mock_passed,
        overall_pass_rate_pct=overall_pass_rate,
        min_attempts_for_hardest=MIN_ATTEMPTS_FOR_HARDEST,
        section_mastery=section_mastery,
        hardest_questions=hardest,
        accuracy_by_day=[
            LearningDayPoint(
                date=d,
                answered=day_buckets[d][0],
                correct=day_buckets[d][1],
                accuracy_pct=round(day_buckets[d][1] / day_buckets[d][0] * 100, 1)
                if day_buckets[d][0]
                else 0.0,
            )
            for d in window_dates
        ],
        pass_rate_by_exam=pass_rate_by_exam,
        generated_at=now,
    )
