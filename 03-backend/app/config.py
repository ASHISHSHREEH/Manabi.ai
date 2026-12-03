import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
WORKSPACE_ROOT = BASE_DIR.parent

# Where the seeder reads questions from. In the monorepo the canonical copy lives in the
# frontend tier (02-web-app/data). A standalone deploy (Docker image rooted at 03-backend)
# cannot see that path, so it must either set QUESTIONS_JSON_PATH or bundle a copy at
# 03-backend/seed-data/questions.json. Resolution order: explicit env > workspace copy >
# bundled copy. Without this, seeding silently finds nothing and the API serves 0 questions.
_WORKSPACE_QUESTIONS_JSON = WORKSPACE_ROOT / "02-web-app" / "data" / "questions.json"
_BUNDLED_QUESTIONS_JSON = BASE_DIR / "seed-data" / "questions.json"
_ENV_QUESTIONS_JSON = os.getenv("QUESTIONS_JSON_PATH", "").strip()
if _ENV_QUESTIONS_JSON:
    DEFAULT_QUESTIONS_JSON = Path(_ENV_QUESTIONS_JSON)
elif _WORKSPACE_QUESTIONS_JSON.exists():
    DEFAULT_QUESTIONS_JSON = _WORKSPACE_QUESTIONS_JSON
else:
    DEFAULT_QUESTIONS_JSON = _BUNDLED_QUESTIONS_JSON

# Load 03-backend/.env automatically if present
load_dotenv(BASE_DIR / ".env")


def normalize_database_url(url: str) -> str:
    """Ensure pasted postgres:// or postgresql:// URLs (e.g. Neon) use psycopg v3."""
    trimmed = url.strip()
    if trimmed.startswith("postgres://"):
        return "postgresql+psycopg://" + trimmed[len("postgres://"):]
    if trimmed.startswith("postgresql://"):
        return "postgresql+psycopg://" + trimmed[len("postgresql://"):]
    return trimmed


_DEFAULT_SQLITE = f"sqlite:///{(BASE_DIR / 'manabi_prep.db').as_posix()}"
DATABASE_URL = normalize_database_url(os.getenv("DATABASE_URL") or _DEFAULT_SQLITE)

RAW_CORS = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:3000,http://127.0.0.1:3000",
)
CORS_ORIGINS = [origin.strip() for origin in RAW_CORS.split(",") if origin.strip()]

# Session cookie security. Defaults are safe for local HTTP dev; set COOKIE_SECURE=true
# and COOKIE_SAMESITE=none in production so the httponly cookie is sent over HTTPS and
# across the frontend/API origins (e.g. Vercel frontend -> separate API host).
SESSION_COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").strip().lower() in {"1", "true", "yes"}
_RAW_SAMESITE = os.getenv("COOKIE_SAMESITE", "lax").strip().lower()
SESSION_COOKIE_SAMESITE = _RAW_SAMESITE if _RAW_SAMESITE in {"lax", "strict", "none"} else "lax"

DEFAULT_USER_ID = "student-default"
DEFAULT_USER_EMAIL = "manabi_ai@manabi.local"
DEFAULT_USER_NAME = "manabi"
