"""Admin RBAC: role -> permission mapping and server-side enforcement.

Design invariants (safety first — this layers on top of the audited admin boundary):
- `get_current_admin` is still the gate for the console at all: you must be an active
  admin to reach any /admin route. RBAC only decides which *mutations* a given admin may
  perform; every admin can still READ the console.
- `admin_role` is NULL for every pre-RBAC admin, and NULL is treated as "owner" (full
  access). Roles therefore only ever REMOVE capabilities — nobody is silently granted
  anything, and no existing admin can be locked out by this change.
- Enforcement is fail-closed: an unknown/explicitly-restricted role grants nothing.
"""
from __future__ import annotations

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import User

# Capability keys. Reads are intentionally NOT gated (any admin may view the console);
# these guard the sensitive write paths + admin management.
PERM_USERS = "users.manage"          # suspend/reactivate/rename STUDENT accounts
PERM_ADMINS = "admins.manage"        # grant/revoke admin, change admin roles, act on admins
PERM_CONTENT = "content.manage"      # announcements + page content
PERM_QUESTIONS = "questions.manage"  # question bank authoring/import
PERM_SETTINGS = "settings.manage"    # platform settings

ALL_PERMS: frozenset[str] = frozenset(
    {PERM_USERS, PERM_ADMINS, PERM_CONTENT, PERM_QUESTIONS, PERM_SETTINGS}
)

# Role catalogue. "owner" is full access and is the default for NULL admin_role.
ADMIN_ROLES: dict[str, frozenset[str]] = {
    "owner": ALL_PERMS,
    "manager": frozenset(ALL_PERMS - {PERM_ADMINS}),  # everything except managing admins
    "editor": frozenset({PERM_CONTENT, PERM_QUESTIONS}),  # content + question bank only
    "analyst": frozenset(),  # read-only insights
}

ROLE_LABELS: dict[str, str] = {
    "owner": "Owner — full control",
    "manager": "Manager — all but managing admins",
    "editor": "Editor — content & question bank",
    "analyst": "Analyst — read-only",
}

DEFAULT_ADMIN_ROLE = "owner"


def effective_role(user: User) -> str:
    """The admin_role that actually applies — NULL means the full-access default."""
    return user.admin_role or DEFAULT_ADMIN_ROLE


def permissions_for(user: User) -> frozenset[str]:
    """Permissions an account holds. Non-admins hold none. Unknown stored role -> none
    (fail-closed); NULL -> owner (backward-compatible full access)."""
    if user.role != "admin":
        return frozenset()
    return ADMIN_ROLES.get(effective_role(user), frozenset())


def has_permission(user: User, perm: str) -> bool:
    return perm in permissions_for(user)


def require(admin: User, perm: str) -> None:
    """Raise 403 unless the admin holds `perm`. Call at the top of a mutating handler."""
    if not has_permission(admin, perm):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your admin role does not permit this action.",
        )


def count_owners(db: Session, *, exclude_id: str | None = None) -> int:
    """Active admins with full-access (owner) rights. Used to refuse any change that would
    leave the platform with zero accounts able to manage admins."""
    admins = db.scalars(
        select(User).where(User.role == "admin", User.is_active.is_(True))
    ).all()
    return sum(
        1
        for a in admins
        if effective_role(a) == "owner" and a.id != exclude_id
    )
