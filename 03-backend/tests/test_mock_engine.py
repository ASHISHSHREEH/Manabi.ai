from __future__ import annotations

import sys
from datetime import datetime, timezone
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

TODAY = datetime.now(timezone.utc).date().isoformat()


@pytest.fixture()
def client(tmp_path):
    db_file = tmp_path / "test_manabi.db"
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


def _register_and_headers(client: TestClient, email: str, name: str, password: str = "secret1234") -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password, "display_name": name},
    )
    assert resp.status_code == 201
    token = resp.json()["token"]
    return {"Authorization": f"Bearer {token}"}


def test_public_endpoints_work_for_guest_and_protected_routes_reject_guest(client: TestClient):
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    exams = client.get("/api/v1/exams")
    assert exams.status_code == 200
    data = {e["code"]: e for e in exams.json()}
    assert data["JFT"]["total_available"] == 150
    assert data["N2"]["total_available"] == 414  # 204 workbook + 104 reading + 106 listening (Manabi originals)
    assert data["N5"]["total_available"] == 0

    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json() == {"authenticated": False, "user": None}

    # Guests cannot persist answers, create DB mock attempts, or read student data
    assert client.post("/api/v1/progress/answer", json={"question_id": "JFT-001", "is_correct": True, "date_key": TODAY}).status_code == 401
    assert client.post("/api/v1/attempts", json={"exam_code": "JFT", "mode": "section", "section": "grammar"}).status_code == 401
    assert client.get("/api/v1/mistakes").status_code == 401
    assert client.get("/api/v1/progress/me").status_code == 401


def test_auth_persistence_and_cross_student_isolation(client: TestClient):
    # Register Student A and record progress
    headers_a = _register_and_headers(client, "alice@manabi.jp", "Alice")

    ans = client.post(
        "/api/v1/progress/answer",
        headers=headers_a,
        json={"question_id": "N2-001", "is_correct": False, "date_key": TODAY},
    )
    assert ans.status_code == 200
    snap_a = ans.json()
    assert snap_a["progress"]["N2-001"]["times_seen"] == 1
    assert snap_a["progress"]["N2-001"]["last_correct"] is False
    assert snap_a["daily_activity"][TODAY]["answered"] == 1

    # Logout revokes session token immediately
    assert client.post("/api/v1/auth/logout", headers=headers_a).status_code == 200
    client.cookies.clear()
    assert client.get("/api/v1/progress/me", headers=headers_a).status_code == 401

    # Login again as Alice -> progress remains available from DB
    login = client.post("/api/v1/auth/login", json={"email": "alice@manabi.jp", "password": "secret1234"})
    assert login.status_code == 200
    headers_a2 = {"Authorization": f"Bearer {login.json()['token']}"}
    reloaded = client.get("/api/v1/progress/me", headers=headers_a2).json()
    assert reloaded["progress"]["N2-001"]["times_seen"] == 1

    # Bad date_key rejected by validation on authenticated request
    assert (
        client.post(
            "/api/v1/progress/answer",
            headers=headers_a2,
            json={"question_id": "N2-001", "is_correct": True, "date_key": "invalid-date"},
        ).status_code
        == 422
    )

    # Register Student B (Bob) -> Bob cannot access Alice's mock attempt or mistakes
    attempt_a = client.post(
        "/api/v1/attempts",
        headers=headers_a2,
        json={"exam_code": "JFT", "mode": "section", "section": "grammar", "question_limit": 2},
    ).json()

    headers_b = _register_and_headers(client, "bob@manabi.jp", "Bob")
    assert client.get(f"/api/v1/attempts/{attempt_a['id']}", headers=headers_b).status_code == 403
    assert client.post(f"/api/v1/attempts/{attempt_a['id']}/submit", headers=headers_b).status_code == 403
    assert client.get("/api/v1/mistakes", headers=headers_b).json() == []
    assert client.get("/api/v1/progress/me", headers=headers_b).json()["progress"] == {}


def test_full_mock_lifecycle_hides_answers_saves_progress_and_tracks_mistakes(client: TestClient):
    headers = _register_and_headers(client, "mock@manabi.jp", "MockStudent")

    start = client.post(
        "/api/v1/attempts",
        headers=headers,
        json={"exam_code": "JFT", "mode": "section", "section": "grammar", "question_limit": 4},
    )
    assert start.status_code == 201
    attempt = start.json()
    assert len(attempt["questions"]) == 4

    for q in attempt["questions"]:
        for opt in q["options"]:
            assert "is_correct" not in opt
            assert "explanation" not in opt

    q0 = attempt["questions"][0]
    save0 = client.put(
        f"/api/v1/attempts/{attempt['id']}/answers/{q0['question_id']}",
        headers=headers,
        json={"selected_option_id": q0["options"][0]["id"], "marked_for_review": True, "time_spent_sec": 18},
    )
    assert save0.status_code == 200
    assert save0.json()["marked_for_review"] is True

    submit = client.post(
        f"/api/v1/attempts/{attempt['id']}/submit",
        headers=headers,
        json={"total_time_sec": 95},
    )
    assert submit.status_code == 200
    res = submit.json()
    assert res["raw_total"] == 4
    assert res["total_time_sec"] == 95
    assert res["questions"][0]["marked_for_review"] is True

    mistakes = client.get("/api/v1/mistakes?status=active", headers=headers).json()
    assert len(mistakes) >= (4 - res["raw_correct"])
    # Each wrong question on one mock submit is counted exactly once
    for m in mistakes:
        assert m["wrong_count"] == 1

    # Mock submit also updates StudentQuestionProgress & StudentDailyActivity atomically
    prog = client.get("/api/v1/progress/me", headers=headers).json()
    assert len(prog["progress"]) == 4
    assert sum(d["answered"] for d in prog["daily_activity"].values()) == 4


def test_pause_freezes_clock_and_resume_rearms_it_keeping_answers(client: TestClient):
    headers = _register_and_headers(client, "resume@manabi.jp", "ResumeStudent")

    start = client.post(
        "/api/v1/attempts",
        headers=headers,
        json={"exam_code": "JFT", "mode": "section", "section": "grammar", "question_limit": 4},
    )
    assert start.status_code == 201
    attempt = start.json()
    attempt_id = attempt["id"]
    assert attempt["is_paused"] is False

    # Student answers one question, then "accidentally leaves" (pause).
    q0 = attempt["questions"][0]
    client.put(
        f"/api/v1/attempts/{attempt_id}/answers/{q0['question_id']}",
        headers=headers,
        json={"selected_option_id": q0["options"][0]["id"], "marked_for_review": True, "time_spent_sec": 12},
    )

    paused = client.post(f"/api/v1/attempts/{attempt_id}/pause", headers=headers)
    assert paused.status_code == 200
    frozen = paused.json()
    assert frozen["is_paused"] is True
    frozen_remaining = frozen["remaining_sec"]
    assert frozen_remaining > 0

    # A second pause is idempotent — the frozen clock does not drift.
    paused_again = client.post(f"/api/v1/attempts/{attempt_id}/pause", headers=headers).json()
    assert paused_again["remaining_sec"] == frozen_remaining

    # The lobby history flags it resumable and carries the frozen clock.
    history = client.get("/api/v1/attempts", headers=headers).json()
    row = next(h for h in history if h["attempt_id"] == attempt_id)
    assert row["resumable"] is True
    assert row["status"] == "in_progress"
    assert row["remaining_sec"] == frozen_remaining

    # Resuming re-arms the clock (within ~frozen window) and keeps the saved answer/flag.
    resumed = client.post(f"/api/v1/attempts/{attempt_id}/resume", headers=headers)
    assert resumed.status_code == 200
    state = resumed.json()
    assert state["is_paused"] is False
    assert frozen_remaining - 5 <= state["remaining_sec"] <= frozen_remaining
    resumed_q0 = next(q for q in state["questions"] if q["question_id"] == q0["question_id"])
    assert resumed_q0["selected_option_id"] == q0["options"][0]["id"]
    assert resumed_q0["marked_for_review"] is True

    # A resumed attempt still grades normally.
    submit = client.post(
        f"/api/v1/attempts/{attempt_id}/submit",
        headers=headers,
        json={"total_time_sec": 40},
    )
    assert submit.status_code == 200
    assert submit.json()["raw_total"] == 4


def test_discard_abandons_attempt_and_blocks_resume(client: TestClient):
    headers = _register_and_headers(client, "discard@manabi.jp", "DiscardStudent")
    attempt = client.post(
        "/api/v1/attempts",
        headers=headers,
        json={"exam_code": "JFT", "mode": "section", "section": "grammar", "question_limit": 2},
    ).json()
    attempt_id = attempt["id"]

    assert client.post(f"/api/v1/attempts/{attempt_id}/abandon", headers=headers).status_code == 204

    history = client.get("/api/v1/attempts", headers=headers).json()
    row = next(h for h in history if h["attempt_id"] == attempt_id)
    assert row["status"] == "abandoned"
    assert row["resumable"] is False

    # Abandoned attempts can no longer be graded or resumed.
    assert client.post(f"/api/v1/attempts/{attempt_id}/submit", headers=headers).status_code == 409
    assert client.post(f"/api/v1/attempts/{attempt_id}/resume", headers=headers).status_code == 409


def test_jlpt_full_mock_checks_sectional_cutoff(client: TestClient):
    headers = _register_and_headers(client, "jlpt@manabi.jp", "JLPTStudent")
    start = client.post(
        "/api/v1/attempts",
        headers=headers,
        json={"exam_code": "N2", "mode": "full"},
    )
    assert start.status_code == 201
    attempt = start.json()
    assert len(attempt["questions"]) == 107
    assert sum(q["section"] == "listening" for q in attempt["questions"]) == 32

    submit = client.post(
        f"/api/v1/attempts/{attempt['id']}/submit",
        headers=headers,
        json={"total_time_sec": 600},
    )
    assert submit.status_code == 200
    res = submit.json()
    assert res["scoring_model"] == "jlpt_180"
    assert res["passed"] is False
    assert all(sec["section_passed"] is False for sec in res["section_scores"])
    assert [g["key"] for g in res["score_groups"]] == ["language", "reading", "listening"]
    assert res["max_score"] == 180


def test_mock_keeps_listening_choice_order_but_shuffles_other_sections(client: TestClient):
    headers = _register_and_headers(client, "listener@manabi.jp", "Listener")

    def orders(section: str) -> list[list[int]]:
        resp = client.post(
            "/api/v1/attempts",
            headers=headers,
            json={"exam_code": "N4", "mode": "section", "section": section},
        )
        assert resp.status_code == 201
        return [
            [int(o["id"].rsplit("::opt-", 1)[1]) for o in q["options"]]
            for q in resp.json()["questions"]
        ]

    # The audio reads listening choices out by number, so the screen must match it.
    listening = orders("listening")
    assert listening and all(order == sorted(order) for order in listening)
    assert any(order != sorted(order) for order in orders("grammar"))
