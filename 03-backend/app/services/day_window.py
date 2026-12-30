"""The run of calendar days the admin charts cover."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from app.models import StudentDailyActivity


def recent_dates(db: Session, days: int) -> list[str]:
    """The last `days` dates, oldest first. Study days are stored as the student's own date,
    which in Japan or Nepal is already tomorrow for part of the UTC day. When someone has
    studied on that date the window ends there, so this morning's answers are not hidden."""
    last = datetime.now(timezone.utc).date()
    tomorrow = last + timedelta(days=1)
    if db.scalar(select(exists().where(StudentDailyActivity.date_key == tomorrow.isoformat()))):
        last = tomorrow
    return [(last - timedelta(days=i)).isoformat() for i in range(days - 1, -1, -1)]
