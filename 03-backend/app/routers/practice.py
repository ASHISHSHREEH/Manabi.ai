from __future__ import annotations

import random

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from sqlalchemy import Row, select
from sqlalchemy.orm import Session, joinedload

from app.database import get_db, read_only
from app.models import Question, StudentQuestionProgress, User
from app.schemas import (
    PracticeGradedOption,
    PracticeGradeRequest,
    PracticeGradeResponse,
    PracticePublicQuestion,
    PracticeSessionRequest,
    PracticeSessionResponse,
    QuestionMetaItem,
)
from app.services.audio import resolve_audio_url
from app.services.auth import get_optional_user
from app.services.blueprints import get_blueprint
from app.services.furigana import furigana_for
from app.services.gating import platform_gate
from app.services.mock_paper import distribute_limit
from app.services.practice_tokens import issue_grade_token, verify_grade_token
from app.services.rate_limit import SlidingWindowRateLimiter, _ALL_LIMITERS, client_key, rate_limit_per_student

router = APIRouter(prefix="/api/v1/practice", tags=["practice"])

# Content protection: sessions hand out small, rate-limited batches — never the whole
# bank — so scraping the full question set is impractical. Grading is generous because
# a normal practice run fires one grade call per answered question.
# A whole class can share one address, so signed-in students are counted one by one and the
# guest budgets leave room for 40 people on the same Wi-Fi.
_session_rl = rate_limit_per_student(40, 240, window_seconds=60.0, scope="practice_session")
_grade_rl = rate_limit_per_student(120, 600, window_seconds=60.0, scope="practice_grade")
_index_rl = rate_limit_per_student(30, 200, window_seconds=60.0, scope="practice_index")
# Guests (no account) share a daily grading budget per address: about 125 answers each for a
# room of 40. Signed-in students are not capped
# here (their per-minute limit above still applies).
_guest_daily_grades = SlidingWindowRateLimiter(max_requests=5000, window_seconds=24 * 60 * 60.0)
_ALL_LIMITERS.append(_guest_daily_grades)


@router.get(
    "/index",
    response_model=list[QuestionMetaItem],
    dependencies=[Depends(read_only), Depends(_index_rl), Depends(platform_gate)],
)
def question_index(db: Session = Depends(get_db)) -> list[QuestionMetaItem]:
    """Content-free index (id/exam/section) of active questions. Drives the client's
    own coverage/progress analytics without shipping any prompt or answer text."""
    rows = db.execute(
        select(Question.id, Question.exam_code, Question.section)
        .where(Question.is_active.is_(True))
        .order_by(Question.id)
    ).all()
    return [QuestionMetaItem(id=r.id, exam=r.exam_code, section=r.section) for r in rows]


def _public_question(q: Question) -> PracticePublicQuestion:
    # Choices are option texts in display order; no correctness/explanation is included.
    # The client shuffles for display and grades each choice by its backend option id.
    return PracticePublicQuestion(
        id=q.id,
        exam=q.exam_code,
        section=q.section,
        question=q.prompt,
        choices=[o.text for o in q.options],
        question_furigana=furigana_for(q.id, q.prompt),
        choices_furigana=[furigana_for(q.id, o.text) for o in q.options],
        audio_url=resolve_audio_url(q.audio_url),
        grade_token=issue_grade_token(q.id),
    )


@router.post(
    "/session",
    response_model=PracticeSessionResponse,
    dependencies=[Depends(read_only), Depends(_session_rl), Depends(platform_gate)],
)
def create_practice_session(
    payload: PracticeSessionRequest,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> PracticeSessionResponse:
    exam_code = payload.exam_code.strip().upper()
    section = payload.section.strip().lower()
    rng = random.Random()

    # Only ids and sections here: a level has hundreds of questions, a session needs a few.
    stmt = select(Question.id, Question.section).where(
        Question.exam_code == exam_code, Question.is_active.is_(True)
    )
    if section != "all":
        stmt = stmt.where(Question.section == section)
    pool = list(db.execute(stmt).all())

    # Registered students can target their own missed questions; guests cannot
    # (there is no per-guest history to filter on).
    if payload.missed_only and user is not None:
        missed_ids = set(
            db.scalars(
                select(StudentQuestionProgress.question_id).where(
                    StudentQuestionProgress.user_id == user.id,
                    StudentQuestionProgress.last_correct.is_(False),
                )
            ).all()
        )
        filtered = [q for q in pool if q.id in missed_ids]
        if filtered:
            pool = filtered

    if not pool:
        raise HTTPException(
            status_code=404,
            detail=f"No questions available for {exam_code}"
            + (f" ({section})" if section != "all" else ""),
        )

    limit = min(payload.limit, len(pool))

    if section == "all":
        # Spread across sections proportionally so an ALL session stays representative.
        by_section: dict[str, list[Row]] = {}
        for q in pool:
            by_section.setdefault(q.section, []).append(q)
        for sec_pool in by_section.values():
            rng.shuffle(sec_pool)
        try:
            bp = get_blueprint(exam_code)
            targets = [(s.section, s.target_count) for s in bp.sections]
        except KeyError:
            targets = [(sec, len(p)) for sec, p in by_section.items()]
        quotas = distribute_limit(
            limit, targets, {sec: len(p) for sec, p in by_section.items()}
        )
        selected: list[Row] = []
        for sec, _ in targets:
            selected.extend(by_section.get(sec, [])[: quotas.get(sec, 0)])
        # Top up if blueprint quotas under-fill (e.g. sections not in blueprint).
        if len(selected) < limit:
            chosen = {q.id for q in selected}
            leftovers = [q for q in pool if q.id not in chosen]
            rng.shuffle(leftovers)
            selected.extend(leftovers[: limit - len(selected)])
        rng.shuffle(selected)
    else:
        rng.shuffle(pool)
        selected = pool[:limit]

    selected_ids = [q.id for q in selected]
    questions = {
        q.id: q
        for q in db.scalars(
            select(Question)
            .options(joinedload(Question.options))
            .where(Question.id.in_(selected_ids))
        ).unique()
    }

    return PracticeSessionResponse(
        exam_code=exam_code,
        section=section,
        questions=[_public_question(questions[qid]) for qid in selected_ids if qid in questions],
    )


@router.post(
    "/grade",
    response_model=PracticeGradeResponse,
    dependencies=[Depends(read_only), Depends(_grade_rl), Depends(platform_gate)],
)
def grade_practice_answer(
    payload: PracticeGradeRequest,
    request: Request,
    x_practice_token: str | None = Header(default=None, max_length=128),
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> PracticeGradeResponse:
    """Authoritative per-question grading. Returns the answer key for a SINGLE question
    only after the caller commits an answer (or reveals), so no bulk answer data is ever
    exposed. Stateless: persistence of student progress stays in /progress/answer.

    Requires the X-Practice-Token issued with the question by /practice/session, so only
    questions the caller was actually served can be graded."""
    if not verify_grade_token(payload.question_id, x_practice_token):
        raise HTTPException(
            status_code=403,
            detail="This practice question has expired. Start a new practice session.",
        )
    if user is None:
        _guest_daily_grades.check(f"practice_grade_guest_day:{client_key(request)}")
    question = (
        db.scalars(
            select(Question)
            .options(joinedload(Question.options))
            .where(Question.id == payload.question_id, Question.is_active.is_(True))
        )
        .unique()
        .one_or_none()
    )
    if question is None:
        raise HTTPException(status_code=404, detail="Question not found")

    options = list(question.options)
    correct = next((o for o in options if o.is_correct), None)
    if correct is None:
        raise HTTPException(status_code=500, detail="Question has no correct answer configured")

    selected_id = payload.selected_option_id
    if selected_id is not None and selected_id not in {o.id for o in options}:
        raise HTTPException(status_code=400, detail="Selected option does not belong to this question")

    is_correct = selected_id is not None and selected_id == correct.id
    return PracticeGradeResponse(
        question_id=question.id,
        is_correct=is_correct,
        correct_option_id=correct.id,
        explanation=question.explanation or "",
        options=[
            PracticeGradedOption(
                id=o.id, text=o.text, is_correct=o.is_correct, explanation=o.explanation
            )
            for o in options
        ],
    )
