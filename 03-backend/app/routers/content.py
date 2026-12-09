"""Public, student-facing content endpoints.

Currently just the active-announcements feed the student app renders as banners. Mounted
behind `platform_gate` like the other public content routes, so maintenance mode and the
guest-access switch are honoured here too. Returns the answer-free PublicAnnouncement
shape — never the draft/window/author fields the admin console sees.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import PublicAnnouncement
from app.services.announcements import list_active
from app.services.gating import platform_gate

router = APIRouter(prefix="/api/v1/content", tags=["content"])


@router.get(
    "/announcements",
    response_model=list[PublicAnnouncement],
    dependencies=[Depends(platform_gate)],
)
def active_announcements(db: Session = Depends(get_db)) -> list[PublicAnnouncement]:
    """Published announcements whose optional time window is currently open, newest first."""
    return [PublicAnnouncement.model_validate(a) for a in list_active(db)]
