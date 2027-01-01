"""What needs an admin's attention right now, and the questions Ask Manabi AI doubts."""
from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models import AppLog, Question, TutorExplanation, TutorRequest
from app.schemas import AttentionItem, QuestionDoubt, TutorUsage
from app.services import tutor
from app.services.blueprints import EXAM_BLUEPRINTS
from app.services.settings import get_or_create_settings, signup_block, tutor_limits

BUDGET_WARNING_SHARE = 0.8


def build_tutor_usage(db: Session) -> TutorUsage:
    requests = Counter(
        dict(
            db.execute(
                select(TutorRequest.status, func.count())
                .where(TutorRequest.created_at >= tutor.month_start())
                .group_by(TutorRequest.status)
            ).all()
        )
    )
    failed = requests.pop("failed", 0)
    return TutorUsage(
        spent_usd=round(tutor.spent_this_month(db), 4),
        answered=sum(requests.values()),
        failed=failed,
        saved=db.scalar(select(func.count()).select_from(TutorExplanation)) or 0,
    )


def list_doubts(db: Session) -> list[QuestionDoubt]:
    """One entry per question, with the newest doubt."""
    rows = db.execute(
        select(TutorExplanation, Question)
        .join(Question, Question.id == TutorExplanation.question_id)
        .where(TutorExplanation.doubt != "", Question.is_active.is_(True))
        .order_by(TutorExplanation.created_at.desc())
    ).all()
    found: dict[str, QuestionDoubt] = {}
    for explanation, question in rows:
        found.setdefault(
            question.id,
            QuestionDoubt(
                question_id=question.id,
                exam_code=question.exam_code,
                section=question.section,
                prompt=question.prompt,
                doubt=explanation.doubt,
                created_at=explanation.created_at,
            ),
        )
    return list(found.values())


def clear_doubts(db: Session, question_id: str) -> int:
    """An admin looked at the question. Students no longer see "being checked" on it.
    The caller commits."""
    return db.execute(
        update(TutorExplanation)
        .where(TutorExplanation.question_id == question_id, TutorExplanation.doubt != "")
        .values(doubt="")
    ).rowcount


def _short_levels(db: Session) -> list[str]:
    counts = {
        (exam, section): n
        for exam, section, n in db.execute(
            select(Question.exam_code, Question.section, func.count())
            .where(Question.is_active.is_(True))
            .group_by(Question.exam_code, Question.section)
        ).all()
    }
    return [
        code
        for code, bp in EXAM_BLUEPRINTS.items()
        if any(counts.get((code, s.section), 0) < s.target_count for s in bp.sections)
    ]


def build_attention(db: Session) -> list[AttentionItem]:
    """Most urgent first. ``view`` is the admin screen where it can be dealt with."""
    items: list[AttentionItem] = []

    def add(level: str, title: str, detail: str, view: str) -> None:
        items.append(AttentionItem(level=level, title=title, detail=detail, view=view))

    settings = get_or_create_settings(db)
    if settings.maintenance_mode:
        add("urgent", "Maintenance mode is on", "Students cannot practise or start a mock.",
            "settings")
    blocked = signup_block(db, settings)
    if blocked:
        add("urgent", "New students cannot sign up", blocked, "settings")

    since = datetime.now(timezone.utc) - timedelta(days=1)
    errors = db.scalar(
        select(func.count())
        .select_from(AppLog)
        .where(AppLog.level == "error", AppLog.created_at > since)
    ) or 0
    if errors:
        add("urgent", f"{errors} server error{'s' if errors > 1 else ''} in the last 24 hours",
            "Read what went wrong in Application Logs.", "app-logs")

    budget = tutor_limits(settings)[1]
    spent = tutor.spent_this_month(db)
    if budget > 0 and spent >= budget * BUDGET_WARNING_SHARE:
        add("warning", f"Manabi AI has used ${spent:.2f} of ${budget:.2f} this month",
            "At the limit it stops writing new explanations until next month.", "settings")

    doubts = len(list_doubts(db))
    if doubts:
        add("warning",
            f"Manabi AI doubts the answer of {doubts} question{'s' if doubts > 1 else ''}",
            "Check them in the Question Bank.", "questions")

    short = _short_levels(db)
    if short:
        add("info", f"Too few questions for a full mock: {', '.join(short)}",
            "These mocks are shorter than the real exam.", "levels")
    return items
