from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import Cookie, Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User, UserSession

SESSION_COOKIE_NAME = "manabi_session"
SESSION_TTL_DAYS = 30
PBKDF2_ITERATIONS = 600_000


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored_hash: str | None) -> bool:
    if not stored_hash:
        return False
    try:
        algo, iter_str, salt_hex, digest_hex = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        iterations = int(iter_str)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(digest_hex)
    except (ValueError, TypeError):
        return False

    actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return hmac.compare_digest(actual, expected)


def hash_session_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_user_session(db: Session, user: User) -> tuple[str, UserSession]:
    raw_token = secrets.token_urlsafe(32)
    now = utcnow()
    session = UserSession(
        user_id=user.id,
        token_hash=hash_session_token(raw_token),
        created_at=now,
        expires_at=now + timedelta(days=SESSION_TTL_DAYS),
        revoked_at=None,
    )
    db.add(session)
    db.commit()
    return raw_token, session


def revoke_session_token(db: Session, raw_token: str | None) -> None:
    if not raw_token:
        return
    token_hash = hash_session_token(raw_token)
    session = db.scalar(select(UserSession).where(UserSession.token_hash == token_hash))
    if session is not None and session.revoked_at is None:
        session.revoked_at = utcnow()
        db.commit()


def extract_raw_token(
    authorization: str | None = Header(default=None),
    manabi_session: str | None = Cookie(default=None),
) -> str | None:
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
        if token:
            return token
    if manabi_session:
        return manabi_session.strip() or None
    return None


def _user_from_raw_token(db: Session, raw_token: str | None) -> User | None:
    """Resolve an active user from a session token, re-reading role/is_active from the
    DB on every call so suspension or demotion takes effect on the very next request."""
    if not raw_token:
        return None
    token_hash = hash_session_token(raw_token)
    row = db.execute(
        select(UserSession, User)
        .join(User, User.id == UserSession.user_id)
        .where(UserSession.token_hash == token_hash)
    ).first()
    if row is None:
        return None
    session, user = row
    if session.revoked_at is not None or _ensure_utc(session.expires_at) <= utcnow():
        return None
    if not user.is_active:
        return None
    return user


def get_optional_user(
    raw_token: str | None = Depends(extract_raw_token),
    db: Session = Depends(get_db),
) -> User | None:
    return _user_from_raw_token(db, raw_token)


def get_current_user(user: User | None = Depends(get_optional_user)) -> User:
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


def extract_bearer_token(authorization: str | None = Header(default=None)) -> str | None:
    """Bearer token from the Authorization header ONLY — deliberately ignores the
    session cookie. Admin endpoints require this header, which a cross-site page cannot
    set without a CORS preflight, giving CSRF protection for privileged actions."""
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
        if token:
            return token
    return None


def require_roles(*roles: str):
    """Build a dependency that admits only header-authenticated users whose (freshly
    re-read) role is in ``roles``. Written as a role set so a narrower role such as
    ``content_editor`` can be granted to specific endpoints later without rewrites.

    - No/invalid token -> 401 (unauthenticated)
    - Authenticated but wrong role -> 403 (forbidden)
    """
    allowed = set(roles)

    def dependency(
        raw_token: str | None = Depends(extract_bearer_token),
        db: Session = Depends(get_db),
    ) -> User:
        user = _user_from_raw_token(db, raw_token)
        if user is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication required",
                headers={"WWW-Authenticate": "Bearer"},
            )
        if user.role not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to perform this action",
            )
        return user

    return dependency


# Admin-only guard. Compose require_roles("admin", "content_editor") on question/exam
# endpoints later to admit a future limited editor role without touching this one.
get_current_admin = require_roles("admin")
