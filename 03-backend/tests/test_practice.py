from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_ROOT))

from app.database import Base, get_db
from app.main import app
from app.services.seeder import bootstrap_database


@pytest.fixture()
def client(tmp_path):
    db_file = tmp_path / "test_practice.db"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    TestingSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    Base.metadata.create_all(bind=engine)
    with TestingSession() as db:
        bootstrap_database(db)

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()
    engine.dispose()


def test_guest_practice_session_contains_no_answers(client: TestClient):
    resp = client.post("/api/v1/practice/session", json={"exam_code": "JFT", "section": "grammar", "limit": 5})
    assert resp.status_code == 200
    body = resp.json()
    assert body["exam_code"] == "JFT"
    assert 1 <= len(body["questions"]) <= 5
    for q in body["questions"]:
        assert q["section"] == "grammar"
        assert q["question"]
        assert isinstance(q["choices"], list) and len(q["choices"]) >= 2
        assert all(isinstance(c, str) for c in q["choices"])
        # The leak we are preventing: no correctness/answer/explanation reaches the browser.
        assert set(q.keys()) == {
            "id", "exam", "section", "question", "choices", "audio_url", "grade_token",
            "question_furigana", "choices_furigana",
        }
        blob = str(q)
        assert "is_correct" not in blob
        assert "answer" not in q and "choice_explanations" not in q and "explanation" not in q


def test_practice_session_enforces_max_limit(client: TestClient):
    # Schema caps limit at 60; over-cap is rejected, not silently honored.
    assert client.post("/api/v1/practice/session", json={"exam_code": "JFT", "limit": 999}).status_code == 422
    # extra="forbid" rejects unknown fields.
    assert client.post(
        "/api/v1/practice/session", json={"exam_code": "JFT", "limit": 5, "evil": 1}
    ).status_code == 422


def _tok(q: dict) -> dict:
    return {"X-Practice-Token": q["grade_token"]}


def _option_id(question_id: str, index: int) -> str:
    # Deterministic backend option id scheme (matches the seeder + client optionIdFor).
    return f"{question_id}::opt-{index}"


def test_practice_grade_is_authoritative_and_reveals_key_only_on_grade(client: TestClient):
    sess = client.post("/api/v1/practice/session", json={"exam_code": "JFT", "section": "grammar", "limit": 1}).json()
    q = sess["questions"][0]

    # Grade each choice; exactly one must be correct, and the key is returned here (not in session).
    correct_ids = []
    for idx in range(len(q["choices"])):
        oid = _option_id(q["id"], idx)
        g = client.post(
            "/api/v1/practice/grade",
            json={"question_id": q["id"], "selected_option_id": oid},
            headers=_tok(q),
        )
        assert g.status_code == 200
        gb = g.json()
        assert gb["question_id"] == q["id"]
        assert gb["correct_option_id"]
        if gb["is_correct"]:
            correct_ids.append(oid)
        assert (oid == gb["correct_option_id"]) == gb["is_correct"]
    assert len(correct_ids) == 1

    # Revealing with no selection returns the key but is_correct is False.
    reveal = client.post(
        "/api/v1/practice/grade", json={"question_id": q["id"], "selected_option_id": None}, headers=_tok(q)
    ).json()
    assert reveal["is_correct"] is False
    assert reveal["correct_option_id"] == correct_ids[0]


def test_practice_grade_rejects_foreign_option_and_unknown_question(client: TestClient):
    sess = client.post("/api/v1/practice/session", json={"exam_code": "JFT", "limit": 2}).json()
    q0, q1 = sess["questions"][0], sess["questions"][1]
    # An option id from a different question must not grade against q0.
    bad = client.post(
        "/api/v1/practice/grade",
        json={"question_id": q0["id"], "selected_option_id": _option_id(q1["id"], 0)},
        headers=_tok(q0),
    )
    assert bad.status_code == 400
    # An id that was never served has no valid token, so nothing about it is revealed.
    assert client.post(
        "/api/v1/practice/grade", json={"question_id": "does-not-exist", "selected_option_id": None}
    ).status_code == 403


def test_question_index_is_content_free(client: TestClient):
    resp = client.get("/api/v1/practice/index")
    assert resp.status_code == 200
    rows = resp.json()
    assert len(rows) > 100
    for r in rows:
        assert set(r.keys()) == {"id", "exam", "section"}


def test_missed_only_is_ignored_for_guests(client: TestClient):
    # Guests have no history; missed_only must not error, just returns a normal sample.
    resp = client.post(
        "/api/v1/practice/session", json={"exam_code": "N4", "limit": 3, "missed_only": True}
    )
    assert resp.status_code == 200
    assert len(resp.json()["questions"]) >= 1


def test_grade_requires_token_for_that_question(client: TestClient):
    """The old leak: read every id from /practice/index, then grade each one without ever
    being served it. Grading now needs the token issued with that exact question."""
    index_ids = [r["id"] for r in client.get("/api/v1/practice/index").json()]
    target = index_ids[0]
    no_token = client.post("/api/v1/practice/grade", json={"question_id": target, "selected_option_id": None})
    assert no_token.status_code == 403
    assert "correct_option_id" not in no_token.text

    sess = client.post("/api/v1/practice/session", json={"exam_code": "JFT", "limit": 2}).json()
    q0, q1 = sess["questions"][0], sess["questions"][1]
    # A token for one question does not unlock another.
    swapped = client.post(
        "/api/v1/practice/grade", json={"question_id": q1["id"], "selected_option_id": None}, headers=_tok(q0)
    )
    assert swapped.status_code == 403
    forged = client.post(
        "/api/v1/practice/grade",
        json={"question_id": q0["id"], "selected_option_id": None},
        headers={"X-Practice-Token": "9999999999.AAAAAAAAAAAAAAAAAAAAAAAA"},
    )
    assert forged.status_code == 403


def test_grade_token_expires():
    from app.services.practice_tokens import TOKEN_TTL_SECONDS, issue_grade_token, verify_grade_token

    tok = issue_grade_token("JFT-001", now=1_000_000)
    assert verify_grade_token("JFT-001", tok, now=1_000_000 + 60)
    assert not verify_grade_token("JFT-001", tok, now=1_000_000 + TOKEN_TTL_SECONDS + 1)
    assert not verify_grade_token("JFT-002", tok, now=1_000_000 + 60)
    assert not verify_grade_token("JFT-001", None)
    assert not verify_grade_token("JFT-001", "garbage")


def test_guest_daily_grade_cap(client: TestClient, monkeypatch):
    from app.routers import practice as practice_router

    monkeypatch.setattr(practice_router._guest_daily_grades, "max_requests", 2)
    q = client.post("/api/v1/practice/session", json={"exam_code": "JFT", "limit": 1}).json()["questions"][0]
    body = {"question_id": q["id"], "selected_option_id": None}
    assert client.post("/api/v1/practice/grade", json=body, headers=_tok(q)).status_code == 200
    assert client.post("/api/v1/practice/grade", json=body, headers=_tok(q)).status_code == 200
    assert client.post("/api/v1/practice/grade", json=body, headers=_tok(q)).status_code == 429
