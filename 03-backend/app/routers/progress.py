from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import and_, delete, select
from sqlalchemy.orm import Session, joinedload

from app.database import get_db, read_only
from app.models import (
    ExamAttempt,
    LearningProgress,
    MistakeBank,
    Question,
    StudentDailyActivity,
    StudentQuestionProgress,
    User,
)
from app.schemas import (
    RecordAnswerRequest,
    StudentProgressSnapshotResponse,
    UpdateSettingsRequest,
)
from app.services.auth import get_current_user

router = APIRouter(prefix="/api/v1/progress", tags=["progress"])


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _build_snapshot(db: Session, user: User) -> StudentProgressSnapshotResponse:
    q_rows = db.scalars(
        select(StudentQuestionProgress).where(StudentQuestionProgress.user_id == user.id)
    ).all()
    d_rows = db.scalars(
        select(StudentDailyActivity).where(StudentDailyActivity.user_id == user.id)
    ).all()

    progress_map = {
        r.question_id: {
            "times_seen": r.times_seen,
            "times_correct": r.times_correct,
            "last_seen": r.last_seen,
            "last_correct": r.last_correct,
        }
        for r in q_rows
    }
    daily_map = {
        r.date_key: {
            "answered": r.answered,
            "correct": r.correct,
        }
        for r in d_rows
    }

    return StudentProgressSnapshotResponse(
        progress=progress_map,
        daily_activity=daily_map,
        daily_target=user.daily_target,
        profile_name=user.display_name,
        exam_dates=dict(user.exam_dates_json or {}),
        target_exam=user.target_exam,
        preferences=dict(user.preferences_json or {}),
        last_session=user.last_session_json,
        last_backup_at=user.last_backup_at,
    )


@router.get(
    "/me",
    response_model=StudentProgressSnapshotResponse,
    dependencies=[Depends(read_only)],
)
def get_my_progress(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StudentProgressSnapshotResponse:
    return _build_snapshot(db, current_user)


@router.post("/answer", response_model=StudentProgressSnapshotResponse)
def record_student_answer(
    payload: RecordAnswerRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StudentProgressSnapshotResponse:
    question = (
        db.scalars(
            select(Question)
            .options(joinedload(Question.options))
            .where(Question.id == payload.question_id)
        )
        .unique()
        .one_or_none()
    )
    if question is None:
        raise HTTPException(status_code=404, detail="Question not found")

    # One answer at a time per student (Postgres; SQLite ignores it). Two answers arriving
    # together would otherwise both insert the same day/section row, and one would be lost.
    db.execute(select(User.id).where(User.id == current_user.id).with_for_update())

    now = utcnow()
    # date_key is the student's local calendar day. Allow the timezone spread (+/- 1 day
    # around server UTC, plus a day of slack) but refuse dates that would fake streaks.
    try:
        answered_on = date.fromisoformat(payload.date_key)
    except ValueError:
        raise HTTPException(status_code=422, detail="date_key is not a real date")
    if abs((answered_on - now.date()).days) > 2:
        raise HTTPException(status_code=422, detail="date_key must be today's date")

    # The server, not the browser, decides correctness whenever a choice was made.
    if payload.selected_option_id is not None:
        picked = next((o for o in question.options if o.id == payload.selected_option_id), None)
        if picked is None:
            raise HTTPException(status_code=400, detail="Selected option does not belong to this question")
        is_correct = bool(picked.is_correct)
    else:
        # Self-rated review (flashcards): the student's own rating, same power the UI gives.
        is_correct = payload.is_correct
    # One query for all four rows. It must stay separate from the lock above: a query that
    # waits for the lock would still see these rows as they were before the wait.
    qp, da, mistake, lp = db.execute(
        select(StudentQuestionProgress, StudentDailyActivity, MistakeBank, LearningProgress)
        .select_from(User)
        .outerjoin(
            StudentQuestionProgress,
            and_(
                StudentQuestionProgress.user_id == User.id,
                StudentQuestionProgress.question_id == question.id,
            ),
        )
        .outerjoin(
            StudentDailyActivity,
            and_(
                StudentDailyActivity.user_id == User.id,
                StudentDailyActivity.date_key == payload.date_key,
            ),
        )
        .outerjoin(
            MistakeBank,
            and_(MistakeBank.user_id == User.id, MistakeBank.question_id == question.id),
        )
        .outerjoin(
            LearningProgress,
            and_(
                LearningProgress.user_id == User.id,
                LearningProgress.exam_code == question.exam_code,
                LearningProgress.section == question.section,
            ),
        )
        .where(User.id == current_user.id)
    ).one()
    if qp is None:
        db.add(
            StudentQuestionProgress(
                user_id=current_user.id,
                question_id=question.id,
                times_seen=1,
                times_correct=1 if is_correct else 0,
                last_seen=payload.date_key,
                last_correct=is_correct,
                updated_at=now,
            )
        )
    else:
        qp.times_seen += 1
        qp.times_correct += 1 if is_correct else 0
        qp.last_seen = payload.date_key
        qp.last_correct = is_correct
        qp.updated_at = now

    if da is None:
        db.add(
            StudentDailyActivity(
                user_id=current_user.id,
                date_key=payload.date_key,
                answered=1,
                correct=1 if is_correct else 0,
                updated_at=now,
            )
        )
    else:
        da.answered += 1
        da.correct += 1 if is_correct else 0
        da.updated_at = now

    # Keep MistakeBank & LearningProgress updated for AI Tutor & analytics
    if not is_correct:
        if mistake is None:
            db.add(
                MistakeBank(
                    user_id=current_user.id,
                    question_id=question.id,
                    wrong_count=1,
                    consecutive_correct=0,
                    status="active",
                    last_wrong_option_id=payload.selected_option_id,
                    updated_at=now,
                )
            )
        else:
            mistake.wrong_count += 1
            mistake.consecutive_correct = 0
            mistake.status = "active"
            mistake.last_wrong_option_id = payload.selected_option_id
            mistake.last_attempt_id = None
            mistake.updated_at = now
    elif mistake is not None:
        mistake.consecutive_correct += 1
        if mistake.consecutive_correct >= 2:
            mistake.status = "resolved"
        mistake.updated_at = now

    if lp is None:
        db.add(
            LearningProgress(
                user_id=current_user.id,
                exam_code=question.exam_code,
                section=question.section,
                attempts_count=1,
                correct_count=1 if is_correct else 0,
                accuracy_pct=100.0 if is_correct else 0.0,
                updated_at=now,
            )
        )
    else:
        lp.attempts_count += 1
        lp.correct_count += 1 if is_correct else 0
        lp.accuracy_pct = round((lp.correct_count / lp.attempts_count) * 100, 1)
        lp.updated_at = now

    db.commit()
    return _build_snapshot(db, current_user)


@router.patch("/settings", response_model=StudentProgressSnapshotResponse)
def update_student_settings(
    payload: UpdateSettingsRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StudentProgressSnapshotResponse:
    if payload.preferences is not None:
        # Locked first (Postgres): two changes at once would each save over the other's.
        db.refresh(current_user, with_for_update=True)
        current_user.preferences_json = {
            **(current_user.preferences_json or {}),
            **payload.preferences.model_dump(exclude_none=True),
        }
    if payload.display_name is not None:
        current_user.display_name = payload.display_name.strip() or current_user.display_name
    if payload.daily_target is not None:
        current_user.daily_target = payload.daily_target
    if payload.exam_dates is not None:
        current_user.exam_dates_json = payload.exam_dates
    if payload.target_exam is not None:
        # "" (validated) clears the stored level back to NULL.
        current_user.target_exam = payload.target_exam or None
    if payload.last_session is not None:
        current_user.last_session_json = payload.last_session
    if payload.mark_backup:
        current_user.last_backup_at = utcnow()

    db.commit()
    db.refresh(current_user)
    return _build_snapshot(db, current_user)


@router.post("/reset", response_model=StudentProgressSnapshotResponse)
def reset_student_progress(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StudentProgressSnapshotResponse:
    db.execute(delete(StudentQuestionProgress).where(StudentQuestionProgress.user_id == current_user.id))
    db.execute(delete(StudentDailyActivity).where(StudentDailyActivity.user_id == current_user.id))
    db.execute(delete(MistakeBank).where(MistakeBank.user_id == current_user.id))
    db.execute(delete(LearningProgress).where(LearningProgress.user_id == current_user.id))
    db.execute(delete(ExamAttempt).where(ExamAttempt.user_id == current_user.id))
    db.commit()
    return _build_snapshot(db, current_user)
