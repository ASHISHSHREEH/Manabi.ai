"""Listening-audio references.

A question's `audio_url` column stores either a full https URL or a bare filename
such as ``N4-L01.mp3``. Bare filenames are resolved against ``AUDIO_BASE_URL`` (env),
so the audio files can live on any static host or bucket and move without rewriting
the database. Nothing here serves audio itself.
"""
from __future__ import annotations

import os
import re

_FILENAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,200}\.(mp3|m4a|ogg|wav)$")


def normalize_audio_ref(raw: object) -> str | None:
    """Validate a content-file audio reference. Returns None for empty or unsafe values."""
    if raw is None:
        return None
    ref = str(raw).strip()
    if not ref:
        return None
    if ref.startswith("https://") and len(ref) <= 512 and not any(c.isspace() for c in ref):
        return ref
    if _FILENAME_RE.match(ref):
        return ref
    return None


def resolve_audio_url(ref: str | None) -> str | None:
    """Turn a stored reference into a URL the browser can play, or None."""
    if not ref:
        return None
    if ref.startswith("https://"):
        return ref
    base = os.getenv("AUDIO_BASE_URL", "").strip().rstrip("/")
    if not base:
        return None  # filename stored but no host configured yet: behave as text-only
    return f"{base}/{ref}"
