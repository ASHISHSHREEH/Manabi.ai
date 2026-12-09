"""Admin role catalogue CRUD (create / edit / delete custom and built-in roles).

Guards enforce the RBAC safety invariants: the locked "owner" role can't be edited or
deleted, built-in roles can't be deleted, a role in use can't be deleted, and permissions
are always a subset of the known capability keys. Every mutation is audited.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AdminRole, User
from app.services.audit import record_admin_action
from app.services.permissions import ALL_PERMS, OWNER_ROLE

_NAME_RE = re.compile(r"^[a-z][a-z0-9_-]{1,31}$")


def _clean_permissions(permissions: list[str]) -> list[str]:
    """Keep only recognised permission keys, de-duplicated and sorted."""
    return sorted({p for p in permissions if p in ALL_PERMS})


def _count_in_use(db: Session, role_name: str) -> int:
    from app.services.permissions import effective_role

    admins = db.scalars(select(User).where(User.role == "admin")).all()
    return sum(1 for a in admins if effective_role(a) == role_name)


def list_roles(db: Session) -> list[AdminRole]:
    rows = list(db.scalars(select(AdminRole)).all())
    # Stable, friendly order: owner first, then other system roles, then custom alphabetical.
    rows.sort(key=lambda r: (not r.is_system, r.name != OWNER_ROLE, r.name))
    return rows


def create_role(
    db: Session, *, actor: User, name: str, label: str, permissions: list[str]
) -> AdminRole:
    name = name.strip().lower()
    if not _NAME_RE.match(name):
        raise ValueError(
            "Role name must be lowercase letters/numbers/-/_ and start with a letter"
        )
    if db.get(AdminRole, name) is not None:
        raise ValueError("A role with that name already exists")
    row = AdminRole(
        name=name,
        label=label.strip() or name.title(),
        permissions_json=_clean_permissions(permissions),
        is_system=False,
        updated_by=actor.email,
        updated_at=datetime.now(timezone.utc),
    )
    db.add(row)
    record_admin_action(
        db,
        actor=actor,
        action="role.create",
        resource_type="admin_role",
        resource_id=name,
        summary=f"Created role {name!r} with {row.permissions_json}",
    )
    db.commit()
    db.refresh(row)
    return row


def update_role(
    db: Session,
    *,
    actor: User,
    name: str,
    permissions: list[str],
    label: str | None = None,
) -> AdminRole:
    if name == OWNER_ROLE:
        raise ValueError("The owner role is locked and always has every permission")
    row = db.get(AdminRole, name)
    if row is None:
        raise ValueError("No role with that name")
    row.permissions_json = _clean_permissions(permissions)
    if label is not None and label.strip():
        row.label = label.strip()
    row.updated_by = actor.email
    row.updated_at = datetime.now(timezone.utc)
    record_admin_action(
        db,
        actor=actor,
        action="role.update",
        resource_type="admin_role",
        resource_id=name,
        summary=f"Updated role {name!r} permissions to {row.permissions_json}",
    )
    db.commit()
    db.refresh(row)
    return row


def delete_role(db: Session, *, actor: User, name: str) -> None:
    row = db.get(AdminRole, name)
    if row is None:
        raise ValueError("No role with that name")
    if row.is_system:
        raise ValueError("Built-in roles cannot be deleted")
    in_use = _count_in_use(db, name)
    if in_use > 0:
        raise ValueError(
            f"That role is assigned to {in_use} admin account(s) — reassign them first"
        )
    db.delete(row)
    record_admin_action(
        db,
        actor=actor,
        action="role.delete",
        resource_type="admin_role",
        resource_id=name,
        summary=f"Deleted role {name!r}",
    )
    db.commit()


def role_in_use_counts(db: Session) -> dict[str, int]:
    from app.services.permissions import effective_role

    counts: dict[str, int] = {}
    for a in db.scalars(select(User).where(User.role == "admin")).all():
        r = effective_role(a)
        counts[r] = counts.get(r, 0) + 1
    return counts
