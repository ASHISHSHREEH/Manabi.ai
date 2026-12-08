"""Append-only admin audit logging.

Every sensitive admin mutation (settings change, user action, question edit, import,
etc.) should call record_admin_action so there is a durable trail of who did what and
when. The `summary` must be a safe, human-readable string — NEVER put passwords, tokens,
API keys, connection strings, or other secrets in it.
"""
from __future__ import annotations

from sqlalchemy.orm import Session

from app.models import AdminActivityLog, User


def record_admin_action(
    db: Session,
    *,
    actor: User | None,
    action: str,
    resource_type: str | None = None,
    resource_id: str | None = None,
    summary: str = "",
) -> AdminActivityLog:
    """Write one audit entry. Flushes (so it participates in the caller's transaction)
    but does not commit — the calling endpoint owns the commit boundary."""
    entry = AdminActivityLog(
        actor_id=actor.id if actor else None,
        actor_email=actor.email if actor else None,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        summary=summary,
    )
    db.add(entry)
    db.flush()
    return entry
