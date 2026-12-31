from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError, ProgrammingError
from sqlalchemy.orm import Session

from app.config import CORS_ORIGIN_REGEX, CORS_ORIGINS
from app.database import Base, SessionLocal, engine, get_db, read_only
from app.routers import account, admin, attempts, auth, content, exams, mistakes, practice, progress, tutor
from app.services.auth import SESSION_COOKIE_NAME
from app.services.csrf import is_cross_site_cookie_write
from app.services.load_gate import LoadGateMiddleware
from app.services.seeder import bootstrap_database


def _ensure_runtime_columns() -> None:
    """Additive, idempotent column backfills for deploys that provision schema via
    create_all rather than Alembic (see render.yaml / Dockerfile.render — the app
    self-seeds on boot, there is no `alembic upgrade`). create_all never ALTERs an
    existing table, so a column added to a model AFTER the database was first created
    must also be added here. Each guard is a no-op once the column exists. Mirrors the
    Alembic migrations for environments that do run them.
    """
    # Two servers share this database and may start together: on Postgres the slower one
    # must find nothing to do instead of failing to start. SQLite lacks IF NOT EXISTS.
    if_missing = "IF NOT EXISTS " if engine.dialect.name == "postgresql" else ""
    insp = inspect(engine)
    user_cols = {c["name"] for c in insp.get_columns("users")}
    if "mfa_last_step" not in user_cols:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE users ADD COLUMN mfa_last_step INTEGER"))
    if "admin_role" not in user_cols:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE users ADD COLUMN admin_role VARCHAR(24)"))
    if "target_exam" not in user_cols:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE users ADD COLUMN target_exam VARCHAR(16)"))
    if "preferences_json" not in user_cols:
        with engine.begin() as conn:
            conn.execute(text(f"ALTER TABLE users ADD COLUMN {if_missing}preferences_json JSON"))

    question_cols = {c["name"] for c in insp.get_columns("questions")}
    if "audio_url" not in question_cols:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE questions ADD COLUMN audio_url VARCHAR(512)"))

    attempt_cols = {c["name"] for c in insp.get_columns("exam_attempts")}
    if "paused_remaining_sec" not in attempt_cols:
        with engine.begin() as conn:
            conn.execute(
                text("ALTER TABLE exam_attempts ADD COLUMN paused_remaining_sec INTEGER")
            )

    announcement_cols = {c["name"] for c in insp.get_columns("announcements")}
    for name, kind in (
        ("tone_name", "VARCHAR(40)"),
        ("tone_color", "VARCHAR(7)"),
        ("audience", "VARCHAR(16) NOT NULL DEFAULT 'students'"),
    ):
        if name not in announcement_cols:
            with engine.begin() as conn:
                conn.execute(text(f"ALTER TABLE announcements ADD COLUMN {if_missing}{name} {kind}"))

    settings_cols = {c["name"] for c in insp.get_columns("platform_settings")}
    for name, kind in (
        ("support_contact", "VARCHAR(200) NOT NULL DEFAULT ''"),
        ("maintenance_message", "VARCHAR(300) NOT NULL DEFAULT ''"),
        ("default_daily_target", "INTEGER NOT NULL DEFAULT 20"),
        ("max_students", "INTEGER NOT NULL DEFAULT 0"),
        ("tutor_daily_limit", "INTEGER"),
        ("tutor_monthly_budget_usd", "FLOAT"),
    ):
        if name not in settings_cols:
            with engine.begin() as conn:
                conn.execute(
                    text(f"ALTER TABLE platform_settings ADD COLUMN {if_missing}{name} {kind}")
                )


def _create_tables() -> None:
    try:
        Base.metadata.create_all(bind=engine)
    except (IntegrityError, ProgrammingError):
        # The other server sharing this database was creating the same table. It has finished
        # by now, so this only adds what is still missing.
        Base.metadata.create_all(bind=engine)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # create_all looks up every table one by one, so skip it when nothing is missing.
    if not set(Base.metadata.tables) <= set(inspect(engine).get_table_names()):
        _create_tables()
    _ensure_runtime_columns()
    with SessionLocal() as db:
        bootstrap_database(db)
    yield


app = FastAPI(
    title="Manabi Prep Mock Exam API",
    version="0.1.0",
    description="Configurable JFT-Basic & JLPT Mock Examination and Mistake Tracking Engine",
    lifespan=lifespan,
)

# Added first, so it sits closest to the routes: blocked and preflight requests never wait.
app.add_middleware(LoadGateMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS or ["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_origin_regex=CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    # Browsers ask permission before each kind of request; let them remember the answer.
    max_age=7200,
)


def _log_server_error(method: str, path: str, status: int | None, message: str) -> None:
    """Best-effort write to the app_logs table using a fresh session. Never raises — error
    logging must not itself break the request path."""
    from app.services.app_logs import record_app_log

    try:
        with SessionLocal() as db:
            record_app_log(
                db, level="error", method=method, path=path, status=status, message=message
            )
    except Exception:
        pass


@app.middleware("http")
async def security_headers(request: Request, call_next):
    """Baseline hardening headers on every API response: forbid framing (clickjacking),
    stop MIME sniffing, and trim the Referer. `setdefault` so a handler can override if
    it ever needs to. The frontend sets its own equivalents in next.config.ts.

    Also captures server errors (unhandled exceptions + 5xx responses) into the admin
    Application Logs — only real app errors, never routine 4xx client errors."""
    if is_cross_site_cookie_write(
        method=request.method,
        origin=request.headers.get("origin"),
        host=request.headers.get("host"),
        has_session_cookie=SESSION_COOKIE_NAME in request.cookies,
        has_bearer=request.headers.get("authorization", "").lower().startswith("bearer "),
        allowed_origins=CORS_ORIGINS,
        allowed_origin_regex=CORS_ORIGIN_REGEX,
    ):
        return JSONResponse(status_code=403, content={"detail": "Request blocked: unknown website."})
    try:
        response = await call_next(request)
    except Exception as exc:
        # In a thread: waiting for the database here would stop every other request.
        await run_in_threadpool(
            _log_server_error, request.method, request.url.path, 500, f"{type(exc).__name__}: {exc}"
        )
        raise
    # A 503 is an answer we chose to give (maintenance mode, an AI limit), not an error. What
    # really fails inside Ask Manabi AI is logged there.
    if response.status_code >= 500 and response.status_code != 503:
        await run_in_threadpool(
            _log_server_error, request.method, request.url.path, response.status_code, "Server error response"
        )
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Content-Security-Policy", "frame-ancestors 'none'")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    return response


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
    """Flatten Pydantic's list-shaped 422 body into a single readable `detail` string
    so the frontend (which expects `detail: str`) can surface a usable message."""
    errors = exc.errors()
    if errors:
        loc = [str(p) for p in errors[0].get("loc", []) if p != "body"]
        field = loc[-1] if loc else "input"
        detail = f"{field}: {errors[0].get('msg', 'invalid value')}"
    else:
        detail = "Invalid request"
    return JSONResponse(status_code=422, content={"detail": detail})

app.include_router(auth.router)
app.include_router(account.router)
app.include_router(exams.router)
app.include_router(attempts.router)
app.include_router(mistakes.router)
app.include_router(progress.router)
app.include_router(practice.router)
app.include_router(content.router)
app.include_router(tutor.router)
app.include_router(admin.router)


@app.get("/health", dependencies=[Depends(read_only)])
def healthcheck(db: Session = Depends(get_db)) -> dict[str, str]:
    db.execute(text("SELECT 1"))
    dialect = db.bind.dialect.name if db.bind is not None else "unknown"
    return {"status": "ok", "database": dialect}
