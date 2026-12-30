"""Student-facing content endpoints.

The active-announcements feed is for signed-in accounts only and sits behind
`platform_gate`, so maintenance mode is honoured here too. It returns the PublicAnnouncement
shape — never the draft/window/author fields the admin console sees. The runtime config is
public.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db, read_only
from app.schemas import PublicAnnouncement, PublicConfig
from app.services import platform_flags
from app.services.announcements import list_active
from app.services.auth import get_current_user
from app.services.gating import platform_gate
from app.services.settings import get_or_create_settings

router = APIRouter(prefix="/api/v1/content", tags=["content"])


@router.get(
    "/announcements",
    response_model=list[PublicAnnouncement],
    dependencies=[Depends(read_only), Depends(platform_gate), Depends(get_current_user)],
)
def active_announcements(db: Session = Depends(get_db)) -> list[PublicAnnouncement]:
    """Published announcements for students whose optional time window is currently open,
    newest first. Admin-only ones are never in it, whoever asks."""
    return [PublicAnnouncement.model_validate(a) for a in list_active(db, reader="students")]


@router.get("/config", response_model=PublicConfig)
def public_config(db: Session = Depends(get_db)) -> PublicConfig:
    """Student-facing runtime config: enabled feature flags + interface languages. Not gated
    by platform_gate — the app needs it to render even on the login screen / during
    maintenance. Contains no sensitive data, only on/off UI switches."""
    cfg = platform_flags.public_config(db)
    settings = get_or_create_settings(db)
    db.commit()
    default_lang = settings.default_language
    if default_lang not in cfg["languages"]:
        default_lang = cfg["languages"][0]
    return PublicConfig(
        features=cfg["features"],
        languages=cfg["languages"],
        default_language=default_lang,
    )
