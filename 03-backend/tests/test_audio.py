from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.database import Base
from app.models import Question
from app.services.audio import normalize_audio_ref, resolve_audio_url
from app.services.seeder import seed_questions_from_json


@pytest.mark.parametrize(
    "raw,expected",
    [
        (None, None),
        ("", None),
        ("N4-L01.mp3", "N4-L01.mp3"),
        ("https://cdn.example.com/x/N4-L01.mp3", "https://cdn.example.com/x/N4-L01.mp3"),
        ("http://insecure.example.com/a.mp3", None),
        ("../etc/passwd.mp3", None),
        ("a b.mp3", None),
        ("script.js", None),
    ],
)
def test_normalize_audio_ref(raw, expected):
    assert normalize_audio_ref(raw) == expected


def test_resolve_audio_url(monkeypatch):
    monkeypatch.delenv("AUDIO_BASE_URL", raising=False)
    assert resolve_audio_url(None) is None
    assert resolve_audio_url("N4-L01.mp3") is None  # no host configured -> text-only
    assert resolve_audio_url("https://cdn.example.com/a.mp3") == "https://cdn.example.com/a.mp3"
    monkeypatch.setenv("AUDIO_BASE_URL", "https://audio.example.com/n4/")
    assert resolve_audio_url("N4-L01.mp3") == "https://audio.example.com/n4/N4-L01.mp3"
    # One base URL serves every level: the level folder follows the file name.
    assert resolve_audio_url("N2-L01.mp3") == "https://audio.example.com/n2/N2-L01.mp3"
    monkeypatch.setenv("AUDIO_BASE_URL", "https://audio.example.com/files")
    assert resolve_audio_url("N2-L01.mp3") == "https://audio.example.com/files/N2-L01.mp3"


def test_seeder_stores_audio_and_backfills_existing(tmp_path):
    engine = create_engine(f"sqlite:///{(tmp_path / 'a.db').as_posix()}", future=True)
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    row = {"id": "N4-LX", "exam": "N4", "section": "listening", "question": "q",
           "choices": ["1. A", "2. B"], "answer": "1. A", "explanation": ""}
    path = tmp_path / "q.json"

    path.write_text(json.dumps([row]), encoding="utf-8")
    with Session() as db:
        assert seed_questions_from_json(db, path) == 1
        db.commit()
        assert db.get(Question, "N4-LX").audio_url is None

    # Audio recorded later is attached on the next boot without re-inserting the question.
    path.write_text(json.dumps([{**row, "audio": "N4-LX.mp3"}]), encoding="utf-8")
    with Session() as db:
        assert seed_questions_from_json(db, path) == 0
        db.commit()
        assert db.get(Question, "N4-LX").audio_url == "N4-LX.mp3"

    # An unsafe reference never reaches the database.
    path.write_text(json.dumps([{**row, "id": "N4-LY", "audio": "javascript:alert(1)"}]), encoding="utf-8")
    with Session() as db:
        seed_questions_from_json(db, path)
        db.commit()
        assert db.get(Question, "N4-LY").audio_url is None
    engine.dispose()
