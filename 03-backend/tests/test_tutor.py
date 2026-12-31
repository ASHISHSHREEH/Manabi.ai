"""Ask Manabi AI, against a fake Gemini. No test here reaches the real one."""
from __future__ import annotations

import asyncio
import json
import time
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from sqlalchemy import select, text

from app import config
from app.models import AppLog, PlatformFlag, Question, TutorExplanation, TutorRequest, User
from app.services import gemini
from app.services.load_gate import MAX_ACTIVE_REQUESTS, LoadGateMiddleware
from tests.test_admin import _student_token, env  # noqa: F401  (shared fixture)

GOOD = {"your_choice": "Not here.", "correct_choice": "It fits.", "remember": "Look twice.", "doubt": ""}


def _ok(answer=GOOD, *, finish="STOP", tokens=(1000, 300, 500)):
    return httpx.Response(200, json={
        "candidates": [{
            "finishReason": finish,
            "content": {"parts": [
                {"text": "secret thinking", "thought": True},
                {"text": answer if isinstance(answer, str) else json.dumps(answer)},
            ]},
        }],
        "usageMetadata": dict(zip(
            ("promptTokenCount", "candidatesTokenCount", "thoughtsTokenCount"), tokens)),
    })


class FakeGemini:
    def __init__(self):
        self.calls: list[tuple[str, dict, httpx.Headers, str]] = []
        self.answers: dict[str, object] = {}

    async def __call__(self, request: httpx.Request) -> httpx.Response:
        model = request.url.path.rsplit("/", 1)[1].split(":")[0]
        self.calls.append((model, json.loads(request.content), request.headers, str(request.url)))
        answer = self.answers.get(model, _ok)
        if isinstance(answer, Exception):
            raise answer
        result = answer()
        return await result if asyncio.iscoroutine(result) else result

    def models(self):
        return [c[0] for c in self.calls]


@pytest.fixture()
def ai(monkeypatch):
    fake = FakeGemini()
    monkeypatch.setattr(config, "GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(config, "TUTOR_MODELS", ["gemini-3.8-flash", "gemini-3.5-flash-lite"])
    monkeypatch.setattr(
        gemini, "new_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(fake))
    )
    gemini._paused_until.clear()
    gemini._slow_until.clear()
    yield fake
    gemini._paused_until.clear()
    gemini._slow_until.clear()


def _finished_mock(env, email="aya@manabi.jp", *, submit=True):  # noqa: F811
    """A student who answered: 1st question wrong, 2nd right, the rest blank."""
    client, Session = env
    hdr = {"Authorization": f"Bearer {_student_token(client, email)}"}
    r = client.post("/api/v1/attempts", headers=hdr,
                    json={"exam_code": "N2", "mode": "section", "section": "grammar", "question_limit": 5})
    assert r.status_code in (200, 201), r.text
    state = r.json()
    ids = [q["question_id"] for q in state["questions"]]
    with Session() as db:
        for qid, right in ((ids[0], False), (ids[1], True)):
            q = db.get(Question, qid)
            opt = next(o for o in q.options if o.is_correct is right)
            assert client.put(f"/api/v1/attempts/{state['id']}/answers/{qid}", headers=hdr,
                              json={"selected_option_id": opt.id}).status_code == 200
    if submit:
        assert client.post(f"/api/v1/attempts/{state['id']}/submit", headers=hdr,
                           json={"total_time_sec": 60}).status_code == 200
    return hdr, state["id"], ids


def _ask(client, hdr, attempt, qid, **extra):
    return client.post("/api/v1/tutor/explain", headers=hdr,
                       json={"attempt_id": attempt, "question_id": qid, **extra})


def _rows(Session, model):
    with Session() as db:
        return list(db.scalars(select(model)))


def test_explains_the_choice_the_student_really_made(env, ai):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    r = _ask(client, hdr, attempt, ids[0], language="ne")
    assert r.status_code == 200, r.text
    assert r.json() == {"your_choice": "Not here.", "correct_choice": "It fits.",
                        "remember": "Look twice.", "needs_check": False}
    [(model, body, headers, url)] = ai.calls
    assert model == "gemini-3.8-flash"
    assert headers["x-goog-api-key"] == "test-key" and "test-key" not in url
    assert "Nepali" in body["systemInstruction"]["parts"][0]["text"]
    told = json.loads(body["contents"][0]["parts"][0]["text"])
    with Session() as db:
        q = db.get(Question, ids[0])
        assert told["question"] == q.prompt
        assert [c["text"] for c in told["choices"]] == [o.text for o in q.options]
        assert [c["correct"] for c in told["choices"]] == [o.is_correct for o in q.options]
        assert told["student_chose"] == next(o.text for o in q.options if not o.is_correct)
    assert told["student_was_correct"] is False
    # Nothing about the student leaves the server.
    assert "aya" not in json.dumps(body).lower()

    _ask(client, hdr, attempt, ids[1])
    _ask(client, hdr, attempt, ids[2])
    right, blank = (json.loads(c[1]["contents"][0]["parts"][0]["text"]) for c in ai.calls[1:])
    assert right["student_was_correct"] is True
    assert (blank["student_chose"], blank["student_was_correct"]) == (None, False)


def test_real_cost_is_recorded(env, ai):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    _ask(client, hdr, attempt, ids[0])
    [row] = _rows(Session, TutorRequest)
    assert (row.status, row.input_tokens, row.output_tokens) == ("done", 1000, 800)
    assert row.cost_usd == pytest.approx(0.0075)


def test_answers_are_never_given_away(env, ai):  # noqa: F811
    client, _ = env
    hdr, attempt, ids = _finished_mock(env, submit=False)
    assert _ask(client, hdr, attempt, ids[0]).status_code == 409
    client.post(f"/api/v1/attempts/{attempt}/abandon", headers=hdr)
    assert _ask(client, hdr, attempt, ids[0]).status_code == 409
    done, finished, seen = _finished_mock(env, "ben@manabi.jp")
    assert _ask(client, hdr, finished, seen[0]).status_code == 404  # someone else's exam
    with env[1]() as db:
        other = db.scalar(select(Question.id).where(Question.id.not_in(seen)))
    assert _ask(client, done, finished, other).status_code == 404  # not in this exam
    client.cookies.clear()
    assert _ask(client, {}, finished, seen[0]).status_code == 401
    assert ai.calls == []


def test_saved_explanations_are_free_until_something_changes(env, ai):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    first = _ask(client, hdr, attempt, ids[0]).json()
    ai.answers["gemini-3.8-flash"] = lambda: _ok({**GOOD, "remember": "New."})
    assert _ask(client, hdr, attempt, ids[0]).json() == first
    assert len(ai.calls) == 1 and len(_rows(Session, TutorRequest)) == 1

    assert _ask(client, hdr, attempt, ids[0], language="ja").json()["remember"] == "New."
    with Session() as db:
        db.get(Question, ids[0]).explanation = "Corrected by the teacher."
        db.commit()
    assert _ask(client, hdr, attempt, ids[0]).json()["remember"] == "New."
    assert len(ai.calls) == 3


def test_daily_limit_counts_only_new_answers_that_worked(env, ai, monkeypatch):  # noqa: F811
    client, Session = env
    monkeypatch.setattr(config, "TUTOR_DAILY_PER_STUDENT", 2)
    hdr, attempt, ids = _finished_mock(env)
    ai.answers = {m: lambda: httpx.Response(400) for m in config.TUTOR_MODELS}
    assert _ask(client, hdr, attempt, ids[0]).status_code == 503
    ai.answers = {}
    assert _ask(client, hdr, attempt, ids[0]).status_code == 200
    assert _ask(client, hdr, attempt, ids[1]).status_code == 200
    r = _ask(client, hdr, attempt, ids[2])
    assert r.status_code == 429 and "2 new AI explanations" in r.json()["detail"]
    assert _ask(client, hdr, attempt, ids[1]).status_code == 200  # saved: still free
    hdr2, attempt2, ids2 = _finished_mock(env, "ben@manabi.jp")
    assert _ask(client, hdr2, attempt2, ids2[2]).status_code == 200
    with Session() as db:
        for row in db.scalars(select(TutorRequest)):
            row.created_at -= timedelta(days=1, minutes=1)
        db.commit()
    assert _ask(client, hdr, attempt, ids[2]).status_code == 200


def test_monthly_budget_stops_new_answers_only(env, ai, monkeypatch):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    _ask(client, hdr, attempt, ids[0])
    with Session() as db:
        db.add(TutorRequest(question_id="x", status="done", cost_usd=4.99))
        db.commit()
    r = _ask(client, hdr, attempt, ids[1])
    assert r.status_code == 503 and "this month" in r.json()["detail"]
    assert len(ai.calls) == 1
    assert _ask(client, hdr, attempt, ids[0]).status_code == 200
    with Session() as db:  # last month's spending does not count
        big = db.scalar(select(TutorRequest).where(TutorRequest.question_id == "x"))
        big.created_at = datetime.now(timezone.utc).replace(day=1, hour=0, minute=0) - timedelta(hours=1)
        db.commit()
    assert _ask(client, hdr, attempt, ids[1]).status_code == 200


def _limit(period, delay="20s"):
    return lambda: httpx.Response(429, json={"error": {"status": "RESOURCE_EXHAUSTED", "details": [
        {"@type": "type.googleapis.com/google.rpc.QuotaFailure", "violations": [
            {"quotaId": f"GenerateRequestsPer{period}PerProjectPerModel-FreeTier"}]},
        {"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": delay},
    ]}})


@pytest.fixture()
def clock(monkeypatch):
    """Time that only moves when the code waits."""
    class Clock:
        now = 1000.0

        def monotonic(self):
            return self.now

        async def sleep(self, seconds):
            self.now += seconds

        def __getattr__(self, name):
            return getattr(asyncio, name)

    c = Clock()
    monkeypatch.setattr(gemini, "time", c)
    monkeypatch.setattr(gemini, "asyncio", c)
    return c


FLASH, LITE = "gemini-3.8-flash", "gemini-3.5-flash-lite"


def test_second_model_takes_over_when_the_first_runs_out(env, ai, clock):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    ai.answers[FLASH] = _limit("Day")
    assert _ask(client, hdr, attempt, ids[0]).status_code == 200
    clock.now += 600
    assert _ask(client, hdr, attempt, ids[1]).status_code == 200
    # The used-up model is not asked again soon, although Google says "retry in 20s".
    assert ai.models() == [FLASH, LITE, LITE]
    assert {r.model for r in _rows(Session, TutorExplanation)} == {LITE}
    assert _rows(Session, TutorRequest)[0].cost_usd == pytest.approx(0.0023)

    ai.answers[LITE] = _limit("Day")
    before = clock.now
    r = _ask(client, hdr, attempt, ids[2])
    assert r.status_code == 503 and "for today" in r.json()["detail"]
    assert clock.now == before  # waiting would not help
    clock.now += 3601
    ai.answers = {}
    assert _ask(client, hdr, attempt, ids[2]).status_code == 200
    assert ai.models()[-1] == FLASH


@pytest.mark.parametrize("limit, wait", [
    (_limit("Minute"), 20.5),
    (lambda: httpx.Response(429, json={}), 30),
    (lambda: httpx.Response(429, text="<html>"), 30),
    (_limit("Minute", "soon"), 30),
])
def test_waits_in_line_for_the_minute_limit(env, ai, clock, limit, wait):  # noqa: F811
    client, _ = env
    hdr, attempt, ids = _finished_mock(env)
    start = clock.now
    flash, lite = iter([limit(), _ok()]), iter([limit()])
    ai.answers = {FLASH: lambda: next(flash), LITE: lambda: next(lite)}
    assert _ask(client, hdr, attempt, ids[0]).status_code == 200
    assert ai.models() == [FLASH, LITE, FLASH]
    assert clock.now - start == pytest.approx(wait)


def test_gives_up_waiting_with_a_clear_message(env, ai, clock):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    start = clock.now
    ai.answers = {FLASH: _limit("Day"), LITE: _limit("Minute")}
    r = _ask(client, hdr, attempt, ids[0])
    assert r.status_code == 503 and "in a minute" in r.json()["detail"]
    assert ai.models() == [FLASH, LITE, LITE, LITE, LITE] and clock.now - start < 65
    assert [x.status for x in _rows(Session, TutorRequest)] == ["failed"]

    # A model that failed for another reason is not paid for again while waiting.
    gemini._paused_until.clear()
    ai.calls.clear()
    ai.answers = {FLASH: lambda: _ok("not json"), LITE: _limit("Minute")}
    assert _ask(client, hdr, attempt, ids[0]).status_code == 503
    assert ai.models().count(FLASH) == 1


def _slow(seconds, answer=_ok):
    async def reply():
        await asyncio.sleep(seconds)
        return answer()
    return reply


def test_a_slow_model_does_not_keep_the_student_waiting(env, ai, monkeypatch):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    monkeypatch.setattr(gemini, "_SLOW_AFTER_SEC", 0.1)
    ai.answers[FLASH] = _slow(30)
    start = time.monotonic()
    assert _ask(client, hdr, attempt, ids[0]).status_code == 200
    assert time.monotonic() - start < 3
    assert ai.models() == [FLASH, LITE]
    assert _rows(Session, TutorExplanation)[0].model == LITE
    # Google may bill the request that was dropped, so it counts as money.
    assert _rows(Session, TutorRequest)[0].cost_usd == pytest.approx(0.0075 + 0.0023)
    assert "no answer after" in _rows(Session, AppLog)[0].message

    # For a while the slow model is asked last, and not at all when the other one is quick.
    _ask(client, hdr, attempt, ids[1])
    assert ai.models()[2:] == [LITE]
    gemini._slow_until[FLASH] = 0
    ai.answers = {}
    _ask(client, hdr, attempt, ids[2])
    assert ai.models()[3:] == [FLASH]


@pytest.mark.parametrize("second", [
    _slow(30), lambda: httpx.Response(503), _limit("Minute"), _limit("Day"), lambda: _ok("junk"),
])
def test_a_slow_answer_is_still_used_when_nothing_better_comes(env, ai, monkeypatch, second):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    monkeypatch.setattr(gemini, "_SLOW_AFTER_SEC", 0.1)
    ai.answers = {FLASH: _slow(0.4), LITE: second}
    assert _ask(client, hdr, attempt, ids[0]).status_code == 200
    assert ai.models() == [FLASH, LITE]
    assert _rows(Session, TutorExplanation)[0].model == FLASH


def test_a_failing_model_is_asked_last_next_time(env, ai):  # noqa: F811
    client, _ = env
    hdr, attempt, ids = _finished_mock(env)
    ai.answers[FLASH] = lambda: httpx.Response(503)
    _ask(client, hdr, attempt, ids[0])
    _ask(client, hdr, attempt, ids[1])
    assert ai.models() == [FLASH, LITE, LITE]


def _overloaded():
    return httpx.Response(503, json={"error": {"status": "UNAVAILABLE"}})


def _busy_until(clock, end, answer=_overloaded):
    def reply():
        if clock.now >= end:
            return _ok()
        if isinstance(answer, Exception):
            raise answer
        return answer()
    return reply


@pytest.mark.parametrize("answer", [
    _overloaded, lambda: httpx.Response(500), lambda: httpx.Response(504, text="<html>"),
    httpx.ConnectError("down"),
])
def test_asks_again_when_google_is_overloaded(env, ai, clock, answer):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    start = clock.now
    ai.answers = {m: _busy_until(clock, start + 5, answer) for m in config.TUTOR_MODELS}
    assert _ask(client, hdr, attempt, ids[0]).status_code == 200
    assert clock.now - start == pytest.approx(6)  # waits of 2 and 4 seconds
    assert ai.models() == [FLASH, LITE, FLASH, LITE, FLASH]
    assert [x.status for x in _rows(Session, TutorRequest)] == ["done"]
    [log] = _rows(Session, AppLog)
    assert log.message.count(FLASH) == 2 and log.message.count(LITE) == 1  # not once per try


def test_overloaded_for_long_says_it_is_not_a_limit(env, ai, clock):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    start = clock.now
    ai.answers = {FLASH: _overloaded, LITE: _overloaded}
    r = _ask(client, hdr, attempt, ids[0])
    assert r.status_code == 503 and "not reached a limit" in r.json()["detail"]
    assert clock.now - start == pytest.approx(30)
    assert ai.models().count(FLASH) == ai.models().count(LITE) == 5
    [row] = _rows(Session, TutorRequest)
    assert (row.status, row.cost_usd) == ("failed", 0)
    assert "503 UNAVAILABLE" in _rows(Session, AppLog)[0].message
    # The next question starts with fresh tries.
    ai.answers = {}
    assert _ask(client, hdr, attempt, ids[0]).status_code == 200


@pytest.mark.parametrize("limit, message, lite_calls", [
    ("Day", "not reached a limit", 1), ("Minute", "in a minute", 4),
])
def test_one_model_overloaded_and_one_over_its_limit(  # noqa: F811
    env, ai, clock, limit, message, lite_calls  # noqa: F811
):
    client, _ = env
    hdr, attempt, ids = _finished_mock(env)
    ai.answers = {FLASH: _overloaded, LITE: _limit(limit)}
    r = _ask(client, hdr, attempt, ids[0])
    assert r.status_code == 503 and message in r.json()["detail"]
    assert ai.models().count(FLASH) == 5 and ai.models().count(LITE) == lite_calls

    # The day runs out while waiting for an overloaded model: now it is a limit.
    gemini._paused_until.clear()
    flash = iter([_overloaded()])
    ai.answers = {FLASH: lambda: next(flash, None) or _limit("Day")(), LITE: _limit("Day")}
    r = _ask(client, hdr, attempt, ids[0])
    assert r.status_code == 503 and "for today" in r.json()["detail"]


def _no_credit():
    return httpx.Response(402, json={"error": {
        "code": 402, "status": "RESOURCE_EXHAUSTED",
        "message": "Your prepayment credits are depleted. Key: test-key."}})


def test_empty_credit_stops_at_once_and_tells_the_admin(env, ai, clock):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    start = clock.now
    ai.answers = {FLASH: _no_credit, LITE: _no_credit}
    r = _ask(client, hdr, attempt, ids[0])
    assert r.status_code == 503 and "on our side" in r.json()["detail"]
    assert "credit" not in r.json()["detail"]  # students need not know about our bill
    assert clock.now == start and ai.models() == [FLASH]
    [row] = _rows(Session, TutorRequest)
    assert (row.status, row.cost_usd) == ("failed", 0)
    log = _rows(Session, AppLog)[0].message
    assert "prepaid credit" in log and "credits are depleted" in log and "test-key" not in log
    # Works, with the better model, as soon as there is credit again.
    ai.answers = {}
    assert _ask(client, hdr, attempt, ids[0]).status_code == 200
    assert ai.models() == [FLASH, FLASH]


def test_credit_that_runs_out_midway(env, ai, monkeypatch):  # noqa: F811
    client, _ = env
    hdr, attempt, ids = _finished_mock(env)
    monkeypatch.setattr(gemini, "_SLOW_AFTER_SEC", 0.1)
    # The slow answer was started before the credit ran out, so it still counts.
    ai.answers = {FLASH: _slow(0.4), LITE: _no_credit}
    assert _ask(client, hdr, attempt, ids[0]).status_code == 200
    gemini._slow_until.clear()
    # Runs out while waiting for an overloaded model: no more tries.
    monkeypatch.setattr(gemini, "_BUSY_WAITS_SEC", (0.1, 0.1))
    ai.calls.clear()
    flash = iter([_overloaded()])
    ai.answers = {FLASH: lambda: next(flash, None) or _no_credit(), LITE: _overloaded}
    r = _ask(client, hdr, attempt, ids[1])
    assert r.status_code == 503 and "on our side" in r.json()["detail"]
    assert ai.models() == [FLASH, LITE, FLASH]


@pytest.mark.parametrize("bad", [
    lambda: httpx.Response(400, text="oops"),
    lambda: httpx.Response(200, text="<html>"),
    lambda: httpx.Response(200, json=[1]),
    lambda: httpx.Response(200, json={"promptFeedback": {"blockReason": "SAFETY"}}),
    lambda: httpx.Response(200, json={"candidates": [{"finishReason": "STOP"}]}),
    lambda: _ok(finish="MAX_TOKENS"),
    lambda: _ok("not json"),
    lambda: _ok({"your_choice": "only this"}),
    lambda: _ok({**GOOD, "correct_choice": "   "}),
    httpx.ReadTimeout("slow"),
])
def test_bad_answers_are_never_shown_or_saved(env, ai, bad):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    ai.answers = {m: bad for m in config.TUTOR_MODELS}
    r = _ask(client, hdr, attempt, ids[0])
    assert r.status_code == 503 and "try again" in r.json()["detail"]
    assert ai.models() == config.TUTOR_MODELS
    assert _rows(Session, TutorExplanation) == []
    assert [x.status for x in _rows(Session, TutorRequest)] == ["failed"]
    logs = [x.message for x in _rows(Session, AppLog) if "Ask Manabi AI" in x.message]
    assert logs and "test-key" not in logs[0]
    ai.answers = {}
    assert _ask(client, hdr, attempt, ids[0]).status_code == 200


def test_unusable_answers_still_count_as_money(env, ai):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    ai.answers["gemini-3.8-flash"] = lambda: _ok("not json")
    assert _ask(client, hdr, attempt, ids[0]).status_code == 200
    assert _rows(Session, TutorRequest)[0].cost_usd == pytest.approx(0.0075 + 0.0023)


def test_doubt_about_a_question_reaches_the_admin(env, ai):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    ai.answers["gemini-3.8-flash"] = lambda: _ok({**GOOD, "doubt": "Both fit."})
    r = _ask(client, hdr, attempt, ids[0])
    assert r.json()["needs_check"] is True and "Both fit" not in r.text
    assert [x.message for x in _rows(Session, AppLog)] == [
        f"Ask Manabi AI doubts question {ids[0]}: Both fit."]
    assert _ask(client, hdr, attempt, ids[0]).json()["needs_check"] is True


def test_off_without_a_key_or_when_switched_off(env, ai, monkeypatch):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    shown = lambda: client.get("/api/v1/content/config").json()["features"]["ai_tutor"]  # noqa: E731
    assert shown() is True
    with Session() as db:
        db.get(PlatformFlag, "feature.ai_tutor").enabled = False
        db.commit()
    assert shown() is False and _ask(client, hdr, attempt, ids[0]).status_code == 503
    with Session() as db:
        db.get(PlatformFlag, "feature.ai_tutor").enabled = True
        db.commit()
    monkeypatch.setattr(config, "GEMINI_API_KEY", "")
    assert shown() is False and _ask(client, hdr, attempt, ids[0]).status_code == 503
    assert ai.calls == []


def test_deleting_a_student_keeps_the_spending(env, ai):  # noqa: F811
    client, Session = env
    hdr, attempt, ids = _finished_mock(env)
    _ask(client, hdr, attempt, ids[0])
    with Session() as db:
        db.execute(text("PRAGMA foreign_keys=ON"))  # as in the app; the test database skips it
        db.delete(db.scalar(select(User).where(User.email == "aya@manabi.jp")))
        db.commit()
    [row] = _rows(Session, TutorRequest)
    assert row.user_id is None and row.cost_usd > 0


def test_slow_ai_does_not_hold_up_the_rest(monkeypatch):
    """More students waiting for the AI than the gate has places: others still get through."""
    async def run():
        ai_running, release = 0, asyncio.Event()

        async def app(scope, receive, send):
            nonlocal ai_running
            if scope["path"] != "/ai":
                return
            slot = scope["load_gate_slot"]
            slot.give_back()
            ai_running += 1
            try:
                await release.wait()
            finally:
                await slot.take()

        gate = LoadGateMiddleware(app)
        waiting = [asyncio.create_task(gate({"type": "http", "path": "/ai"}, None, None))
                   for _ in range(MAX_ACTIVE_REQUESTS * 4)]
        while ai_running < len(waiting):
            await asyncio.sleep(0)
        await asyncio.wait_for(gate({"type": "http", "path": "/other"}, None, None), 1)
        release.set()
        await asyncio.gather(*waiting)
        # Every place came back exactly once, whichever way a request ended.
        assert gate._requests._value == MAX_ACTIVE_REQUESTS

        async def broken(scope, receive, send):
            scope["load_gate_slot"].give_back()
            raise RuntimeError

        gate = LoadGateMiddleware(broken)
        with pytest.raises(RuntimeError):
            await gate({"type": "http", "path": "/x"}, None, None)
        assert gate._requests._value == MAX_ACTIVE_REQUESTS

    asyncio.run(run())
