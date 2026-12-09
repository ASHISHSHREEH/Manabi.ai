"""Admin RBAC: DB-backed, editable role -> permission mapping, and enforcement.

Safety invariants (this layers on top of the audited admin boundary):
- `get_current_admin` still gates the console; RBAC only decides which *mutations* a given
  admin may perform. Every admin can READ the console.
- `admin_role` is NULL for every pre-RBAC admin, and NULL resolves to "owner".
- "owner" is a LOCKED role: it ALWAYS holds every permission and can never be edited or
  deleted, and the platform always keeps >= 1 active owner account. Together these make it
  impossible for any permission edit to lock everyone out of admin management.
- Enforcement is fail-closed: an unknown/missing role grants nothing.
Role permission sets for non-owner roles are stored in the admin_roles table and are
editable at runtime; the constants below are only the seed defaults.
"""
from __future__ import annotations

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AdminRole, User

# Capability keys. Reads are intentionally NOT gated (any admin may view the console);
# these guard the sensitive write paths + admin management.
PERM_USERS = "users.manage"
PERM_ADMINS = "admins.manage"
PERM_CONTENT = "content.manage"
PERM_QUESTIONS = "questions.manage"
PERM_SETTINGS = "settings.manage"

ALL_PERMS: frozenset[str] = frozenset(
    {PERM_USERS, PERM_ADMINS, PERM_CONTENT, PERM_QUESTIONS, PERM_SETTINGS}
)

PERM_LABELS: dict[str, str] = {
    PERM_USERS: "Users",
    PERM_ADMINS: "Admins",
    PERM_CONTENT: "Content",
    PERM_QUESTIONS: "Questions",
    PERM_SETTINGS: "Settings",
}

OWNER_ROLE = "owner"
DEFAULT_ADMIN_ROLE = OWNER_ROLE

# Seed defaults for the built-in roles. On boot, missing built-ins are created with these;
# existing rows are left untouched so runtime edits survive restarts. "owner" is re-synced
# to ALL_PERMS every boot because it is a locked, always-full role.
BUILTIN_ROLES: dict[str, tuple[str, frozenset[str]]] = {
    "owner": ("Owner — full control", ALL_PERMS),
    "manager": ("Manager — all but managing admins", frozenset(ALL_PERMS - {PERM_ADMINS})),
    "editor": ("Editor — content & question bank", frozenset({PERM_CONTENT, PERM_QUESTIONS})),
    "analyst": ("Analyst — read-only", frozenset()),
}


def seed_builtin_roles(db: Session) -> None:
    """Idempotent: create any missing built-in role, and keep the locked owner row synced to
    the full permission set. Does NOT overwrite admin-edited non-owner roles. Caller commits."""
    existing = {r.name: r for r in db.scalars(select(AdminRole)).all()}
    for name, (label, perms) in BUILTIN_ROLES.items():
        row = existing.get(name)
        if row is None:
            db.add(
                AdminRole(
                    name=name,
                    label=label,
                    permissions_json=sorted(perms),
                    is_system=True,
                )
            )
        elif name == OWNER_ROLE:
            # Owner is locked to all permissions regardless of any drift.
            row.permissions_json = sorted(ALL_PERMS)
            row.is_system = True
    db.flush()


def effective_role(user: User) -> str:
    """The admin_role that actually applies — NULL means the full-access default."""
    return user.admin_role or DEFAULT_ADMIN_ROLE


def _role_permissions(db: Session, role_name: str) -> frozenset[str]:
    if role_name == OWNER_ROLE:
        return ALL_PERMS  # locked invariant — never read from the row
    row = db.get(AdminRole, role_name)
    if row is None:
        return frozenset()  # fail-closed
    return frozenset(p for p in row.permissions_json if p in ALL_PERMS)


def permissions_for(db: Session, user: User) -> frozenset[str]:
    """Permissions an account holds. Non-admins hold none. NULL admin_role -> owner."""
    if user.role != "admin":
        return frozenset()
    return _role_permissions(db, effective_role(user))


def has_permission(db: Session, user: User, perm: str) -> bool:
    return perm in permissions_for(db, user)


def require(db: Session, admin: User, perm: str) -> None:
    """Raise 403 unless the admin holds `perm`. Call at the top of a mutating handler."""
    if not has_permission(db, admin, perm):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your admin role does not permit this action.",
        )


def role_exists(db: Session, role_name: str) -> bool:
    return db.get(AdminRole, role_name) is not None


def count_owners(db: Session, *, exclude_id: str | None = None) -> int:
    """Active admins resolving to the owner role. Used to refuse any change that would leave
    the platform with zero accounts able to manage admins."""
    admins = db.scalars(
        select(User).where(User.role == "admin", User.is_active.is_(True))
    ).all()
    return sum(
        1 for a in admins if effective_role(a) == OWNER_ROLE and a.id != exclude_id
    )
