"""Page content key/value store (admin authoring only).

A thin persistence layer over the ``page_content`` table so admins can edit app copy
without a deploy. Not yet consumed by the student app. Each write is audited. Keys are
drawn from a fixed catalogue so the store can't be used as an unbounded dumping ground.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import PageContent, User
from app.services.audit import record_admin_action

# The editable surface. Keeping this explicit (rather than letting any key be written)
# bounds the store and lets the admin UI render a labelled form. Extend as real copy
# becomes admin-editable.
PAGE_CONTENT_KEYS: dict[str, str] = {
    "landing.hero.title": "Landing — hero title",
    "landing.hero.subtitle": "Landing — hero subtitle",
    "landing.cta.label": "Landing — call-to-action label",
    "footer.tagline": "Footer — tagline",
    "support.contact": "Support — contact line",
}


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
