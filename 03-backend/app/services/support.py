"""What an admin needs to help one student: private notes, what was done before, the mocks
that are still open, and the student's use of Ask Manabi AI."""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import AdminActivityLog, ExamAttempt, StudentAnswer, SupportNote, User
from app.schemas import (
    AdminActivityLogItem,
    StudentSupportInfo,
    SupportNoteItem,
    SupportOpenMock,
)
from app.services.admin import revoke_live_sessions
from app.services.audit import record_admin_action
from app.services.exam_engine import (
    abandon_attempt,
    is_resumable,
    remaining_seconds,
    submit_attempt,
)
from app.services.settings import get_or_create_settings, tutor_limits
from app.services.tutor import counted_today

HISTORY_LIMIT = 20


def _student(db: Session, user_id: str) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise LookupError("No account with that id")
    if user.role != "student":
        raise ValueError("This only works for student accounts")
    return user


def _log(db: Session, actor: User, action: str, student: User, summary: str) -> None:
    record_admin_action(
        db, actor=actor, action=action, resource_type="user", resource_id=student.id,
        summary=summary,
    )


def build_support_info(db: Session, user_id: str) -> StudentSupportInfo:
    student = _student(db, user_id)
    notes = db.scalars(
        select(SupportNote)
        .where(SupportNote.user_id == user_id)
        .order_by(SupportNote.created_at.desc())
    ).all()
    history = db.scalars(
        select(AdminActivityLog)
        .where(
            AdminActivityLog.resource_type == "user", AdminActivityLog.resource_id == user_id
        )
        .order_by(AdminActivityLog.created_at.desc())
        .limit(HISTORY_LIMIT)
    ).all()
    # The same rule the student's lobby uses, so this lists what the student can still open.
    running = [
        a
        for a in db.scalars(
            select(ExamAttempt)
            .where(ExamAttempt.user_id == user_id, ExamAttempt.status == "in_progress")
            .order_by(ExamAttempt.started_at.desc())
        ).all()
        if is_resumable(a)
    ]
    answered = dict(
        db.execute(
            select(StudentAnswer.attempt_id, func.count())
            .where(
                StudentAnswer.attempt_id.in_([a.id for a in running]),
                StudentAnswer.selected_option_id.is_not(None),
            )
            .group_by(StudentAnswer.attempt_id)
        ).all()
    )
    return StudentSupportInfo(
        notes=[SupportNoteItem.model_validate(n) for n in notes],
        history=[AdminActivityLogItem.model_validate(h) for h in history],
        open_mocks=[
            SupportOpenMock(
                id=a.id,
                exam_code=a.exam_code,
                section=a.section_filter,
                started_at=a.started_at,
                paused=a.paused_remaining_sec is not None,
                remaining_sec=remaining_seconds(a),
                answered=answered.get(a.id, 0),
                questions=len(a.question_snapshot_json),
            )
            for a in running
        ],
        ai_used_today=len(counted_today(db, user_id)),
        ai_daily_limit=tutor_limits(get_or_create_settings(db))[0],
        daily_target=student.daily_target,
        target_exam=student.target_exam,
    )


def add_note(db: Session, *, actor: User, user_id: str, body: str) -> None:
    student = _student(db, user_id)
    db.add(SupportNote(user_id=user_id, author_email=actor.email, body=body))
    # Not the text: every admin can read the audit log.
    _log(db, actor, "support.note_add", student, f"Added a support note about {student.email}")
    db.commit()


def delete_note(db: Session, *, actor: User, user_id: str, note_id: str) -> None:
    student = _student(db, user_id)
    note = db.get(SupportNote, note_id)
    if note is None or note.user_id != user_id:
        raise LookupError("This note no longer exists")
    db.delete(note)
    _log(db, actor, "support.note_delete", student, f"Deleted a support note about {student.email}")
    db.commit()


def sign_out(db: Session, *, actor: User, user_id: str) -> int:
    """End every session of a student, e.g. after a lost phone. The password stays."""
    student = _student(db, user_id)
    ended = revoke_live_sessions(db, user_id)
    _log(db, actor, "support.sign_out", student, f"Signed {student.email} out everywhere")
    db.commit()
    return ended


def change_email(db: Session, *, actor: User, user_id: str, email: str) -> None:
    """Correct a mistyped address. Students only: an admin's address is part of their login."""
    student = _student(db, user_id)
    if email == student.email:
        return
    taken = "Another account already uses this email"
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        raise ValueError(taken)
    old = student.email
    student.email = email
    _log(db, actor, "support.change_email", student, f"Changed the email of {old} to {email}")
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise ValueError(taken)


def reset_ai_allowance(db: Session, *, actor: User, user_id: str) -> None:
    """Give the student a fresh daily number of AI explanations. The money already spent
    still counts towards the month."""
    student = _student(db, user_id)
    for request in counted_today(db, user_id):
        request.status = "forgiven"
    _log(db, actor, "support.reset_ai", student,
         f"Reset today's AI explanations of {student.email}")
    db.commit()


def close_mock(db: Session, *, actor: User, user_id: str, attempt_id: str, grade: bool) -> None:
    """End a mock the student is stuck in: grade the answers so far, or throw it away."""
    student = _student(db, user_id)
    attempt = db.get(ExamAttempt, attempt_id)
    if attempt is None or attempt.user_id != user_id:
        raise LookupError("No mock with that id for this student")
    if attempt.status != "in_progress":
        raise ValueError("This mock is already finished")
    exam = attempt.exam_code
    if grade:
        submit_attempt(db, attempt=attempt)
    else:
        abandon_attempt(db, attempt)
    _log(db, actor, "support.close_mock", student,
         f"{'Graded' if grade else 'Discarded'} an open {exam} mock of {student.email}")
    db.commit()
