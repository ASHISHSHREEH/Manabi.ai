"""Platform flags: feature switches + per-language availability.

The catalogue below is the single source of truth for which flags exist, their labels, and
their defaults. Rows are seeded idempotently on boot; admins toggle them. The resolved set
is served to the student app via the public /content/config endpoint, and the frontend
actually hides disabled features / languages — so these are enforced, not cosmetic.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import config
from app.models import PlatformFlag, User
from app.services.audit import record_admin_action

# Supported interface languages (must line up with the frontend i18n locales).
SUPPORTED_LANGUAGES: list[tuple[str, str]] = [
    ("en", "English"),
    ("ja", "日本語"),
    ("ne", "नेपाली"),
]
LANG_PREFIX = "lang."


@dataclass(frozen=True)
class FlagDef:
    key: str
    label: str
    group: str  # "feature" | "language"
    default: bool
    description: str = ""


def _language_flags() -> list[FlagDef]:
    return [
        FlagDef(
            key=f"{LANG_PREFIX}{code}",
            label=label,
            group="language",
            # All supported interface languages ship complete, so default every one ON (no
            # regression for existing users); an admin can disable any non-default later.
            default=True,
            description=f"Offer the {label} interface language",
        )
        for code, label in SUPPORTED_LANGUAGES
    ]


FEATURE_FLAGS: list[FlagDef] = [
    FlagDef("feature.mock_exams", "Timed mock examinations", "feature", True,
            "Show timed mock exams to students"),
    FlagDef("feature.flashcards", "Flashcard quick review", "feature", True,
            "Show the hub flashcard review section"),
    FlagDef("feature.study_calendar", "Study & exam calendar", "feature", True,
            "Show the calendar on the hub"),
    FlagDef("feature.question_bank", "Question bank browser", "feature", True,
            "Let students browse the open question bank"),
    FlagDef("feature.ai_tutor", "Ask Manabi AI", "feature", True,
            "Let students ask the AI to explain a question after a mock exam. "
            "Needs GEMINI_API_KEY on the server"),
]

# Full catalogue, features first then languages.
CATALOGUE: list[FlagDef] = FEATURE_FLAGS + _language_flags()
_BY_KEY: dict[str, FlagDef] = {f.key: f for f in CATALOGUE}


def seed_flags(db: Session) -> None:
    """Create any missing catalogue rows at their default. Never overwrites an admin's
    toggle. Caller commits."""
    existing = {f.key for f in db.scalars(select(PlatformFlag)).all()}
    for f in CATALOGUE:
        if f.key not in existing:
            db.add(PlatformFlag(key=f.key, enabled=f.default))
    db.flush()


def get_flag_map(db: Session) -> dict[str, bool]:
    """Resolved key -> enabled for every catalogue flag (defaults fill any gap)."""
    stored = {row.key: row.enabled for row in db.scalars(select(PlatformFlag)).all()}
    return {f.key: stored.get(f.key, f.default) for f in CATALOGUE}


def set_flag(db: Session, *, actor: User, key: str, enabled: bool) -> PlatformFlag:
    if key not in _BY_KEY:
        raise ValueError("Unknown flag")
    row = db.get(PlatformFlag, key)
    if row is None:
        row = PlatformFlag(key=key)
        db.add(row)
    if row.enabled == enabled and row.updated_at is not None:
        return row  # no-op, no audit noise
    row.enabled = enabled
    row.updated_by = actor.email
    row.updated_at = datetime.now(timezone.utc)
    record_admin_action(
        db,
        actor=actor,
        action="flag.update",
        resource_type="platform_flag",
        resource_id=key,
        summary=f"{'Enabled' if enabled else 'Disabled'} {key!r}",
    )
    db.commit()
    db.refresh(row)
    return row


def enabled_languages(db: Session) -> list[str]:
    """Language codes currently offered, always including at least English as a fallback so
    the app can never end up with zero languages."""
    flags = get_flag_map(db)
    codes = [
        code
        for code, _ in SUPPORTED_LANGUAGES
        if flags.get(f"{LANG_PREFIX}{code}", False)
    ]
    return codes or ["en"]


def public_config(db: Session) -> dict:
    """What the student app needs: enabled feature flags + enabled languages."""
    flags = get_flag_map(db)
    features = {
        f.key.split(".", 1)[1]: flags[f.key]
        for f in FEATURE_FLAGS
    }
    features["ai_tutor"] = features["ai_tutor"] and bool(config.GEMINI_API_KEY)
    return {"features": features, "languages": enabled_languages(db)}
