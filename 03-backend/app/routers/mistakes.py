from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import LearningProgress, MistakeBank, Question, User
from app.schemas import MistakeItemResponse
from app.services.auth import get_current_user

router = APIRouter(prefix="/api/v1/mistakes", tags=["mistakes"])


@router.get("", response_model=list[MistakeItemResponse])
def list_mistakes(
    status: str | None = "active",
    exam_code: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[MistakeItemResponse]:
    stmt = (
        select(MistakeBank, Question)
        .join(Question, MistakeBank.question_id == Question.id)
        .where(MistakeBank.user_id == current_user.id)
        .order_by(desc(MistakeBank.wrong_count), desc(MistakeBank.updated_at))
    )
    if status and status != "all":
        stmt = stmt.where(MistakeBank.status == status)
    if exam_code and exam_code.upper() != "ALL":
        stmt = stmt.where(Question.exam_code == exam_code.upper())

    rows = db.execute(stmt).all()
    return [
        MistakeItemResponse(
            question_id=q.id,
            exam_code=q.exam_code,
            section=q.section,
            topic_tag=q.topic_tag,
            prompt=q.prompt,
            wrong_count=mb.wrong_count,
            consecutive_correct=mb.consecutive_correct,
            status=mb.status,
            explanation=q.explanation,
            updated_at=mb.updated_at,
        )
        for mb, q in rows
    ]


@router.get("/progress")
def list_learning_progress(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    rows = db.scalars(
        select(LearningProgress).where(LearningProgress.user_id == current_user.id)
    ).all()
    return [
        {
            "exam_code": r.exam_code,
            "section": r.section,
            "attempts_count": r.attempts_count,
            "correct_count": r.correct_count,
            "accuracy_pct": r.accuracy_pct,
            "updated_at": r.updated_at.isoformat(),
        }
        for r in rows
    ]
