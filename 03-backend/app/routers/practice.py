from __future__ import annotations

import random

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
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
from app.services.exam_engine import _distribute_limit
from app.services.gating import platform_gate
from app.services.rate_limit import rate_limit

router = APIRouter(prefix="/api/v1/practice", tags=["practice"])

# Content protection: sessions hand out small, rate-limited batches — never the whole
# bank — so scraping the full question set is impractical. Grading is generous because
# a normal practice run fires one grade call per answered question.
_session_rl = rate_limit(max_requests=40, window_seconds=60.0, scope="practice_session")
_grade_rl = rate_limit(max_requests=300, window_seconds=60.0, scope="practice_grade")
_index_rl = rate_limit(max_requests=30, window_seconds=60.0, scope="practice_index")


@router.get(
    "/index",
    response_model=list[QuestionMetaItem],
    dependencies=[Depends(_index_rl), Depends(platform_gate)],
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
        audio_url=resolve_audio_url(q.audio_url),
    )


@router.post(
    "/session",
    response_model=PracticeSessionResponse,
    dependencies=[Depends(_session_rl), Depends(platform_gate)],
)
def create_practice_session(
    payload: PracticeSessionRequest,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> PracticeSessionResponse:
    exam_code = payload.exam_code.strip().upper()
    section = payload.section.strip().lower()
    rng = random.Random()

    stmt = (
        select(Question)
        .options(selectinload(Question.options))
        .where(Question.exam_code == exam_code, Question.is_active.is_(True))
    )
    if section != "all":
        stmt = stmt.where(Question.section == section)
    pool = list(db.scalars(stmt).all())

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
        by_section: dict[str, list[Question]] = {}
        for q in pool:
            by_section.setdefault(q.section, []).append(q)
        for sec_pool in by_section.values():
            rng.shuffle(sec_pool)
        try:
            bp = get_blueprint(exam_code)
            targets = [(s.section, s.target_count) for s in bp.sections]
        except KeyError:
            targets = [(sec, len(p)) for sec, p in by_section.items()]
        quotas = _distribute_limit(
            limit, targets, {sec: len(p) for sec, p in by_section.items()}
        )
        selected: list[Question] = []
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

    return PracticeSessionResponse(
        exam_code=exam_code,
        section=section,
        questions=[_public_question(q) for q in selected],
    )


@router.post(
    "/grade",
    response_model=PracticeGradeResponse,
    dependencies=[Depends(_grade_rl), Depends(platform_gate)],
)
def grade_practice_answer(
    payload: PracticeGradeRequest,
    _user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> PracticeGradeResponse:
    """Authoritative per-question grading. Returns the answer key for a SINGLE question
    only after the caller commits an answer (or reveals), so no bulk answer data is ever
    exposed. Stateless: persistence of student progress stays in /progress/answer."""
    question = db.scalar(
        select(Question)
        .options(selectinload(Question.options))
        .where(Question.id == payload.question_id, Question.is_active.is_(True))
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
