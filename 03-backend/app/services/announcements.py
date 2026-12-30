"""Announcement persistence + the published/in-window visibility rule.

Admin CRUD lives here (each mutation audited); the reads for students and for admins are pure
filters over the same table. This module owns persistence and the audit trail only — route-level
gating (maintenance/guest) is applied where the public endpoint is mounted.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Announcement, User
from app.schemas import AnnouncementUpsertRequest
from app.services.audit import record_admin_action


AUDIENCE_LABEL = {
    "students": "students",
    "admins": "admins only",
    "everyone": "students and admins",
}


def _as_utc(dt: datetime) -> datetime:
    """Normalize naive (SQLite) and aware (Postgres) datetimes to UTC-aware so window
    comparisons behave identically across both backends."""
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def list_announcements(db: Session) -> list[Announcement]:
    """Every announcement, drafts included, newest first — for the admin console."""
    return list(
        db.scalars(select(Announcement).order_by(Announcement.created_at.desc())).all()
    )


def list_active(
    db: Session, *, reader: Literal["students", "admins"], now: datetime | None = None
) -> list[Announcement]:
    """Published announcements for this kind of reader whose optional [starts_at, ends_at)
    window contains `now`. Either bound may be null (open-ended). Newest first."""
    moment = now or datetime.now(timezone.utc)
    rows = db.scalars(
        select(Announcement)
        .where(
            Announcement.is_published.is_(True),
            Announcement.audience.in_((reader, "everyone")),
        )
        .order_by(Announcement.created_at.desc())
    ).all()
    visible: list[Announcement] = []
    for a in rows:
        if a.starts_at is not None and _as_utc(a.starts_at) > moment:
            continue
        if a.ends_at is not None and _as_utc(a.ends_at) <= moment:
            continue
        visible.append(a)
    return visible


def _validate_window(data: AnnouncementUpsertRequest) -> None:
    if (
        data.starts_at is not None
        and data.ends_at is not None
        and _as_utc(data.ends_at) <= _as_utc(data.starts_at)
    ):
        raise ValueError("ends_at must be after starts_at")


def create_announcement(
    db: Session, *, actor: User, data: AnnouncementUpsertRequest
) -> Announcement:
    _validate_window(data)
    row = Announcement(
        title=data.title,
        body=data.body,
        level=data.level,
        tone_name=data.tone_name,
        tone_color=data.tone_color,
        audience=data.audience,
        is_published=data.is_published,
        starts_at=data.starts_at,
        ends_at=data.ends_at,
        created_by=actor.email,
        updated_by=actor.email,
        updated_at=datetime.now(timezone.utc),
    )
    db.add(row)
    db.flush()
    record_admin_action(
        db,
        actor=actor,
        action="announcement.create",
        resource_type="announcement",
        resource_id=row.id,
        summary=f"Created {'published' if row.is_published else 'draft'} announcement {row.title!r}"
        f" for {AUDIENCE_LABEL[row.audience]}",
    )
    db.commit()
    db.refresh(row)
    return row


def update_announcement(
    db: Session, *, actor: User, announcement_id: str, data: AnnouncementUpsertRequest
) -> Announcement:
    row = db.get(Announcement, announcement_id)
    if row is None:
        raise ValueError("No announcement with that id")
    _validate_window(data)
    row.title = data.title
    row.body = data.body
    row.level = data.level
    # An admin page loaded before these fields existed does not send them. Keep what is saved,
    # or its next edit would show an admin-only announcement to students.
    if "audience" in data.model_fields_set:
        row.audience = data.audience
    if data.model_fields_set & {"tone_name", "tone_color"}:
        row.tone_name = data.tone_name
        row.tone_color = data.tone_color
    row.is_published = data.is_published
    row.starts_at = data.starts_at
    row.ends_at = data.ends_at
    row.updated_by = actor.email
    row.updated_at = datetime.now(timezone.utc)
    record_admin_action(
        db,
        actor=actor,
        action="announcement.update",
        resource_type="announcement",
        resource_id=row.id,
        summary=f"Edited announcement {row.title!r} for {AUDIENCE_LABEL[row.audience]}",
    )
    db.commit()
    db.refresh(row)
    return row


def set_published(
    db: Session, *, actor: User, announcement_id: str, is_published: bool
) -> Announcement:
    row = db.get(Announcement, announcement_id)
    if row is None:
        raise ValueError("No announcement with that id")
    row.is_published = is_published
    row.updated_by = actor.email
    row.updated_at = datetime.now(timezone.utc)
    record_admin_action(
        db,
        actor=actor,
        action="announcement.publish" if is_published else "announcement.unpublish",
        resource_type="announcement",
        resource_id=row.id,
        summary=f"{'Published' if is_published else 'Unpublished'} announcement {row.title!r}",
    )
    db.commit()
    db.refresh(row)
    return row


def delete_announcement(db: Session, *, actor: User, announcement_id: str) -> None:
    row = db.get(Announcement, announcement_id)
    if row is None:
        raise ValueError("No announcement with that id")
    title = row.title
    db.delete(row)
    record_admin_action(
        db,
        actor=actor,
        action="announcement.delete",
        resource_type="announcement",
        resource_id=announcement_id,
        summary=f"Deleted announcement {title!r}",
    )
    db.commit()
