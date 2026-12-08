"""One-command database seed — run once against Neon (or any DATABASE_URL) before go-live.

Usage (PowerShell):
    cd 03-backend
    $env:DATABASE_URL = "postgresql://neondb_owner:PW@ep-xxxx.region.aws.neon.tech/neondb?sslmode=require"
    python scripts/seed_db.py

Usage (bash):
    cd 03-backend
    DATABASE_URL="postgresql://..." python scripts/seed_db.py

Creates any missing tables, inserts the 6 exam blueprints, the default user, and every
question from the bundled/question-bank JSON (idempotent — existing ids are skipped).
Exits non-zero if the question bank came up empty, so a misconfigured QUESTIONS_JSON_PATH
fails the deploy instead of silently serving an empty API.
"""
from __future__ import annotations

import os
import sys
from collections import Counter
from pathlib import Path

# Allow running as `python scripts/seed_db.py` from 03-backend (add backend root to path).
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

# Import after env is in place so config.py picks up DATABASE_URL / QUESTIONS_JSON_PATH.
from app.config import DATABASE_URL, DEFAULT_QUESTIONS_JSON
from app.database import Base, SessionLocal, engine
from app.models import Question
from app.services.seeder import bootstrap_database
from sqlalchemy import func, select


def main() -> int:
    if not os.getenv("DATABASE_URL"):
        print(
            "WARNING: DATABASE_URL is not set — seeding the local SQLite default, not Neon.\n"
            "         Set DATABASE_URL to your Neon URL first if that's what you intended.",
            file=sys.stderr,
        )
    masked = DATABASE_URL.split("@")[-1] if "@" in DATABASE_URL else DATABASE_URL
    print(f"Target database: ...@{masked}")
    print(f"Question source: {DEFAULT_QUESTIONS_JSON}")
    if not DEFAULT_QUESTIONS_JSON.exists():
        print(
            f"ERROR: question bank not found at {DEFAULT_QUESTIONS_JSON}.\n"
            "       Set QUESTIONS_JSON_PATH or bundle 03-backend/seed-data/questions.json.",
            file=sys.stderr,
        )
        return 1

    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        summary = bootstrap_database(db)
        total = db.scalar(select(func.count()).select_from(Question)) or 0
        by_exam = Counter(db.scalars(select(Question.exam_code)).all())

    print(f"Seed complete: {summary}")
    print(f"Questions in DB: {total}")
    for exam, n in sorted(by_exam.items()):
        print(f"  {exam}: {n}")

    if total == 0:
        print("ERROR: 0 questions in the database after seeding — the API would be empty.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
