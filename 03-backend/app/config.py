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

# Cross-origin access. In production the ONLY browser origins trusted for credentialed
# requests are the exact entries in CORS_ORIGINS (set it to your frontend origin, e.g.
# https://yourapp.vercel.app). Everything below is a regex fallback for non-production use.
#
# localhost + private-LAN is always allowed: a remote site cannot forge these as its
# Origin (the browser sets Origin, not script), so they are no risk even in prod, and they
# keep `npm run dev` (any port) and `dev:mobile` LAN phone testing working.
_LOCAL_CORS_REGEX = (
    r"^https?://(localhost|127\.0\.0\.1|\[::1\]|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$"
)
# Public tunnel/preview platforms. These are WILDCARDS over shared domains anyone can
# deploy to, so with allow_credentials=True they must never be trusted in production
# (any *.vercel.app page could ride a signed-in student's cookie). Opt in with
# DEV_PREVIEW=1 for tunnel/preview work only.
_PREVIEW_CORS_REGEX = (
    r"^https://[a-z0-9-]+\.(vercel\.app|trycloudflare\.com|imported\.base44-preview\.app)$"
)
DEV_PREVIEW = os.getenv("DEV_PREVIEW", "false").strip().lower() in {"1", "true", "yes"}
CORS_ORIGIN_REGEX = (
    f"{_LOCAL_CORS_REGEX}|{_PREVIEW_CORS_REGEX}" if DEV_PREVIEW else _LOCAL_CORS_REGEX
)

# Trusted client-IP header for rate limiting / audit. Client-supplied X-Forwarded-For is
# NEVER trusted (an attacker rotates it to dodge limits). Instead, when running behind an
# edge that sets an unspoofable header, name it here. On Render set
# CLIENT_IP_HEADER=CF-Connecting-IP (Cloudflare fronts every Render service, overwrites it
# per request, and 403s spoof attempts). Unset -> use the socket peer (correct for local
# dev and any direct-to-origin deploy). Render always sets RENDER=true, so there it is the
# default: without it every student shares the proxy's address and one rate-limit budget.
_ON_RENDER = os.getenv("RENDER", "").strip().lower() == "true"
CLIENT_IP_HEADER = (
    os.getenv("CLIENT_IP_HEADER", "").strip()
    or ("CF-Connecting-IP" if _ON_RENDER else None)
)

# Session cookie security. Defaults are safe for local HTTP dev; set COOKIE_SECURE=true
# and COOKIE_SAMESITE=none in production so the httponly cookie is sent over HTTPS and
# across the frontend/API origins (e.g. Vercel frontend -> separate API host).
SESSION_COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").strip().lower() in {"1", "true", "yes"}
_RAW_SAMESITE = os.getenv("COOKIE_SAMESITE", "lax").strip().lower()
SESSION_COOKIE_SAMESITE = _RAW_SAMESITE if _RAW_SAMESITE in {"lax", "strict", "none"} else "lax"
# Browsers reject a SameSite=None cookie that is not also Secure, which would silently
# break login in prod. Coerce Secure on so the misconfiguration can't ship unnoticed.
if SESSION_COOKIE_SAMESITE == "none":
    SESSION_COOKIE_SECURE = True

# Ask Manabi AI. Without a key the tutor stays off and the app hides its button.
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
# Tried in order: the next one takes over when a model has used up its quota or fails.
TUTOR_MODELS = [
    m.strip()
    for m in os.getenv("TUTOR_MODELS", "gemini-3.8-flash,gemini-3.5-flash-lite").split(",")
    if m.strip()
]
# New explanations one student may ask for in 24 hours. Saved ones are free and not counted.
TUTOR_DAILY_PER_STUDENT = int(os.getenv("TUTOR_DAILY_PER_STUDENT") or 20)
# Counted at the paid price even while the key is on Google's free tier.
TUTOR_MONTHLY_BUDGET_USD = float(os.getenv("TUTOR_MONTHLY_BUDGET_USD") or 5)

DEFAULT_USER_ID = "student-default"
DEFAULT_USER_EMAIL = "manabi_ai@manabi.local"
DEFAULT_USER_NAME = "manabi"
