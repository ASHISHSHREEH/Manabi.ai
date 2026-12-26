import time
from collections.abc import Generator

from fastapi import Depends
from sqlalchemy import create_engine, event
from sqlalchemy.exc import DisconnectionError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import DATABASE_URL


# A connection used this recently is trusted without asking the database first.
IDLE_CHECK_SEC = 30.0

# 5 are kept open, the rest only while busy. services/load_gate.py relies on this number.
POOL_SIZE = 5
MAX_DB_CONNECTIONS = 15


def _check_idle_connections(engine) -> None:
    """Like pool_pre_ping, but only for connections that sat idle. Neon drops connections
    when it goes to sleep, so an idle one must be tested; testing on every request would add
    a full round trip to the database each time."""

    @event.listens_for(engine, "checkin")
    def _note_time(_dbapi_connection, record):
        record.info["idle_since"] = time.monotonic()

    @event.listens_for(engine, "checkout")
    def _test_if_idle(dbapi_connection, record, _proxy):
        idle_since = record.info.get("idle_since")
        if idle_since is None or time.monotonic() - idle_since < IDLE_CHECK_SEC:
            return
        try:
            engine.dialect.do_ping(dbapi_connection)
        except engine.dialect.dbapi.Error as exc:
            raise DisconnectionError() from exc  # the pool retries with a new connection


def create_db_engine(url: str = DATABASE_URL):
    is_sqlite = url.startswith("sqlite")
    connect_args = {"check_same_thread": False} if is_sqlite else {}
    # Opening a connection takes about ten round trips, so keep connections for a while.
    # use_native_hstore=False skips a type lookup per connection; no model uses hstore.
    pool_kwargs = {} if is_sqlite else {
        "pool_size": POOL_SIZE,
        "max_overflow": MAX_DB_CONNECTIONS - POOL_SIZE,
        "pool_recycle": 1800,
        "use_native_hstore": False,
    }
    engine = create_engine(url, connect_args=connect_args, future=True, **pool_kwargs)
    if not is_sqlite:
        _check_idle_connections(engine)

    if url.startswith("sqlite"):
        @event.listens_for(engine, "connect")
        def _enable_sqlite_fks(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


engine = create_db_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def read_only(db: Session = Depends(get_db)) -> None:
    """For routes that only read: skips BEGIN, which is a round trip of its own.

    List it FIRST in the route's `dependencies`, before anything that runs a query. Never
    use it on a route that writes: each statement would be saved separately.
    """
    db.connection(execution_options={"isolation_level": "AUTOCOMMIT"})
