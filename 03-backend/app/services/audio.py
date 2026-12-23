"""Listening-audio references.

A question's `audio_url` column stores either a full https URL or a bare filename
such as ``N4-L01.mp3``. Bare filenames are resolved against ``AUDIO_BASE_URL`` (env),
so the audio files can live on any static host or bucket and move without rewriting
the database. Nothing here serves audio itself.

Files are stored per level (``audio/n4/N4-L01.mp3``, ``audio/n2/N2-L01.mp3``). When the
base URL ends in a level folder, that folder is swapped for the file's own level, so one
``AUDIO_BASE_URL`` serves every level.
"""
from __future__ import annotations

import os
import re

_FILENAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,200}\.(mp3|m4a|ogg|wav)$")

_FILE_LEVEL_RE = re.compile(r"^(N[1-5]|JFT)-", re.IGNORECASE)
_BASE_LEVEL_RE = re.compile(r"/(?:n[1-5]|jft)$", re.IGNORECASE)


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
    level = _FILE_LEVEL_RE.match(ref)
    if level:
        base = _BASE_LEVEL_RE.sub(f"/{level.group(1).lower()}", base)
    return f"{base}/{ref}"
