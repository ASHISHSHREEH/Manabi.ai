"""/progress/answer must grade on the server whenever the student picked an option."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from tests.test_mock_engine import _register_and_headers, client  # noqa: F401  (fixture)

TODAY = datetime.now(timezone.utc).date().isoformat()


def _options(client: TestClient) -> tuple[str, str, str]:
    """Return (correct_option_id, wrong_option_id) via a served practice question."""
    sess = client.post("/api/v1/practice/session", json={"exam_code": "N2", "section": "vocabulary", "limit": 1}).json()
    q = sess["questions"][0]
    grade = client.post(
        "/api/v1/practice/grade",
        json={"question_id": q["id"], "selected_option_id": None},
        headers={"X-Practice-Token": q["grade_token"]},
    ).json()
    right = next(o["id"] for o in grade["options"] if o["is_correct"])
    wrong = next(o["id"] for o in grade["options"] if not o["is_correct"])
    return q["id"], right, wrong


def test_server_ignores_client_is_correct_when_option_given(client: TestClient):
    hdr = _register_and_headers(client, "grader@manabi.jp", "Grader")
    qid, right, wrong = _options(client)

    # Lying: wrong option but claims correct -> recorded as wrong.
    r = client.post(
        "/api/v1/progress/answer",
        headers=hdr,
        json={"question_id": qid, "selected_option_id": wrong, "is_correct": True, "date_key": TODAY},
    )
    assert r.status_code == 200, r.text
    p = r.json()["progress"][qid]
    assert p["times_correct"] == 0 and p["last_correct"] is False
    assert r.json()["daily_activity"][TODAY]["correct"] == 0

    # Honest-but-modest: right option but claims wrong -> recorded as right.
    r = client.post(
        "/api/v1/progress/answer",
        headers=hdr,
        json={"question_id": qid, "selected_option_id": right, "is_correct": False, "date_key": TODAY},
    )
    p = r.json()["progress"][qid]
    assert p["times_seen"] == 2 and p["times_correct"] == 1 and p["last_correct"] is True


def test_option_from_another_question_is_rejected(client: TestClient):
    hdr = _register_and_headers(client, "mixer@manabi.jp", "Mixer")
    r = client.post(
        "/api/v1/progress/answer",
        headers=hdr,
        json={"question_id": "N2-001", "selected_option_id": "N2-002::opt-0", "date_key": TODAY},
    )
    assert r.status_code == 400


def test_self_rated_review_still_works_without_option(client: TestClient):
    hdr = _register_and_headers(client, "flash@manabi.jp", "Flash")
    r = client.post(
        "/api/v1/progress/answer",
        headers=hdr,
        json={"question_id": "N2-001", "is_correct": True, "date_key": TODAY},
    )
    assert r.status_code == 200
    assert r.json()["progress"]["N2-001"]["last_correct"] is True


def test_far_off_date_key_is_rejected(client: TestClient):
    hdr = _register_and_headers(client, "streak@manabi.jp", "Streak")
    far = (datetime.now(timezone.utc).date() - timedelta(days=30)).isoformat()
    r = client.post(
        "/api/v1/progress/answer",
        headers=hdr,
        json={"question_id": "N2-001", "is_correct": False, "date_key": far},
    )
    assert r.status_code == 422
    r = client.post(
        "/api/v1/progress/answer",
        headers=hdr,
        json={"question_id": "N2-001", "is_correct": False, "date_key": "2026-02-31"},
    )
    assert r.status_code == 422
