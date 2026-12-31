"""Platform settings service.

The single PlatformSettings row is the authoritative source for admin-editable platform
config. Reads auto-create defaults; writes are diffed, audited, and committed atomically.
Enforcement of these flags (e.g. blocking registration when disabled) lives in the
relevant endpoints — this module owns persistence + the audit trail only.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import config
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
    "support_contact",
    "maintenance_message",
    "default_daily_target",
    "max_students",
    "tutor_daily_limit",
    "tutor_monthly_budget_usd",
)


def get_or_create_settings(db: Session) -> PlatformSettings:
    row = db.get(PlatformSettings, SETTINGS_ID)
    if row is None:
        row = PlatformSettings(id=SETTINGS_ID)
        db.add(row)
        db.flush()
    return row


def tutor_limits(row: PlatformSettings) -> tuple[int, float]:
    """New explanations per student a day, and dollars per month, for Ask Manabi AI."""
    daily, budget = row.tutor_daily_limit, row.tutor_monthly_budget_usd
    return (
        config.TUTOR_DAILY_PER_STUDENT if daily is None else daily,
        config.TUTOR_MONTHLY_BUDGET_USD if budget is None else budget,
    )


def signup_block(db: Session, row: PlatformSettings) -> str | None:
    """Why nobody can sign up right now, or None when sign-ups are open."""
    if not row.registration_enabled:
        return "Registration is currently disabled."
    if row.max_students:
        students = db.scalar(
            select(func.count())
            .select_from(User)
            .where(User.role == "student", User.id != config.DEFAULT_USER_ID)
        )
        if students >= row.max_students:
            return "All student places are taken right now."
    return None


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
