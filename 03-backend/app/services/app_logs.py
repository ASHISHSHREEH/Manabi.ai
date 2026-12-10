"""Server-error logging for the admin Application Logs view.

Best-effort: record_app_log swallows its own errors so logging can never break a request.
Only 5xx responses and unhandled exceptions are captured (routine 4xx client errors are
not application errors). The table is pruned to APP_LOG_CAP so it stays bounded.
"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AppLog

APP_LOG_CAP = 1000
_MAX_MESSAGE = 2000


def record_app_log(
    db: Session,
    *,
    level: str,
    method: str,
    path: str,
    status: int | None,
    message: str,
) -> None:
    """Insert one log row and prune to the cap. Best-effort — never raises."""
    try:
        db.add(
            AppLog(
                level=level[:16],
                method=(method or "")[:8],
                path=(path or "")[:300],
                status=status,
                message=(message or "")[:_MAX_MESSAGE],
            )
        )
        db.flush()
        _prune(db)
        db.commit()
    except Exception:
        try:
            db.rollback()
        except Exception:
            pass


def _prune(db: Session) -> None:
    """Delete rows beyond the newest APP_LOG_CAP. Cheap at our volume (5xx are rare)."""
    ids = db.scalars(
        select(AppLog.id).order_by(AppLog.created_at.desc()).offset(APP_LOG_CAP)
    ).all()
    if not ids:
        return
    for row in db.scalars(select(AppLog).where(AppLog.id.in_(ids))).all():
        db.delete(row)


def list_app_logs(
    db: Session, *, limit: int, offset: int, level: str | None = None
) -> tuple[list[AppLog], int]:
    from sqlalchemy import func

    base = select(AppLog)
    count_q = select(func.count()).select_from(AppLog)
    if level:
        base = base.where(AppLog.level == level)
        count_q = count_q.where(AppLog.level == level)
    total = int(db.scalar(count_q) or 0)
    rows = db.scalars(
        base.order_by(AppLog.created_at.desc()).offset(offset).limit(limit)
    ).all()
    return list(rows), total
