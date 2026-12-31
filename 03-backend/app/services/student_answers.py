"""What each student answered and got wrong, question by question, for the admin console.

One row per student and question (student_question_progress), so practice and mock answers
to the same question are counted together. The wrong choice comes from mistake_bank.
"""
from __future__ import annotations

from datetime import timezone
from typing import Literal

from sqlalchemy import Select, and_, func, not_, select, true
from sqlalchemy.orm import Session, selectinload

from app.config import DEFAULT_USER_ID
from app.models import MistakeBank, Question, StudentQuestionProgress, User
from app.schemas import (
    AdminStudentAnswerCounts,
    AdminStudentAnswerItem,
    AdminStudentAnswerPage,
    GradedOptionReview,
)
from app.services.audio import resolve_audio_url

RECENT_PER_STUDENT = 3

AnswerGroup = Literal["all", "answered", "wrong", "still_wrong", "blank"]

# The newest miss was a mock question left empty. Never null, so it can be negated.
_missed_empty = and_(
    MistakeBank.id.is_not(None),
    MistakeBank.last_wrong_option_id.is_(None),
    MistakeBank.last_attempt_id.is_not(None),
)
_misses = StudentQuestionProgress.times_seen - StudentQuestionProgress.times_correct
_last_wrong = StudentQuestionProgress.last_correct.is_(False)
_GROUPS = {
    "all": true(),
    "answered": not_(and_(_last_wrong, _missed_empty)),
    "wrong": and_(_misses > 0, not_(and_(_misses == 1, _missed_empty))),
    "still_wrong": and_(_last_wrong, not_(_missed_empty)),
    "blank": and_(_last_wrong, _missed_empty),
}
_THEIR_MISTAKE = and_(
    MistakeBank.user_id == StudentQuestionProgress.user_id,
    MistakeBank.question_id == StudentQuestionProgress.question_id,
)


def _wrong_choice(
    qp: StudentQuestionProgress, mistake: MistakeBank | None, option_ids: set[str]
) -> tuple[str, str | None]:
    if qp.times_correct >= qp.times_seen:
        return "none", None
    if mistake is not None and mistake.last_wrong_option_id in option_ids:
        return "chosen", mistake.last_wrong_option_id
    if mistake is not None and mistake.last_wrong_option_id is None and mistake.last_attempt_id:
        return "blank", None
    return "unknown", None


def _items(db: Session, query: Select) -> list[AdminStudentAnswerItem]:
    rows = db.execute(
        query.add_columns(User, Question, MistakeBank)
        .join(User, User.id == StudentQuestionProgress.user_id)
        .join(Question, Question.id == StudentQuestionProgress.question_id)
        .outerjoin(MistakeBank, _THEIR_MISTAKE)
        .options(selectinload(Question.options))
        # The id makes the order fixed when a mock saves many answers at one moment.
        .order_by(StudentQuestionProgress.updated_at.desc(), StudentQuestionProgress.id)
    ).all()
    items = []
    for qp, user, question, mistake in rows:
        choice, option_id = _wrong_choice(qp, mistake, {o.id for o in question.options})
        when = qp.updated_at
        items.append(
            AdminStudentAnswerItem(
                student_id=user.id,
                student_name=user.display_name,
                question_id=question.id,
                exam_code=question.exam_code,
                section=question.section,
                prompt=question.prompt,
                explanation=question.explanation or "",
                audio_url=resolve_audio_url(question.audio_url),
                options=[
                    GradedOptionReview(
                        id=o.id, text=o.text, is_correct=o.is_correct, explanation=o.explanation
                    )
                    for o in question.options
                ],
                times_seen=qp.times_seen,
                times_correct=qp.times_correct,
                last_correct=qp.last_correct,
                last_answered_at=when if when.tzinfo else when.replace(tzinfo=timezone.utc),
                wrong_choice=choice,
                wrong_option_id=option_id,
            )
        )
    return items


def build_recent_answers(db: Session, limit: int) -> list[AdminStudentAnswerItem]:
    """At most a few per student, or one submitted mock would push everybody else off."""
    ranked = (
        select(
            StudentQuestionProgress.id,
            func.row_number()
            .over(
                partition_by=StudentQuestionProgress.user_id,
                order_by=(StudentQuestionProgress.updated_at.desc(), StudentQuestionProgress.id),
            )
            .label("place"),
        )
        .join(User, User.id == StudentQuestionProgress.user_id)
        .outerjoin(MistakeBank, _THEIR_MISTAKE)
        .where(User.role == "student", User.id != DEFAULT_USER_ID, not_(_GROUPS["blank"]))
        .subquery()
    )
    newest = select(ranked.c.id).where(ranked.c.place <= RECENT_PER_STUDENT)
    return _items(
        db,
        select(StudentQuestionProgress)
        .where(StudentQuestionProgress.id.in_(newest))
        .limit(limit),
    )


def build_student_answers(
    db: Session, user_id: str, *, group: AnswerGroup = "all", limit: int = 20, offset: int = 0
) -> AdminStudentAnswerPage:
    mine = StudentQuestionProgress.user_id == user_id
    counts = AdminStudentAnswerCounts(
        **{
            name: db.scalar(
                select(func.count())
                .select_from(StudentQuestionProgress)
                .outerjoin(MistakeBank, _THEIR_MISTAKE)
                .where(mine, rule)
            )
            or 0
            for name, rule in _GROUPS.items()
        }
    )
    rule = _GROUPS[group]
    return AdminStudentAnswerPage(
        counts=counts,
        total=getattr(counts, group),
        limit=limit,
        offset=offset,
        answers=_items(
            db,
            select(StudentQuestionProgress)
            .where(mine, rule)
            .limit(limit)
            .offset(offset),
        ),
    )
