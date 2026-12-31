"""Page content key/value store.

A thin persistence layer over the ``page_content`` table so admins can edit app copy
without a deploy. The student app gets it with /content/config. Each write is audited. Keys are
drawn from a fixed catalogue so the store can't be used as an unbounded dumping ground.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import PageContent, User
from app.services.audit import record_admin_action

# The editable surface and the longest text each place has room for. Every key here is shown
# by the student website; an empty value shows the website's own text.
PAGE_CONTENT_KEYS: dict[str, int] = {
    "landing.hero.title": 120,
    "landing.hero.subtitle": 400,
    "landing.cta.label": 40,
    "footer.tagline": 200,
}


def public_page_content(db: Session) -> dict[str, str]:
    """The texts an admin has filled in, for the student website."""
    return {row.key: row.value for row in list_page_content(db) if row.value}


def list_page_content(db: Session) -> list[PageContent]:
    """Every known key with its current value, creating empty rows for any key that has
    not been edited yet so the admin form always shows the full catalogue."""
    existing = {
        row.key: row
        for row in db.scalars(select(PageContent)).all()
    }
    items: list[PageContent] = []
    for key in PAGE_CONTENT_KEYS:
        row = existing.get(key)
        if row is None:
            row = PageContent(key=key, value="")
        items.append(row)
    return items


def update_page_content(
    db: Session, *, actor: User, key: str, value: str
) -> PageContent:
    if key not in PAGE_CONTENT_KEYS:
        raise ValueError("Unknown page content key")
    value = value.strip()
    if len(value) > PAGE_CONTENT_KEYS[key]:
        raise ValueError(f"This text can have at most {PAGE_CONTENT_KEYS[key]} characters")
    row = db.get(PageContent, key)
    created = row is None
    if row is None:
        row = PageContent(key=key)
        db.add(row)
    old_value = "" if created else row.value
    if value == old_value:
        # No-op: don't write an empty audit entry, just return the current row.
        row.value = value
        db.flush()
        return row
    row.value = value
    row.updated_by = actor.email
    row.updated_at = datetime.now(timezone.utc)
    record_admin_action(
        db,
        actor=actor,
        action="page_content.update",
        resource_type="page_content",
        resource_id=key,
        summary=f"Edited page content {key!r}",
    )
    db.commit()
    db.refresh(row)
    return row
