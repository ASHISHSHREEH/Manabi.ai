from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.database import get_db, read_only
from app.models import ExamAttempt, User
from app.schemas import (
    AttemptHistoryItem,
    AttemptResultResponse,
    AttemptStateResponse,
    SaveAnswerRequest,
    SaveAnswerResponse,
    StartAttemptRequest,
    SubmitAttemptRequest,
)
from app.services.auth import get_current_user
from app.services.gating import platform_gate
from app.services.blueprints import get_blueprint
from app.services.exam_engine import (
    abandon_attempt,
    build_result_response,
    grade_overdue_attempts,
    is_resumable,
    pause_attempt,
    remaining_seconds,
    resume_attempt,
    save_student_answer,
    serialize_attempt_state,
    start_attempt,
    submit_attempt,
)

router = APIRouter(prefix="/api/v1/attempts", tags=["attempts"])


def _get_owned_attempt_or_error(
    db: Session, attempt_id: str, user_id: str
) -> ExamAttempt:
    attempt = db.scalar(
        select(ExamAttempt)
        .options(joinedload(ExamAttempt.result))
        .where(ExamAttempt.id == attempt_id)
    )
    if attempt is None:
        raise HTTPException(status_code=404, detail="Attempt not found")
    if attempt.user_id != user_id:
        raise HTTPException(status_code=403, detail="Not authorized to access this exam attempt")
    return attempt


@router.get("", response_model=list[AttemptHistoryItem])
def list_attempts(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[AttemptHistoryItem]:
    grade_overdue_attempts(db, current_user.id)
    attempts = db.scalars(
        select(ExamAttempt)
        .options(selectinload(ExamAttempt.result))
        .where(ExamAttempt.user_id == current_user.id)
        .order_by(desc(ExamAttempt.started_at))
        .limit(30)
    ).all()

    history: list[AttemptHistoryItem] = []
    for a in attempts:
        bp = get_blueprint(a.exam_code)
        res = a.result
        history.append(
            AttemptHistoryItem(
                attempt_id=a.id,
                exam_code=a.exam_code,
                exam_name=bp.name,
                mode=a.mode,
                section_filter=a.section_filter,
                status=a.status,
                raw_correct=res.raw_correct if res else None,
                raw_total=res.raw_total if res else len(a.question_snapshot_json),
                scaled_score=res.scaled_score if res else None,
                max_score=res.max_score if res else None,
                passed=res.passed if res else None,
                remaining_sec=remaining_seconds(a) if a.status == "in_progress" else None,
                resumable=is_resumable(a),
                started_at=a.started_at,
                submitted_at=a.submitted_at,
            )
        )
    return history


# Only starting is closed during maintenance: a mock already running can be finished.
@router.post(
    "",
    response_model=AttemptStateResponse,
    status_code=201,
    dependencies=[Depends(platform_gate)],
)
def create_attempt(
    payload: StartAttemptRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AttemptStateResponse:
    # Honour the admin "mock examinations" feature switch server-side — hiding the button in
    # the UI is not enough; a disabled feature must actually refuse to start an attempt.
    from app.services.platform_flags import get_flag_map

    if not get_flag_map(db).get("feature.mock_exams", True):
        raise HTTPException(
            status_code=403, detail="Mock examinations are currently disabled."
        )
    try:
        attempt = start_attempt(
            db,
            user_id=current_user.id,
            exam_code=payload.exam_code,
            mode=payload.mode,
            section=payload.section,
            question_limit=payload.question_limit,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return serialize_attempt_state(db, attempt)


@router.get("/{attempt_id}", response_model=AttemptStateResponse)
def get_attempt(
    attempt_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AttemptStateResponse:
    attempt = _get_owned_attempt_or_error(db, attempt_id, current_user.id)
    return serialize_attempt_state(db, attempt)


@router.post("/{attempt_id}/pause", response_model=AttemptStateResponse)
def pause_mock_attempt(
    attempt_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AttemptStateResponse:
    """Freeze the countdown when the student steps away (tab hidden, Exit, navigate
    away). Idempotent and safe to fire from unload handlers."""
    attempt = _get_owned_attempt_or_error(db, attempt_id, current_user.id)
    pause_attempt(db, attempt)
    return serialize_attempt_state(db, attempt)


@router.post("/{attempt_id}/resume", response_model=AttemptStateResponse)
def resume_mock_attempt(
    attempt_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AttemptStateResponse:
    """Pick a paused mock back up. Re-arms the wall-clock from the frozen remaining
    time. Refuses attempts that are already submitted or past the 24h resume window."""
    attempt = _get_owned_attempt_or_error(db, attempt_id, current_user.id)
    if attempt.status != "in_progress":
        raise HTTPException(status_code=409, detail="This mock has already been submitted.")
    if not is_resumable(attempt):
        raise HTTPException(
            status_code=410,
            detail="This mock can no longer be resumed — its time ran out or the 24h window closed.",
        )
    resume_attempt(db, attempt)
    return serialize_attempt_state(db, attempt)


@router.post("/{attempt_id}/abandon", status_code=204)
def abandon_mock_attempt(
    attempt_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    """Discard an in-progress mock (student chose a fresh start). The row is kept for
    history but removed from the resume flow."""
    attempt = _get_owned_attempt_or_error(db, attempt_id, current_user.id)
    abandon_attempt(db, attempt)


@router.put("/{attempt_id}/answers/{question_id}", response_model=SaveAnswerResponse)
def upsert_answer(
    attempt_id: str,
    question_id: str,
    payload: SaveAnswerRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SaveAnswerResponse:
    attempt = _get_owned_attempt_or_error(db, attempt_id, current_user.id)
    try:
        saved = save_student_answer(
            db,
            attempt=attempt,
            question_id=question_id,
            selected_option_id=payload.selected_option_id,
            marked_for_review=payload.marked_for_review,
            time_spent_sec=payload.time_spent_sec,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return SaveAnswerResponse(
        attempt_id=attempt.id,
        question_id=saved.question_id,
        selected_option_id=saved.selected_option_id,
        marked_for_review=saved.marked_for_review,
        time_spent_sec=saved.time_spent_sec,
        saved_at=saved.answered_at,
    )


@router.post("/{attempt_id}/submit", response_model=AttemptResultResponse)
def submit_mock_attempt(
    attempt_id: str,
    payload: SubmitAttemptRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AttemptResultResponse:
    attempt = _get_owned_attempt_or_error(db, attempt_id, current_user.id)
    try:
        return submit_attempt(
            db,
            attempt=attempt,
            total_time_sec=payload.total_time_sec if payload else None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.get(
    "/{attempt_id}/results",
    response_model=AttemptResultResponse,
    dependencies=[Depends(read_only)],
)
def get_attempt_results(
    attempt_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AttemptResultResponse:
    attempt = _get_owned_attempt_or_error(db, attempt_id, current_user.id)
    if attempt.result is None:
        raise HTTPException(status_code=400, detail="Attempt has not been submitted yet")
    return build_result_response(db, attempt)
