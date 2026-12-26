"""Every query is a round trip to a database that may be far away, so the calls a student
waits for must not quietly grow more of them."""
from __future__ import annotations

from contextlib import contextmanager

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import sessionmaker

import app.database as database
from app.database import Base
from app.services.seeder import bootstrap_database
from tests.test_mock_engine import TODAY, _register_and_headers, client  # noqa: F401  (fixture)


@contextmanager
def _count_queries():
    seen: list[str] = []

    def note(_conn, _cursor, statement, *_args):
        seen.append(statement)

    event.listen(Engine, "before_cursor_execute", note)
    try:
        yield seen
    finally:
        event.remove(Engine, "before_cursor_execute", note)


def test_grading_and_recording_an_answer_stay_cheap(client: TestClient):
    hdr = _register_and_headers(client, "trips@manabi.jp", "Trips")
    q = client.post(
        "/api/v1/practice/session", headers=hdr, json={"exam_code": "N2", "limit": 1}
    ).json()["questions"][0]
    option = f"{q['id']}::opt-0"

    with _count_queries() as seen:
        r = client.post(
            "/api/v1/practice/grade",
            headers={**hdr, "X-Practice-Token": q["grade_token"]},
            json={"question_id": q["id"], "selected_option_id": option},
        )
    assert r.status_code == 200
    assert len(seen) <= 3, seen  # who is asking, platform settings, the question

    with _count_queries() as seen:
        r = client.post(
            "/api/v1/progress/answer",
            headers=hdr,
            json={"question_id": q["id"], "selected_option_id": option, "date_key": TODAY},
        )
    assert r.status_code == 200
    assert len([s for s in seen if s.startswith("SELECT")]) <= 6, seen


def test_login_does_not_reload_what_it_just_saved(client: TestClient):
    _register_and_headers(client, "quick@manabi.jp", "Quick")
    with _count_queries() as seen:
        r = client.post(
            "/api/v1/auth/login", json={"email": "quick@manabi.jp", "password": "secret1234"}
        )
    assert r.status_code == 200
    assert len(seen) <= 2, seen  # find the student, save the session


def test_restart_does_not_look_up_each_question():
    engine = create_engine("sqlite://", future=True)
    Base.metadata.create_all(bind=engine)
    with sessionmaker(bind=engine, autoflush=False)() as db:
        bootstrap_database(db)
        db.execute(text("UPDATE questions SET audio_url = NULL WHERE id = 'N4-L17'"))
        db.commit()
    with sessionmaker(bind=engine, autoflush=False)() as db:
        with _count_queries() as seen:
            bootstrap_database(db)
        assert len(seen) < 20, len(seen)
        # Audio recorded after a question shipped is still attached.
        assert db.scalar(text("SELECT audio_url FROM questions WHERE id = 'N4-L17'"))


def test_only_idle_connections_are_tested_and_dead_ones_replaced(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'idle.db'}", future=True)
    database._check_idle_connections(engine)
    pings = []

    def ping(_dbapi_connection):
        pings.append(1)
        raise engine.dialect.dbapi.OperationalError("connection is gone")

    monkeypatch.setattr(engine.dialect, "do_ping", ping)

    def use() -> object:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
            return conn.connection.dbapi_connection

    first = use()
    assert use() is first and pings == []  # just used: trusted as is

    monkeypatch.setattr(database, "IDLE_CHECK_SEC", 0.0)
    replaced = use()
    assert replaced is not first and len(pings) == 1
