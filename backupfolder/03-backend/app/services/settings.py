"""Platform settings service.

The single PlatformSettings row is the authoritative source for admin-editable platform
config. Reads auto-create defaults; writes are diffed, audited, and committed atomically.
Enforcement of these flags (e.g. blocking registration when disabled) lives in the
relevant endpoints — this module owns persistence + the audit trail only.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.models import PlatformSettings, User
from app.services.audit import record_admin_action

SETTINGS_ID = "singleton"

# Fields a client may change, in a stable order for readable audit summaries.
_EDITABLE_FIELDS = (
    "site_name",
    "registration_enabled",
    "guest_access_enabled",
    "maintenance_mode",
    "default_language",
)


def get_or_create_settings(db: Session) -> PlatformSettings:
    row = db.get(PlatformSettings, SETTINGS_ID)
    if row is None:
        row = PlatformSettings(id=SETTINGS_ID)
        db.add(row)
        db.flush()
    return row


def update_settings(db: Session, *, changes: dict, actor: User) -> PlatformSettings:
    """Apply only the provided fields, record a diff in the audit log, and commit.
    A no-op update (nothing actually changed) writes no audit entry."""
    row = get_or_create_settings(db)
    applied: list[str] = []
    for field in _EDITABLE_FIELDS:
        if field not in changes or changes[field] is None:
            continue
        new_value = changes[field]
        old_value = getattr(row, field)
        if new_value != old_value:
            setattr(row, field, new_value)
            applied.append(f"{field}: {old_value!r} → {new_value!r}")

    if applied:
        row.updated_by = actor.email
        row.updated_at = datetime.now(timezone.utc)
        record_admin_action(
            db,
            actor=actor,
            action="settings.update",
            resource_type="platform_settings",
            resource_id=SETTINGS_ID,
            summary="; ".join(applied),
        )

    db.commit()
    db.refresh(row)
    return row
