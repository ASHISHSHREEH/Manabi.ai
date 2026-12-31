from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.database import get_db
from app.models import User
from app.schemas import TutorExplainRequest, TutorExplainResponse
from app.services import gemini, tutor
from app.services.auth import get_current_user
from app.services.gating import platform_gate
from app.services.rate_limit import rate_limit_per_student

router = APIRouter(prefix="/api/v1/tutor", tags=["tutor"])

_explain_rl = rate_limit_per_student(15, 30, window_seconds=60.0, scope="tutor_explain")


@router.post(
    "/explain",
    response_model=TutorExplainResponse,
    dependencies=[Depends(_explain_rl), Depends(platform_gate)],
)
async def explain_question(
    payload: TutorExplainRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TutorExplainResponse:
    """Explain one question of the student's own finished mock exam."""
    prepared = await run_in_threadpool(
        tutor.prepare,
        db,
        user_id=current_user.id,
        attempt_id=payload.attempt_id,
        question_id=payload.question_id,
        language=payload.language,
    )
    if prepared.saved is not None:
        return prepared.saved

    # The AI takes seconds. Hold no database connection and no place in the load gate
    # meanwhile, or a few students asking at once would block everyone else.
    await run_in_threadpool(db.close)
    slot = request.scope["load_gate_slot"]
    slot.give_back()
    try:
        reply = await gemini.explain(prepared.instructions, prepared.question)
    finally:
        await slot.take()
    return await run_in_threadpool(tutor.finish, db, prepared, reply)
