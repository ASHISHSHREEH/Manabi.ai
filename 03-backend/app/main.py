from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import CORS_ORIGINS
from app.database import Base, SessionLocal, engine, get_db
from app.routers import admin, attempts, auth, exams, mistakes, practice, progress
from app.services.seeder import bootstrap_database


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        bootstrap_database(db)
    yield


app = FastAPI(
    title="Manabi Prep Mock Exam API",
    version="0.1.0",
    description="Configurable JFT-Basic & JLPT Mock Examination and Mistake Tracking Engine",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS or ["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_origin_regex=(
        r"^https?://(localhost|127\.0\.0\.1|\[::1\]|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$"
        r"|^https://[a-z0-9-]+\.(vercel\.app|trycloudflare\.com|imported\.base44-preview\.app)$"
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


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
app.include_router(exams.router)
app.include_router(attempts.router)
app.include_router(mistakes.router)
app.include_router(progress.router)
app.include_router(practice.router)
app.include_router(admin.router)


@app.get("/health")
def healthcheck(db: Session = Depends(get_db)) -> dict[str, str]:
    db.execute(text("SELECT 1"))
    dialect = db.bind.dialect.name if db.bind is not None else "unknown"
    return {"status": "ok", "database": dialect}
