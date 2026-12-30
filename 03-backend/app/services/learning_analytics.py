"""Admin learning analytics: what students get wrong, so it can be taught or fixed.

Sections and questions are judged on each student's latest answer to each question, so one
student repeating a question twenty times does not outweigh everybody else, and a question
that was missed once and then learned stops counting against anyone.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session, selectinload

from app.models import ExamAttempt, Question, StudentAnswer, StudentQuestionProgress, User
from app.schemas import (
    AdminLearningAnalytics,
    LearningDayPoint,
    LearningSection,
    MissedQuestion,
    MissedQuestionDetail,
    MissedQuestionOption,
    MockLevelResult,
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

# With fewer answers than this a section is not called weak or strong.
MIN_ANSWERS_FOR_SECTION = 10
# Most-missed questions sent per level.
MISSED_PER_LEVEL = 10
# Reading questions carry a whole passage; the list needs only the start.
PROMPT_PREVIEW = 200
# This many picks of one wrong choice, and more than the marked answer got, suggests the
# answer key itself may be wrong.
MIN_PICKS_TO_DOUBT_KEY = 3


def _answers_by_question(db: Session, window: Window) -> list:
    """Per question: students who tried it, and how many got it right the last time."""
    right = func.sum(case((StudentQuestionProgress.last_correct.is_(True), 1), else_=0))
    return list(
        db.execute(
            select(
                Question.id,
                Question.exam_code,
                Question.section,
                Question.is_active,
                func.count().label("tried"),
                right.label("right"),
                func.sum(
                    StudentQuestionProgress.times_seen - StudentQuestionProgress.times_correct
                ).label("times_wrong"),
            )
            .join(StudentQuestionProgress, StudentQuestionProgress.question_id == Question.id)
            .join(User, User.id == StudentQuestionProgress.user_id)
            .where(*latest_answers(window))
            .group_by(Question.id, Question.exam_code, Question.section, Question.is_active)
        ).all()
    )


def _sections(rows: list) -> list[LearningSection]:
    totals: dict[tuple[str, str], list[int]] = {}
    for r in rows:
        t = totals.setdefault((r.exam_code, r.section), [0, 0])
        t[0] += r.tried
        t[1] += r.right
    out = [
        LearningSection(
            exam_code=exam,
            section=section,
            answers=answers,
            right=right,
            accuracy_pct=pct(right, answers),
            enough_answers=answers >= MIN_ANSWERS_FOR_SECTION,
        )
        for (exam, section), (answers, right) in totals.items()
    ]
    # Weakest first; sections with too few answers to judge go last.
    out.sort(key=lambda s: (not s.enough_answers, s.accuracy_pct, s.exam_code, s.section))
    return out


def _most_missed(db: Session, rows: list) -> list[MissedQuestion]:
    """Worst first. The score is students who missed it x the share who missed it: 15 of 20
    beats both 2 of 2 (hardly any evidence) and 40 of 200 (most people know it)."""

    def order(r):
        missed = r.tried - r.right
        return (-missed * missed / r.tried, -r.times_wrong, r.id)

    per_level: dict[str, int] = {}
    chosen = []
    for r in sorted((r for r in rows if r.is_active and r.right < r.tried), key=order):
        per_level[r.exam_code] = per_level.get(r.exam_code, 0) + 1
        if per_level[r.exam_code] <= MISSED_PER_LEVEL:
            chosen.append(r)
    if not chosen:
        return []
    prompts = dict(
        db.execute(
            select(Question.id, func.substr(Question.prompt, 1, PROMPT_PREVIEW)).where(
                Question.id.in_([r.id for r in chosen])
            )
        ).all()
    )
    return [
        MissedQuestion(
            question_id=r.id,
            exam_code=r.exam_code,
            section=r.section,
            prompt=prompts.get(r.id, ""),
            students_tried=r.tried,
            students_missed=r.tried - r.right,
        )
        for r in chosen
    ]


def _mock_results(handed_in: list) -> list[MockLevelResult]:
    levels: dict[str, list] = {}
    for m in handed_in:
        levels.setdefault(m.exam_code, []).append(m)
    return [
        MockLevelResult(
            exam_code=exam,
            finished=len(ms),
            passed=sum(1 for m in ms if m.passed),
            # In percent, because papers without listening are scored out of less.
            avg_score_pct=round(
                sum(m.scaled_score / m.max_score * 100 for m in ms if m.max_score) / len(ms), 1
            ),
            questions=sum(m.raw_total for m in ms),
            blank=sum(m.blank for m in ms),
        )
        for exam, ms in sorted(levels.items())
    ]


def build_learning_analytics(db: Session, days: int) -> AdminLearningAnalytics:
    now = datetime.now(timezone.utc)
    window = Window(db, days)
    mocks = mock_attempts(db, window.previous_start)
    daily = daily_totals(db, window.previous + window.current, mocks)
    rows = _answers_by_question(db, window)

    right, wrong, blank, _ = (sum(col) for col in zip(*(daily[d] for d in window.current)))
    right_before, wrong_before, _, _ = (
        sum(col) for col in zip(*(daily[d] for d in window.previous))
    )
    handed_in = [
        m
        for m in mocks
        if m.submitted_at is not None
        and m.raw_total is not None
        and day_of(m.submitted_at) >= window.first
    ]
    full = [m for m in handed_in if m.mode == "full"]
    passed = sum(1 for m in full if m.passed)

    return AdminLearningAnalytics(
        window_days=days,
        total_answered=right + wrong + blank,
        total_correct=right,
        total_blank=blank,
        overall_accuracy_pct=pct(right, right + wrong),
        previous_accuracy_pct=pct(right_before, right_before + wrong_before),
        previous_answered=right_before + wrong_before,
        mock_completed=len(full),
        mock_passed=passed,
        overall_pass_rate_pct=pct(passed, len(full)),
        section_mocks=len(handed_in) - len(full),
        min_answers_for_section=MIN_ANSWERS_FOR_SECTION,
        sections=_sections(rows),
        missed_questions=_most_missed(db, rows),
        accuracy_by_day=[
            LearningDayPoint(date=d, right=daily[d][0], wrong=daily[d][1]) for d in window.current
        ],
        mocks_by_exam=_mock_results(full),
        generated_at=now,
    )


def build_missed_question(db: Session, question_id: str, days: int) -> MissedQuestionDetail | None:
    """One question in full, with how often each choice was picked in mocks. Practice stores
    only right or wrong, so there is nothing to count there."""
    question = db.scalar(
        select(Question).options(selectinload(Question.options)).where(Question.id == question_id)
    )
    if question is None:
        return None
    window = Window(db, days)
    picks = dict(
        db.execute(
            select(StudentAnswer.selected_option_id, func.count())
            .join(ExamAttempt, ExamAttempt.id == StudentAnswer.attempt_id)
            .join(User, User.id == ExamAttempt.user_id)
            .where(
                *IS_STUDENT,
                StudentAnswer.question_id == question_id,
                ExamAttempt.submitted_at >= window.start,
            )
            .group_by(StudentAnswer.selected_option_id)
        ).all()
    )
    options = [
        MissedQuestionOption(text=o.text, is_correct=o.is_correct, picks=picks.get(o.id, 0))
        for o in question.options
    ]
    best_right = max((o.picks for o in options if o.is_correct), default=0)
    best_wrong = max((o.picks for o in options if not o.is_correct), default=0)
    return MissedQuestionDetail(
        question_id=question.id,
        prompt=question.prompt,
        explanation=question.explanation or "",
        options=options,
        mock_answers=sum(o.picks for o in options),
        mock_blank=picks.get(None, 0),
        doubt_key=best_wrong >= MIN_PICKS_TO_DOUBT_KEY and best_wrong > best_right,
    )
