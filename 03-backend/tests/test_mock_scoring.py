"""Scoring of full mocks, driven through the exam engine."""
from __future__ import annotations

import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import DEFAULT_USER_ID
from app.database import Base
from app.models import Question
from app.services.exam_engine import (
    abandon_attempt,
    grade_overdue_attempts,
    pause_attempt,
    save_student_answer,
    serialize_attempt_state,
    start_attempt,
    submit_attempt,
)
from app.services.seeder import bootstrap_database


@pytest.fixture()
def db():
    engine = create_engine("sqlite://", future=True)
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)()
    bootstrap_database(session)
    yield session
    session.close()


def _start(db, exam: str, **kwargs):
    kwargs.setdefault("mode", "full")
    return start_attempt(
        db, user_id=DEFAULT_USER_ID, exam_code=exam, rng=random.Random(4), **kwargs
    )


def _answer(db, attempt, right: dict[str, int]):
    """Answer the first ``right[section]`` questions of each section correctly."""
    left = dict(right)
    for item in attempt.question_snapshot_json:
        q = db.get(Question, item["question_id"])
        if left.get(q.section, 0) <= 0:
            continue
        left[q.section] -= 1
        save_student_answer(
            db,
            attempt=attempt,
            question_id=q.id,
            selected_option_id=next(o.id for o in q.options if o.is_correct),
            marked_for_review=False,
            time_spent_sec=5,
        )


def test_n2_total_is_the_sum_of_three_parts(db):
    attempt = _start(db, "N2")
    assert attempt.duration_sec == 155 * 60
    _answer(db, attempt, {"vocabulary": 32, "grammar": 22, "reading": 21, "listening": 16})
    res = submit_attempt(db, attempt=attempt)

    assert res.raw_total == 107
    assert [(g.key, g.scaled_score, g.max_scaled_score) for g in res.score_groups] == [
        ("language", 60, 60), ("reading", 60, 60), ("listening", 30, 60),
    ]
    assert (res.scaled_score, res.max_score, res.pass_total) == (150, 180, 90)
    assert res.passed is True
    assert res.untested_sections == []


def test_n2_fails_when_one_part_is_under_its_minimum(db):
    attempt = _start(db, "N2")
    _answer(db, attempt, {"vocabulary": 32, "grammar": 22, "reading": 21, "listening": 5})
    res = submit_attempt(db, attempt=attempt)
    assert res.scaled_score >= res.pass_total
    assert res.passed is False


def test_weak_grammar_alone_does_not_fail_language_knowledge(db):
    # The real exam has one minimum for vocabulary and grammar together.
    attempt = _start(db, "N2")
    _answer(db, attempt, {"vocabulary": 32, "grammar": 3, "reading": 21, "listening": 32})
    assert submit_attempt(db, attempt=attempt).passed is True


def test_n4_scores_language_and_reading_together(db):
    attempt = _start(db, "N4")
    _answer(db, attempt, {"vocabulary": 28, "grammar": 21, "reading": 0, "listening": 28})
    res = submit_attempt(db, attempt=attempt)
    assert [g.max_scaled_score for g in res.score_groups] == [120, 60]
    assert res.passed is True


def test_untested_listening_is_left_out_of_the_score(db):
    attempt = _start(db, "N1")
    assert attempt.duration_sec == 110 * 60
    _answer(db, attempt, {"vocabulary": 25, "grammar": 20, "reading": 15})
    res = submit_attempt(db, attempt=attempt)
    assert (res.scaled_score, res.max_score, res.pass_total) == (120, 120, 67)
    assert res.untested_sections == ["Listening"]


def test_deleted_question_does_not_break_a_running_mock(db):
    attempt = _start(db, "JFT", mode="section", section="grammar", question_limit=4)
    db.delete(db.get(Question, attempt.question_snapshot_json[1]["question_id"]))
    db.commit()
    assert len(serialize_attempt_state(db, attempt).questions) == 3
    assert submit_attempt(db, attempt=attempt).raw_total == 3


def test_discarded_mock_cannot_be_graded(db):
    attempt = _start(db, "JFT", question_limit=4)
    abandon_attempt(db, attempt)
    with pytest.raises(ValueError):
        submit_attempt(db, attempt=attempt)


def test_section_mock_time_follows_its_length(db):
    assert _start(db, "N2", mode="section", section="listening").duration_sec == 50 * 60
    sprint = _start(db, "JFT", mode="section", section="grammar", question_limit=20)
    assert sprint.duration_sec == 20 * 60


def test_mock_left_open_past_its_time_is_graded_with_its_saved_answers(db):
    attempt = _start(db, "JFT", question_limit=4)
    _answer(db, attempt, {"vocabulary": 1})
    untouched = _start(db, "JFT", question_limit=4)
    paused = pause_attempt(db, _start(db, "JFT", question_limit=4))

    assert grade_overdue_attempts(db, DEFAULT_USER_ID) == 0
    weeks_later = datetime.now(timezone.utc) + timedelta(days=20)
    assert grade_overdue_attempts(db, DEFAULT_USER_ID, now=weeks_later) == 0
    later = datetime.now(timezone.utc) + timedelta(hours=2)
    assert grade_overdue_attempts(db, DEFAULT_USER_ID, now=later) == 1

    assert attempt.status == "submitted"
    assert attempt.result.raw_correct == 1
    assert untouched.status == "abandoned"
    assert paused.status == "in_progress"
