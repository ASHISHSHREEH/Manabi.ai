from __future__ import annotations

from datetime import timezone

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User, UserSession
from app.schemas import AdminIdentity, AdminUserItem
from app.services.auth import get_current_admin, utcnow

# Every route here is gated by get_current_admin, which re-reads role + is_active from
# the DB per request (immediate effect of suspension/demotion) and requires a Bearer
# token in the Authorization header (CSRF-safe; cookie-only requests are rejected).
# Frontend route protection is cosmetic — this dependency is the real boundary.
router = APIRouter(
    prefix="/api/v1/admin",
    tags=["admin"],
    dependencies=[Depends(get_current_admin)],
)


@router.get("/me", response_model=AdminIdentity)
def admin_me(admin: User = Depends(get_current_admin)) -> AdminIdentity:
    """Identity probe for the admin console — also the canary that authorization,
    DB re-check, and MFA-gated sessions all work end to end."""
    return AdminIdentity(
        id=admin.id,
        email=admin.email,
        display_name=admin.display_name,
        role=admin.role,
    )


@router.get("/users", response_model=list[AdminUserItem])
def list_users(db: Session = Depends(get_db)) -> list[AdminUserItem]:
    """Read-only roster for the admin console: every account with its role, status, and
    login activity (newest sign-ups first). Password and session-token hashes are never
    returned. Login stats are derived from the sessions table in Python so the comparison
    is timezone-safe across SQLite (naive) and Postgres (aware)."""
    users = db.scalars(select(User).order_by(User.created_at.desc())).all()
    sessions = db.scalars(select(UserSession)).all()
    now = utcnow()

    by_user: dict[str, list[UserSession]] = {}
    for s in sessions:
        by_user.setdefault(s.user_id, []).append(s)

    def _as_utc(dt):
        return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)

    items: list[AdminUserItem] = []
    for u in users:
        user_sessions = by_user.get(u.id, [])
        last_login = max((s.created_at for s in user_sessions), default=None)
        active = sum(
            1
            for s in user_sessions
            if s.revoked_at is None and _as_utc(s.expires_at) > now
        )
        items.append(
            AdminUserItem(
                id=u.id,
                email=u.email,
                display_name=u.display_name,
                role=u.role,
                is_active=u.is_active,
                created_at=u.created_at,
                last_login_at=last_login,
                total_logins=len(user_sessions),
                active_sessions=active,
            )
        )
    return items
