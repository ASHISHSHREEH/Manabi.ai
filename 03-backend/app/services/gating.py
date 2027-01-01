"""Platform-switch enforcement for student-facing content routes.

The admin console persists `maintenance_mode` and `guest_access_enabled` in
PlatformSettings, but a stored flag is meaningless unless the API actually honours it —
the frontend must never be the thing that "enforces" access. This dependency is that
server-side enforcement, mounted on the public content surface (practice, exams).
"""
from __future__ import annotations

from fastapi import Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.services.auth import get_optional_user
from app.services.settings import get_or_create_settings


DEFAULT_MAINTENANCE_MESSAGE = (
    "The platform is temporarily down for maintenance. Please check back soon."
)


def platform_gate(
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> User | None:
    """Enforce admin-controlled platform switches, then return the resolved user:

    - ``maintenance_mode`` on -> every non-admin is turned away with 503. Admins keep
      access so they can still reach the console and switch maintenance back off.
    - ``guest_access_enabled`` off -> unauthenticated callers get 401 and must sign in;
      already-signed-in students are unaffected.
    """
    settings = get_or_create_settings(db)
    is_admin = user is not None and user.role == "admin"

    if settings.maintenance_mode and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=settings.maintenance_message or DEFAULT_MAINTENANCE_MESSAGE,
        )
    if not settings.guest_access_enabled and user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Guest access is disabled. Please sign in to continue.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user
