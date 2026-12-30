"""The two admin analytics pages, checked against figures worked out separately in plain
Python from a list of made-up study events."""
from __future__ import annotations

import random
from collections import defaultdict
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.models import (
    ExamAttempt,
    ExamResult,
    Question,
    StudentAnswer,
    StudentDailyActivity,
    StudentQuestionProgress,
    User,
)
from tests.test_admin import _admin_login, _student_token, env  # noqa: F401  (shared fixture)
from tests.test_round_trips import _count_queries

NOW = datetime.now(timezone.utc)
TODAY = NOW.date().isoformat()


def _admin(client, Session) -> dict:
    return {"Authorization": f"Bearer {_admin_login(client, Session)[0]}"}


def _usage(client, admin, days=30) -> dict:
    r = client.get(f"/api/v1/admin/analytics?days={days}", headers=admin)
    assert r.status_code == 200, r.text
    return r.json()


def _learning(client, admin, days=30) -> dict:
    r = client.get(f"/api/v1/admin/learning-analytics?days={days}", headers=admin)
    assert r.status_code == 200, r.text
    return r.json()


def _bank(Session, per_section=4) -> dict[str, tuple]:
    """question id -> (exam, section, right option id, a wrong option id)."""
    out, seen = {}, defaultdict(int)
    with Session() as db:
        for q in db.scalars(select(Question).order_by(Question.id)).unique():
            if seen[q.exam_code, q.section] < per_section:
                seen[q.exam_code, q.section] += 1
                out[q.id] = (
                    q.exam_code, q.section,
                    next(o.id for o in q.options if o.is_correct),
                    next(o.id for o in q.options if not o.is_correct),
                )
    return out


def simulate(Session, rng: random.Random, bank: dict, students: int, days_back: int):
    """Write rows the way the app does and return the raw events they stand for:
    (user, time, question, "right" | "wrong" | "blank"), and the mocks."""
    events, mocks = [], []
    users = {}
    with Session() as db:
        for i in range(students):
            role = "admin" if i % 9 == 8 else "student"
            joined = NOW - timedelta(days=rng.uniform(0, days_back))
            u = User(email=f"s{i}@sim.jp", display_name=f"S{i}", role=role, created_at=joined)
            db.add(u)
            db.flush()
            users[u.id] = (role, joined)
            if rng.random() < 0.2:
                continue  # signed up, never studied
            for _ in range(rng.randint(1, 6)):
                at = NOW - timedelta(days=rng.uniform(0, (NOW - joined).days or 0.01))
                if rng.random() < 0.6:
                    for q in rng.choices(list(bank), k=rng.randint(1, 8)):
                        events.append((u.id, at, q, rng.choice(["right", "wrong"])))
                    continue
                exam = rng.choice(["N4", "N3", "N2"])
                paper = [q for q in bank if bank[q][0] == exam]
                paper = rng.sample(paper, min(len(paper), 8))
                kind = rng.choice(["done", "done", "open", "gone", "paused"])
                mode = rng.choice(["full", "full", "section"])
                a = ExamAttempt(
                    user_id=u.id, exam_code=exam, mode=mode, duration_sec=3600,
                    started_at=at - timedelta(minutes=30), expires_at=at + timedelta(minutes=30),
                    status="submitted" if kind == "done" else "abandoned" if kind == "gone" else "in_progress",
                    submitted_at=at if kind == "done" else None,
                    paused_remaining_sec=600 if kind == "paused" else None,
                )
                db.add(a)
                db.flush()
                marks = []
                for q in paper:
                    mark = rng.choice(["right", "wrong", "blank"])
                    db.add(StudentAnswer(
                        attempt_id=a.id, question_id=q, is_correct=mark == "right",
                        selected_option_id={"right": bank[q][2], "wrong": bank[q][3], "blank": None}[mark],
                    ))
                    marks.append(mark)
                    if kind == "done":
                        events.append((u.id, at, q, mark))
                score = marks.count("right") * 10
                if kind == "done":
                    db.add(ExamResult(
                        attempt_id=a.id, raw_correct=marks.count("right"), raw_total=len(paper),
                        accuracy_pct=0, scaled_score=score, max_score=120, passed=score >= 40,
                        created_at=at,
                    ))
                mocks.append((u.id, exam, mode, kind, a.started_at, at, marks, score))
        events.sort(key=lambda e: e[1])
        day, prog = {}, {}
        for user, at, q, mark in events:
            key = at.date().isoformat()
            d = day.setdefault((user, key), [0, 0])
            d[0] += 1
            d[1] += mark == "right"
            p = prog.setdefault((user, q), [0, 0, None, None, None])
            p[0] += 1
            p[1] += mark == "right"
            p[2:] = [key, mark == "right", at]
        for (user, key), (n, c) in day.items():
            db.add(StudentDailyActivity(user_id=user, date_key=key, answered=n, correct=c))
        for (user, q), (n, c, key, ok, at) in prog.items():
            db.add(StudentQuestionProgress(
                user_id=user, question_id=q, times_seen=n, times_correct=c,
                last_seen=key, last_correct=ok, updated_at=at,
            ))
        db.commit()
    return users, events, mocks


def check(client, admin, bank, sim, days: int):
    """Every figure on both pages, recomputed from the raw events."""
    users, events, mocks = sim
    students = {u for u, (role, _) in users.items() if role == "student"}
    dates = [(NOW.date() - timedelta(days=i)).isoformat() for i in range(days * 2 - 1, -1, -1)]
    before, current = set(dates[:days]), set(dates[days:])

    def day(t):
        return t.date().isoformat()

    ev = [e for e in events if e[0] in students]
    now_ev = [e for e in ev if day(e[1]) in current]
    old_ev = [e for e in ev if day(e[1]) in before]
    count = lambda rows, mark: sum(1 for e in rows if e[3] == mark)  # noqa: E731
    pct = lambda a, b: round(a / b * 100, 1) if b else None  # noqa: E731
    right, wrong, blank = (count(now_ev, m) for m in ("right", "wrong", "blank"))

    u = _usage(client, admin, days)
    assert u["registered_students"] == len(students)
    joined = [day(users[s][1]) for s in students]
    assert u["new_registrations"] == sum(d in current for d in joined)
    assert u["previous_new_registrations"] == sum(d in before for d in joined)
    assert sum(d["count"] for d in u["registrations_by_day"]) == u["new_registrations"]
    assert u["active_students"] == len({e[0] for e in now_ev})
    assert u["previous_active_students"] == len({e[0] for e in old_ev})
    assert u["never_studied"] == len(students - {e[0] for e in ev})
    assert u["questions_answered"] == len(now_ev)
    assert u["previous_questions_answered"] == len(old_ev)
    assert (u["questions_correct"], u["questions_blank"]) == (right, blank)
    assert u["accuracy_pct"] == pct(right, right + wrong)
    for d in u["activity_by_day"]:
        on_day = [e for e in now_ev if day(e[1]) == d["date"]]
        assert (d["right"], d["wrong"], d["blank"]) == tuple(
            count(on_day, m) for m in ("right", "wrong", "blank")
        ), d
        assert d["students"] == len({e[0] for e in on_day})
    assert [d["date"] for d in u["activity_by_day"]] == dates[days:]
    studied_days = [len({day(e[1]) for e in now_ev if e[0] == s}) for s in students]
    assert [h["students"] for h in u["study_habits"]] == [
        studied_days.count(0), studied_days.count(1),
        sum(n in (2, 3) for n in studied_days), sum(n >= 4 for n in studied_days),
    ]

    started = [m for m in mocks if m[0] in students and day(m[4]) in current]
    done = [m for m in started if m[3] == "done"]
    is_open = [
        m for m in started
        if m[3] in ("open", "paused") and NOW - m[4] < timedelta(hours=24)
        and (m[3] == "paused" or m[4] + timedelta(minutes=60) > NOW)
    ]
    assert (u["mock_started"], u["mock_completed"]) == (len(started), len(done))
    assert u["completion_rate"] == pct(len(done), len(started) - len(is_open))
    for row in u["mocks_by_exam"]:
        mine = [m for m in started if m[1] == row["exam_code"]]
        assert row["started"] == len(mine)
        assert row["finished"] == sum(m in done for m in mine)
        assert row["still_open"] == sum(m in is_open for m in mine)
        assert row["started"] == row["finished"] + row["still_open"] + row["given_up"]

    # Latest answer per student and question; blank ones say nothing.
    latest = {(e[0], e[2]): (e[1], e[3]) for e in ev}
    latest = {k: m for k, (t, m) in latest.items() if day(t) in current and m != "blank"}
    for c in u["content_use"]:
        mine = [k for k in latest if bank[k[1]][:2] == (c["exam_code"], c["section"])]
        assert c["students"] == len({k[0] for k in mine})
        assert c["questions_tried"] == len({k[1] for k in mine})
        assert c["questions_tried"] <= c["questions"]

    lr = _learning(client, admin, days)
    assert (lr["total_answered"], lr["total_correct"], lr["total_blank"]) == (len(now_ev), right, blank)
    assert lr["overall_accuracy_pct"] == u["accuracy_pct"]
    assert lr["previous_accuracy_pct"] == pct(
        count(old_ev, "right"), count(old_ev, "right") + count(old_ev, "wrong")
    )
    want = defaultdict(lambda: [0, 0])
    by_q = defaultdict(lambda: [0, 0])
    for (_, q), mark in latest.items():
        for t in (want[bank[q][:2]], by_q[q]):
            t[0] += 1
            t[1] += mark == "right"
    assert {(s["exam_code"], s["section"]): [s["answers"], s["right"]] for s in lr["sections"]} == dict(want)
    judged = [s["accuracy_pct"] for s in lr["sections"] if s["enough_answers"]]
    assert judged == sorted(judged)
    assert [s["enough_answers"] for s in lr["sections"]] == sorted(
        (s["enough_answers"] for s in lr["sections"]), reverse=True
    )
    scores = []
    for m in lr["missed_questions"]:
        tried, ok = by_q[m["question_id"]]
        assert (m["students_tried"], m["students_missed"]) == (tried, tried - ok)
        assert m["students_missed"] > 0
        scores.append((tried - ok) ** 2 / tried)
    assert scores == sorted(scores, reverse=True)
    for exam in {bank[q][0] for q in by_q}:
        missed = sum(1 for q, (n, ok) in by_q.items() if bank[q][0] == exam and ok < n)
        assert sum(m["exam_code"] == exam for m in lr["missed_questions"]) == min(10, missed)

    handed = [m for m in mocks if m[0] in students and m[3] == "done" and day(m[5]) in current]
    full = [m for m in handed if m[2] == "full"]
    assert lr["section_mocks"] == len(handed) - len(full)
    assert (lr["mock_completed"], lr["mock_passed"]) == (len(full), sum(m[7] >= 40 for m in full))
    for row in lr["mocks_by_exam"]:
        mine = [m for m in full if m[1] == row["exam_code"]]
        assert (row["finished"], row["passed"]) == (len(mine), sum(m[7] >= 40 for m in mine))
        assert row["avg_score_pct"] == pytest.approx(sum(m[7] / 1.2 for m in mine) / len(mine), abs=0.06)
        assert row["questions"] == sum(len(m[6]) for m in mine)
        assert row["blank"] == sum(m[6].count("blank") for m in mine)


@pytest.mark.parametrize("seed", range(4))
def test_every_figure_matches_the_raw_events(env, seed):  # noqa: F811
    client, Session = env
    rng = random.Random(seed)
    bank = _bank(Session)
    sim = simulate(Session, rng, bank, students=2 if seed == 0 else 40, days_back=70)
    admin = _admin(client, Session)
    for days in (7, 30, 90):
        check(client, admin, bank, sim, days)


def test_nothing_to_measure_is_not_zero_percent(env):  # noqa: F811
    client, Session = env
    _student_token(client)
    admin = _admin(client, Session)
    u, lr = _usage(client, admin), _learning(client, admin)
    assert (u["registered_students"], u["never_studied"], u["active_students"]) == (1, 1, 0)
    assert u["accuracy_pct"] is u["completion_rate"] is None
    assert lr["overall_accuracy_pct"] is lr["overall_pass_rate_pct"] is lr["previous_accuracy_pct"] is None
    assert lr["sections"] == lr["missed_questions"] == lr["mocks_by_exam"] == []
    # The whole bank is listed as unused.
    assert sum(c["questions"] for c in u["content_use"]) > 1000
    assert all(c["students"] == 0 for c in u["content_use"])


def test_blank_mock_questions_through_the_real_exam(env):  # noqa: F811
    """A student answers 2 questions of a mock and hands it in: the rest are blank, not wrong."""
    client, Session = env
    student = {"Authorization": f"Bearer {_student_token(client)}"}
    started = client.post("/api/v1/attempts", headers=student, json={"exam_code": "N4", "mode": "full"})
    assert started.status_code in (200, 201), started.text
    paper = started.json()
    attempt = paper["id"]
    ids = [q["question_id"] for q in paper["questions"]]
    with Session() as db:
        options = {
            q.id: (
                next(o.id for o in q.options if o.is_correct),
                next(o.id for o in q.options if not o.is_correct),
            )
            for q in db.scalars(select(Question).where(Question.id.in_(ids))).unique()
        }
    for qid, pick in ((ids[0], options[ids[0]][0]), (ids[1], options[ids[1]][1])):
        r = client.put(
            f"/api/v1/attempts/{attempt}/answers/{qid}", headers=student,
            json={"selected_option_id": pick},
        )
        assert r.status_code == 200, r.text
    admin = _admin(client, Session)
    row = _usage(client, admin)["mocks_by_exam"][0]
    assert (row["started"], row["still_open"], row["given_up"]) == (1, 1, 0)
    assert _usage(client, admin)["completion_rate"] is None

    assert client.post(f"/api/v1/attempts/{attempt}/submit", headers=student, json={}).status_code == 200
    u, lr = _usage(client, admin), _learning(client, admin)
    assert (u["questions_answered"], u["questions_correct"], u["questions_blank"]) == (len(ids), 1, len(ids) - 2)
    assert u["accuracy_pct"] == lr["overall_accuracy_pct"] == 50.0
    assert u["completion_rate"] == 100.0
    assert sum(s["answers"] for s in lr["sections"]) == 2
    assert [m["question_id"] for m in lr["missed_questions"]] == [ids[1]]
    assert lr["mocks_by_exam"][0]["blank"] == len(ids) - 2

    # Practising the missed question and getting it right takes it off the list.
    r = client.post(
        "/api/v1/progress/answer", headers=student,
        json={"question_id": ids[1], "selected_option_id": options[ids[1]][0], "date_key": TODAY},
    )
    assert r.status_code == 200, r.text
    lr = _learning(client, admin)
    assert lr["missed_questions"] == []
    assert lr["overall_accuracy_pct"] == 66.7
    # A question left blank in the mock counts once it is really answered.
    client.post(
        "/api/v1/progress/answer", headers=student,
        json={"question_id": ids[2], "selected_option_id": options[ids[2]][1], "date_key": TODAY},
    )
    assert [m["question_id"] for m in _learning(client, admin)["missed_questions"]] == [ids[2]]


def test_question_detail_counts_picks_and_doubts_the_key(env):  # noqa: F811
    client, Session = env
    qid, (exam, _, right, wrong) = next(iter(_bank(Session).items()))

    def sit(n, option, role="student", days_ago=1):
        with Session() as db:
            for i in range(n):
                u = User(email=f"{role}{option}{days_ago}{i}@sim.jp", display_name="S", role=role)
                db.add(u)
                db.flush()
                at = NOW - timedelta(days=days_ago)
                a = ExamAttempt(
                    user_id=u.id, exam_code=exam, status="submitted", duration_sec=60,
                    started_at=at, expires_at=at, submitted_at=at,
                )
                db.add(a)
                db.flush()
                db.add(StudentAnswer(attempt_id=a.id, question_id=qid, selected_option_id=option, is_correct=option == right))
            db.commit()

    admin = _admin(client, Session)
    url = f"/api/v1/admin/learning-analytics/questions/{qid}?days=7"
    sit(2, wrong)
    sit(1, None)
    sit(4, wrong, role="admin")
    sit(5, wrong, days_ago=20)
    d = client.get(url, headers=admin).json()
    assert (d["mock_answers"], d["mock_blank"], d["doubt_key"]) == (2, 1, False)
    assert sum(o["is_correct"] for o in d["options"]) == 1
    sit(1, wrong, days_ago=2)
    assert client.get(url, headers=admin).json()["doubt_key"] is True
    sit(3, right)
    assert client.get(url, headers=admin).json()["doubt_key"] is False

    assert client.get("/api/v1/admin/learning-analytics/questions/nope", headers=admin).status_code == 404
    client.cookies.clear()
    assert client.get(url).status_code == 401
    student = {"Authorization": f"Bearer {_student_token(client)}"}
    assert client.get(url, headers=student).status_code == 403


def test_more_students_do_not_mean_more_queries(env):  # noqa: F811
    client, Session = env
    admin = _admin(client, Session)
    simulate(Session, random.Random(1), _bank(Session), students=60, days_back=30)
    for page in ("analytics", "learning-analytics"):
        with _count_queries() as seen:
            client.get(f"/api/v1/admin/{page}?days=30", headers=admin)
        assert len(seen) <= 8, seen
