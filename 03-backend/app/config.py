import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
WORKSPACE_ROOT = BASE_DIR.parent
DEFAULT_QUESTIONS_JSON = WORKSPACE_ROOT / "02-web-app" / "data" / "questions.json"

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

DEFAULT_USER_ID = "student-default"
DEFAULT_USER_EMAIL = "ashish@manabi.local"
DEFAULT_USER_NAME = "Ashish"
