"""Hiragana above the hard kanji in questions, like the real exam papers.

app/data/furigana.json holds each question's text with readings marked as {漢字|かんじ}. It is
written by scripts/build_furigana.py. Text is only ever annotated when it matches the stored
text exactly, so a question an admin has edited shows plain instead of a wrong reading.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterable
from functools import lru_cache
from pathlib import Path

_DATA_PATH = Path(__file__).resolve().parent.parent / "data" / "furigana.json"
_MARK_RE = re.compile(r"\{([^|{}]+)\|([^{}]+)\}")


def plain_text(marked: str) -> str:
    return _MARK_RE.sub(r"\1", marked)


@lru_cache(maxsize=1)
def _entries() -> dict[str, dict]:
    return json.loads(_DATA_PATH.read_text(encoding="utf-8"))


def tested_words(question_ids: Iterable[str]) -> frozenset[str]:
    """The kanji that these questions ask the student to read or spell."""
    entries = _entries()
    return frozenset(w for qid in question_ids for w in entries.get(qid, {}).get("tested", ()))


def furigana_for(
    question_id: str, text: str, hide: frozenset[str] = frozenset()
) -> str | None:
    """`text` (a question's prompt or one of its choices) with readings marked, or None when it
    has none. Words in `hide` stay plain, so one question can't give away another's answer."""
    entry = _entries().get(question_id)
    if entry is None:
        return None
    marked = next(
        (m for m in (entry["prompt"], *entry["choices"]) if "{" in m and plain_text(m) == text),
        None,
    )
    if marked and hide:
        marked = _MARK_RE.sub(
            lambda m: m[1] if any(word in m[1] for word in hide) else m[0], marked
        )
    return marked if marked and "{" in marked else None
