from __future__ import annotations

from fastapi import APIRouter, Depends

from app.models import User
from app.schemas import AdminIdentity
from app.services.auth import get_current_admin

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
