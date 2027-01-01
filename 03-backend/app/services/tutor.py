"""Ask Manabi AI: explains one question of a finished mock exam.

The AI never decides what is correct. It gets the question, the stored answer key and the
stored explanation, and only puts them into words for the choice this student made. It is
told nothing about the student.
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app import config
from app.models import (
    ExamAttempt,
    PlatformFlag,
    Question,
    StudentAnswer,
    TutorExplanation,
    TutorRequest,
    User,
)
from app.schemas import TutorExplainResponse
from app.services import gemini
from app.services.app_logs import record_app_log
from app.services.settings import get_or_create_settings, tutor_limits

_PATH = "/api/v1/tutor/explain"
_LANGUAGES = {"en": "English", "ja": "Japanese", "ne": "Nepali"}
# Longer than any question in the bank with the instructions, to reserve enough money.
_MAX_INPUT_TOKENS = 4000

INSTRUCTIONS = """\
You help students who are preparing for the JLPT and JFT-Basic Japanese exams. A student has \
finished a mock exam and asks about one question. You get the question, its choices, the \
answer key, the teacher's notes and what the student chose.

Write in {language}. Use short sentences and simple words: many readers use {language} as a \
second language. Keep Japanese words and sentences from the question in Japanese, and when \
you first quote a word with kanji, put its reading in hiragana after it in brackets. Write \
plain text without Markdown, headings or lists.

Fill in these fields:
- your_choice: why the student's choice does not fit here, and when it would be used, in 1 to \
3 sentences. If the student did not answer, name the wrong choice that is easiest to pick by \
mistake and say why it is wrong. If the student chose correctly, leave this empty.
- correct_choice: why the correct choice fits, in 2 to 4 sentences. Point to the exact words \
in the question, passage or conversation that show it.
- remember: one short rule or tip that helps with the next question of this kind.
- doubt: normally empty. If you are confident that the answer key is wrong, or that another \
choice is just as correct, explain why in 1 or 2 English sentences for the teacher. In the \
other fields still explain the answer key, but do not invent a reason you do not believe.

Use only the material given and facts about Japanese you are sure of. Do not greet the student \
or praise them. Refer to choices by their text, never by a number or letter, because every \
student sees them in a different order."""


@dataclass
class Prepared:
    """Either a ``saved`` explanation, or everything needed to ask the AI for a new one."""
    saved: TutorExplainResponse | None = None
    key: str = ""
    question_id: str = ""
    instructions: str = ""
    question: str = ""
    request_id: str = ""


def _response(row: TutorExplanation) -> TutorExplainResponse:
    return TutorExplainResponse(
        your_choice=row.your_choice,
        correct_choice=row.correct_choice,
        remember=row.remember,
        needs_check=bool(row.doubt),
    )


def _describe(q: Question, chosen_id: str | None) -> str:
    chosen = next((o for o in q.options if o.id == chosen_id), None)
    return json.dumps(
        {
            "exam": q.exam_code,
            "section": q.section,
            "question": q.prompt,
            "choices": [
                {"text": o.text, "correct": o.is_correct, "teacher_note": o.explanation or ""}
                for o in q.options
            ],
            "teacher_explanation": q.explanation or "",
            "student_chose": chosen.text if chosen else None,
            "student_was_correct": bool(chosen and chosen.is_correct),
        },
        ensure_ascii=False,
        indent=1,
    )


def counted_today(db: Session, user_id: str) -> list[TutorRequest]:
    """The requests of the last 24 hours that count towards this student's daily limit."""
    return list(
        db.scalars(
            select(TutorRequest).where(
                TutorRequest.user_id == user_id,
                TutorRequest.status.not_in(("failed", "forgiven")),
                TutorRequest.created_at > datetime.now(timezone.utc) - timedelta(days=1),
            )
        ).all()
    )


def month_start() -> datetime:
    return datetime.now(timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def spent_this_month(db: Session) -> float:
    return float(
        db.scalar(
            select(func.coalesce(func.sum(TutorRequest.cost_usd), 0.0)).where(
                TutorRequest.created_at >= month_start()
            )
        )
    )


def _check_limits(db: Session, user_id: str, reserve: float) -> None:
    daily, budget = tutor_limits(get_or_create_settings(db))
    if daily == 0:
        raise HTTPException(
            status_code=503,
            detail="New AI explanations are switched off right now. The explanation under the "
            "question is still there.",
        )
    if len(counted_today(db, user_id)) >= daily:
        raise HTTPException(
            status_code=429,
            detail=f"You have used your {daily} new AI explanations "
            "for today. Please come back tomorrow.",
        )
    if spent_this_month(db) + reserve > budget:
        raise HTTPException(
            status_code=503,
            detail="Manabi AI has reached its limit for this month. The explanation under the "
            "question is still there.",
        )


def prepare(
    db: Session,
    *,
    user_id: str,
    attempt_id: str,
    question_id: str,
    language: str,
) -> Prepared:
    flag = db.get(PlatformFlag, "feature.ai_tutor")
    if not config.GEMINI_API_KEY or (flag is not None and not flag.enabled):
        raise HTTPException(status_code=503, detail="Manabi AI is not available right now.")

    attempt = db.scalar(
        select(ExamAttempt)
        .options(joinedload(ExamAttempt.result))
        .where(ExamAttempt.id == attempt_id, ExamAttempt.user_id == user_id)
    )
    if attempt is None:
        raise HTTPException(status_code=404, detail="Attempt not found")
    # Before the exam is graded this would give away the answer key.
    if attempt.result is None:
        raise HTTPException(status_code=409, detail="Finish the mock exam first.")
    if question_id not in {item["question_id"] for item in attempt.question_snapshot_json}:
        raise HTTPException(status_code=404, detail="This question was not in your exam.")
    question = (
        db.scalars(
            select(Question).options(joinedload(Question.options)).where(Question.id == question_id)
        )
        .unique()
        .one_or_none()
    )
    if question is None:
        raise HTTPException(status_code=404, detail="Question not found")
    chosen_id = db.scalar(
        select(StudentAnswer.selected_option_id).where(
            StudentAnswer.attempt_id == attempt_id, StudentAnswer.question_id == question_id
        )
    )

    instructions = INSTRUCTIONS.format(language=_LANGUAGES[language])
    described = _describe(question, chosen_id)
    # The preferred model is part of the key, so moving to a better one rewrites everything.
    model = config.TUTOR_MODELS[0] if config.TUTOR_MODELS else ""
    key = hashlib.sha256("\n".join([model, instructions, described]).encode()).hexdigest()
    saved = db.get(TutorExplanation, key)
    if saved is not None:
        return Prepared(saved=_response(saved))

    # One at a time per student (Postgres; SQLite ignores it), so quick taps can't pass the limit.
    db.execute(select(User.id).where(User.id == user_id).with_for_update())
    reserve = gemini.cost_usd(model, _MAX_INPUT_TOKENS, gemini.MAX_OUTPUT_TOKENS)
    _check_limits(db, user_id, reserve)
    request = TutorRequest(user_id=user_id, question_id=question_id, cost_usd=reserve)
    db.add(request)
    db.commit()
    return Prepared(
        key=key,
        question_id=question_id,
        instructions=instructions,
        question=described,
        request_id=request.id,
    )


def finish(db: Session, prepared: Prepared, reply: gemini.AiReply) -> TutorExplainResponse:
    """Record what the request really cost, then save and return the explanation."""
    request = db.get(TutorRequest, prepared.request_id)
    if request is not None:
        # An admin may have forgiven it while the AI was still writing.
        if request.status == "pending":
            request.status = "done" if reply.text else "failed"
        request.model = reply.model
        request.input_tokens = reply.input_tokens
        request.output_tokens = reply.output_tokens
        request.cost_usd = reply.cost_usd
        db.commit()

    text = reply.text
    if text is None:
        problem = reply.problem
        if reply.no_credit:
            problem = (
                "Google's prepaid credit for the Gemini key is empty. Buy credits, or turn "
                "billing off for the key's project to use the free tier: "
                f"https://aistudio.google.com/billing ({problem})"
            )
        record_app_log(
            db, level="error", method="POST", path=_PATH, status=503,
            message=f"Ask Manabi AI: {problem}",
        )
        if reply.no_credit:
            detail = (
                "Manabi AI is paused because of a problem on our side. You have not reached a "
                "limit, and trying again now will not help. The explanation under the question "
                "is still there."
            )
        elif reply.minute_limit:
            detail = "Many students are asking Manabi AI right now. Please try again in a minute."
        elif reply.day_limit:
            detail = (
                "Manabi AI has used all its answers for today. The explanation under the "
                "question is still there."
            )
        elif reply.google_busy:
            detail = (
                "Google's AI is overloaded right now. You have not reached a limit, and this "
                "did not use up one of your explanations. Please try again in a few minutes."
            )
        else:
            detail = "Manabi AI could not answer this time. Please try again."
        raise HTTPException(status_code=503, detail=detail)

    if reply.trouble:
        record_app_log(
            db, level="info", method="POST", path=_PATH, status=200,
            message=f"Ask Manabi AI: answered by {reply.model}. {'; '.join(reply.trouble)}",
        )

    row = TutorExplanation(
        key=prepared.key, question_id=prepared.question_id, model=reply.model, **text.model_dump()
    )
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        # Another student asked the same thing at the same moment, or the question is gone.
        db.rollback()
        row = db.get(TutorExplanation, prepared.key) or row
        return _response(row)
    if text.doubt:
        record_app_log(
            db, level="warning", method="POST", path=_PATH, status=None,
            message=f"Ask Manabi AI doubts question {prepared.question_id}: {text.doubt}",
        )
    return _response(row)
