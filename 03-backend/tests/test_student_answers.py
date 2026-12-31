"""The admin view of what each student answered, chose and got wrong."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.models import (
    MistakeBank,
    Question,
    QuestionOption,
    StudentQuestionProgress,
    User,
)
from tests.test_admin import _admin_login, _student_token, env  # noqa: F401  (shared fixture)

TODAY = datetime.now(timezone.utc).date().isoformat()


def _setup(env, *names):  # noqa: F811
    client, Session = env
    students = {n: {"Authorization": f"Bearer {_student_token(client, f'{n}@manabi.jp')}"} for n in names}
    with Session() as db:
        ids = {n: db.scalar(select(User.id).where(User.email == f"{n}@manabi.jp")) for n in names}
        options: dict[str, tuple[str, list[str]]] = {}
        for q in db.scalars(select(Question).where(Question.exam_code == "N2").limit(6)):
            options[q.id] = (
                next(o.id for o in q.options if o.is_correct),
                [o.id for o in q.options if not o.is_correct],
            )
    admin = {"Authorization": f"Bearer {_admin_login(client, Session)[0]}"}
    return client, Session, students, ids, options, admin


def _answer(client, hdr, question_id, option=None, is_correct=False):
    body = {"question_id": question_id, "date_key": TODAY, "is_correct": is_correct}
    if option:
        body["selected_option_id"] = option
    assert client.post("/api/v1/progress/answer", headers=hdr, json=body).status_code == 200


def _page(client, admin, user_id, **params) -> dict:
    r = client.get(f"/api/v1/admin/users/{user_id}/answers", headers=admin, params=params)
    assert r.status_code == 200, r.text
    return r.json()


def test_practice_shows_the_wrong_choice_and_groups(env):  # noqa: F811
    client, _, students, ids, options, admin = _setup(env, "aya", "ben")
    q1, q2, q3, q4 = list(options)[:4]
    aya = students["aya"]
    _answer(client, aya, q1, options[q1][0])  # right
    _answer(client, aya, q2, options[q2][1][0])  # wrong, then another wrong choice
    _answer(client, aya, q2, options[q2][1][1])
    _answer(client, aya, q3, options[q3][1][0])  # wrong, then right
    _answer(client, aya, q3, options[q3][0])
    _answer(client, aya, q4)  # says "I didn't know it" without choosing
    _answer(client, students["ben"], q1, options[q1][1][0])

    page = _page(client, admin, ids["aya"])
    assert page["counts"] == {"all": 4, "answered": 4, "wrong": 3, "still_wrong": 2, "blank": 0}
    assert [a["question_id"] for a in page["answers"]] == [q4, q3, q2, q1]  # newest first
    by = {a["question_id"]: a for a in page["answers"]}
    assert {a["student_id"] for a in page["answers"]} == {ids["aya"]}  # never Ben's
    assert (by[q1]["wrong_choice"], by[q1]["wrong_option_id"]) == ("none", None)
    assert (by[q2]["wrong_choice"], by[q2]["wrong_option_id"]) == ("chosen", options[q2][1][1])
    assert (by[q2]["times_seen"], by[q2]["times_correct"], by[q2]["last_correct"]) == (2, 0, False)
    assert (by[q3]["wrong_choice"], by[q3]["wrong_option_id"]) == ("chosen", options[q3][1][0])
    assert (by[q3]["times_correct"], by[q3]["last_correct"]) == (1, True)
    assert by[q4]["wrong_choice"] == "unknown"
    assert [o["id"] for o in by[q1]["options"] if o["is_correct"]] == [options[q1][0]]

    assert [a["question_id"] for a in _page(client, admin, ids["aya"], group="wrong")["answers"]] == [q4, q3, q2]
    still = _page(client, admin, ids["aya"], group="still_wrong", limit=1, offset=1)
    assert ([a["question_id"] for a in still["answers"]], still["total"]) == ([q2], 2)
    assert _page(client, admin, ids["aya"], offset=99)["answers"] == []


def test_choices_that_were_never_saved_are_not_guessed(env):  # noqa: F811
    client, Session, students, ids, options, admin = _setup(env, "old")
    q1, q2 = list(options)[:2]
    _answer(client, students["old"], q1, options[q1][1][0])
    _answer(client, students["old"], q2, options[q2][1][0])
    with Session() as db:
        for m in db.scalars(select(MistakeBank).where(MistakeBank.user_id == ids["old"])):
            if m.question_id == q1:
                m.last_wrong_option_id = None  # as saved before this feature
            else:
                db.delete(db.get(QuestionOption, m.last_wrong_option_id))  # question was edited
        db.commit()
    page = _page(client, admin, ids["old"])
    assert [(a["wrong_choice"], a["wrong_option_id"]) for a in page["answers"]] == [("unknown", None)] * 2


def _mock(client, hdr, pick, count=4, submit=True):
    a = client.post(
        "/api/v1/attempts", headers=hdr,
        json={"exam_code": "JFT", "mode": "section", "section": "grammar", "question_limit": count},
    ).json()
    for i, q in enumerate(a["questions"]):
        option = pick(i, q)
        if option:
            client.put(
                f"/api/v1/attempts/{a['id']}/answers/{q['question_id']}", headers=hdr,
                json={"selected_option_id": option, "marked_for_review": False, "time_spent_sec": 3},
            )
    if submit:
        r = client.post(f"/api/v1/attempts/{a['id']}/submit", headers=hdr, json={"total_time_sec": 9})
        assert r.status_code == 200, r.text
    return a


def test_mock_answers_and_blanks(env):  # noqa: F811
    client, Session, students, ids, _, admin = _setup(env, "mia", "leo")

    def key(question_id, right):
        with Session() as db:
            return next(o.id for o in db.get(Question, question_id).options if o.is_correct is right)

    # Right, wrong, left blank.
    def pick(i, q):
        return [key(q["question_id"], True), key(q["question_id"], False), None][i]

    attempt = _mock(client, students["mia"], pick, count=3)
    right, wrong, blank = (q["question_id"] for q in attempt["questions"])
    by = {a["question_id"]: a for a in _page(client, admin, ids["mia"])["answers"]}
    assert by[right]["wrong_choice"] == "none"
    assert (by[wrong]["wrong_choice"], by[wrong]["wrong_option_id"]) == ("chosen", key(wrong, False))
    assert by[blank]["wrong_choice"] == "blank"
    page = _page(client, admin, ids["mia"], group="blank")
    assert page["counts"] == {"all": 3, "answered": 2, "wrong": 1, "still_wrong": 1, "blank": 1}
    assert [a["question_id"] for a in page["answers"]] == [blank]
    answered = _page(client, admin, ids["mia"], group="answered")
    assert {a["question_id"] for a in answered["answers"]} == {right, wrong}
    recent = client.get("/api/v1/admin/recent-answers", headers=admin).json()
    assert blank not in {a["question_id"] for a in recent}

    # A later practice mistake without a saved choice must not still say "left blank".
    _answer(client, students["mia"], blank)
    by = {a["question_id"]: a for a in _page(client, admin, ids["mia"])["answers"]}
    assert by[blank]["wrong_choice"] == "unknown"

    base = f"/api/v1/admin/users/{ids['mia']}"
    mocks = client.get(f"{base}/activity", headers=admin).json()["recent_mocks"]
    assert [m["id"] for m in mocks] == [attempt["id"]]
    result = client.get(f"{base}/mocks/{attempt['id']}", headers=admin).json()
    assert [(q["question_id"], q["is_correct"], q["selected_option_id"]) for q in result["questions"]] == [
        (right, True, key(right, True)), (wrong, False, key(wrong, False)), (blank, False, None),
    ]
    # Another student's id, an unknown mock, and a mock still running.
    assert client.get(f"/api/v1/admin/users/{ids['leo']}/mocks/{attempt['id']}", headers=admin).status_code == 404
    assert client.get(f"{base}/mocks/nope", headers=admin).status_code == 404
    running = _mock(client, students["leo"], lambda i, q: None, submit=False)
    assert client.get(f"/api/v1/admin/users/{ids['leo']}/mocks/{running['id']}", headers=admin).status_code == 409


def test_recent_answers_keep_room_for_everyone(env):  # noqa: F811
    client, Session, students, ids, options, admin = _setup(env, "one", "two")
    for q in list(options)[:2]:
        _answer(client, students["one"], q, options[q][0])
    for q in options:
        _answer(client, students["two"], q, options[q][1][0])
    rows = client.get("/api/v1/admin/recent-answers", headers=admin).json()
    assert [r["student_id"] for r in rows] == [ids["two"]] * 3 + [ids["one"]] * 2
    assert [r["question_id"] for r in rows[:3]] == list(options)[:2:-1]
    assert rows[0]["wrong_choice"] == "chosen"
    # A mock saves every answer at the same moment: still only three.
    with Session() as db:
        for p in db.scalars(select(StudentQuestionProgress).where(StudentQuestionProgress.user_id == ids["two"])):
            p.updated_at = datetime.now(timezone.utc) + timedelta(minutes=1)
        db.commit()
    rows = client.get("/api/v1/admin/recent-answers", headers=admin).json()
    assert len(rows) == 5
    assert client.get("/api/v1/admin/recent-answers?limit=2", headers=admin).json() == rows[:2]


def test_students_cannot_read_any_of_it(env):  # noqa: F811
    client, _, students, ids, _, admin = _setup(env, "sam")
    for path in ("students", "recent-answers", f"users/{ids['sam']}/answers", f"users/{ids['sam']}/mocks/x"):
        assert client.get(f"/api/v1/admin/{path}", headers=students["sam"]).status_code == 403, path
        assert client.get(f"/api/v1/admin/{path}").status_code == 401, path
    assert client.get("/api/v1/admin/users/nobody/answers", headers=admin).status_code == 404
    # A new student has an empty page, not an error.
    assert _page(client, admin, ids["sam"])["counts"] == {"all": 0, "answered": 0, "wrong": 0, "still_wrong": 0, "blank": 0}


def test_empty_mock_questions_are_not_wrong_answers(env):  # noqa: F811
    client, Session, students, ids, options, admin = _setup(env, "kei")
    with Session() as db:
        right = {q.id: next(o.id for o in q.options if o.is_correct) for q in db.scalars(select(Question))}
    # 5 right in a mock, 5 never reached.
    _mock(client, students["kei"], lambda i, q: right[q["question_id"]] if i < 5 else None, count=10)
    q1 = list(options)[0]
    _answer(client, students["kei"], q1, options[q1][1][0])  # one wrong answer in practice

    row = client.get("/api/v1/admin/students", headers=admin).json()["students"][0]
    assert (row["answered_7d"], row["accuracy_7d"]) == (6, 83.3)
    assert (row["weakest_section"], row["weakest_accuracy_pct"]) == ("grammar", 100.0)
    a = client.get(f"/api/v1/admin/users/{ids['kei']}/activity", headers=admin).json()
    assert (a["total_answered"], a["total_correct"], a["total_blank"], a["accuracy_pct"]) == (6, 5, 5, 83.3)
    assert sum(d["answered"] for d in a["activity_by_day"]) == 6
    assert {(s["exam_code"], s["attempts"], s["accuracy_pct"]) for s in a["sections"]} == {("JFT", 5, 100.0), ("N2", 1, 0.0)}

    # A mock handed in empty is not studying badly: no answers at all.
    _mock(client, students["kei"], lambda i, q: None, count=10)
    a = client.get(f"/api/v1/admin/users/{ids['kei']}/activity", headers=admin).json()
    assert (a["total_answered"], a["total_blank"]) == (6, 15)
    assert _page(client, admin, ids["kei"])["counts"]["still_wrong"] == 1


def test_every_page_gives_the_same_percentage(env):  # noqa: F811
    """One student with right, wrong and empty answers: the student pages and both analytics
    pages must agree, or an admin cannot trust any of them."""
    client, Session, students, ids, options, admin = _setup(env, "uma")
    with Session() as db:
        key = {q.id: {o.is_correct: o.id for o in q.options} for q in db.scalars(select(Question))}
    _mock(
        client, students["uma"],
        lambda i, q: key[q["question_id"]][i < 4] if i < 7 else None, count=10,  # 4 right, 3 wrong, 3 empty
    )
    q1, q2 = list(options)[:2]
    _answer(client, students["uma"], q1, options[q1][0])
    _answer(client, students["uma"], q2, options[q2][1][0])

    get = lambda path: client.get(f"/api/v1/admin/{path}", headers=admin).json()  # noqa: E731
    row = get("students")["students"][0]
    student = get(f"users/{ids['uma']}/activity?days=7")
    usage = get("analytics?days=7")
    learning = get("learning-analytics?days=7")
    assert (row["answered_7d"], row["accuracy_7d"]) == (9, 55.6)
    assert (student["total_answered"], student["total_blank"], student["accuracy_pct"]) == (9, 3, 55.6)
    assert (usage["questions_blank"], usage["accuracy_pct"]) == (3, 55.6)
    assert (learning["total_blank"], learning["overall_accuracy_pct"]) == (3, 55.6)
    assert {(s["exam_code"], s["attempts"], s["accuracy_pct"]) for s in student["sections"]} == {
        (s["exam_code"], s["answers"], s["accuracy_pct"]) for s in learning["sections"]
    }
