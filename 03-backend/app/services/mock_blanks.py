"""Questions a student left empty in a mock.

The exam engine books them as wrong answers, because the exam scores them that way. They say
nothing about what a student knows, so the admin pages take them out again: otherwise one
unfinished mock makes a student look bad at everything it did not reach.
"""
from __future__ import annotations

from collections import Counter
from datetime import timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import ExamAttempt, Question, StudentAnswer


class MockBlanks:
    """Counts for these students, per study day and per section."""

    def __init__(self, db: Session, user_ids: list[str]):
        self._day: Counter = Counter()
        self._section: Counter = Counter()
        for user_id, when, exam, section, n in db.execute(
            select(
                ExamAttempt.user_id,
                ExamAttempt.submitted_at,
                ExamAttempt.exam_code,
                Question.section,
                func.count(),
            )
            .join(StudentAnswer, StudentAnswer.attempt_id == ExamAttempt.id)
            .join(Question, Question.id == StudentAnswer.question_id)
            .where(
                ExamAttempt.user_id.in_(user_ids),
                ExamAttempt.submitted_at.is_not(None),
                StudentAnswer.selected_option_id.is_(None),
                # Editing a question clears the saved choice; a right answer was never empty.
                StudentAnswer.is_correct.is_(False),
            )
            .group_by(
                ExamAttempt.user_id, ExamAttempt.submitted_at, ExamAttempt.exam_code, Question.section
            )
        ).all():
            # The engine books a mock on the UTC day it was handed in.
            utc = when.astimezone(timezone.utc) if when.tzinfo else when
            self._day[user_id, utc.date().isoformat()] += n
            self._section[user_id, exam, section] += n

    def on_day(self, user_id: str, date_key: str) -> int:
        return self._day[user_id, date_key]

    def in_section(self, user_id: str, exam_code: str, section: str) -> int:
        return self._section[user_id, exam_code, section]


def really_answered(booked: int, correct: int, blank: int) -> int:
    """Never fewer than the right answers, whatever old rows say."""
    return max(booked - blank, correct)
