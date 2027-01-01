from __future__ import annotations

import re

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db, read_only
from app.models import User
from app.schemas import (
    AuthMeResponse,
    AuthResponse,
    LoginRequest,
    RegisterRequest,
    UserPublicSchema,
)
from app.config import SESSION_COOKIE_SAMESITE, SESSION_COOKIE_SECURE
from app.services.rate_limit import SlidingWindowRateLimiter, _ALL_LIMITERS, client_key, rate_limit
from app.services.settings import get_or_create_settings, signup_block
from app.services.totp import totp_matched_step
from app.services.auth import (
    SESSION_COOKIE_NAME,
    SESSION_TTL_DAYS,
    create_user_session,
    extract_raw_token,
    get_optional_user,
    hash_password,
    revoke_session_token,
    verify_password,
)

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

# Throttle credential endpoints to blunt brute-force and signup abuse.
# A whole class can share one school or phone-network address. So only FAILED sign-ins use up
# the address's budget, and sign-ups leave room for 40 students who each need a second try;
# guessing ONE account's password stays at 10 a minute.
_failed_login_rl = SlidingWindowRateLimiter(max_requests=60, window_seconds=60.0)
_ALL_LIMITERS.append(_failed_login_rl)
_register_rl = rate_limit(max_requests=120, window_seconds=300.0, scope="auth_register")
_account_login_rl = SlidingWindowRateLimiter(max_requests=10, window_seconds=60.0)
_ALL_LIMITERS.append(_account_login_rl)


def to_public_user(user: User) -> UserPublicSchema:
    return UserPublicSchema(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        daily_target=user.daily_target,
        exam_dates=dict(user.exam_dates_json or {}),
        last_session=user.last_session_json,
        last_backup_at=user.last_backup_at,
    )


def _set_session_cookie(response: Response, raw_token: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_token,
        httponly=True,
        samesite=SESSION_COOKIE_SAMESITE,
        secure=SESSION_COOKIE_SECURE,
        max_age=SESSION_TTL_DAYS * 86_400,
        path="/",
    )


@router.post(
    "/register",
    response_model=AuthResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(_register_rl)],
)
def register(
    payload: RegisterRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> AuthResponse:
    # Registration toggle is enforced here on the server — the admin UI switch is only a
    # convenience; disabling it must actually block new signups, not just hide a button.
    settings = get_or_create_settings(db)
    blocked = signup_block(db, settings)
    if blocked:
        raise HTTPException(status_code=403, detail=blocked)

    email = payload.email.strip().lower()
    display_name = payload.display_name.strip()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Enter a valid email address")
    if not display_name:
        raise HTTPException(status_code=400, detail="Display name is required")
    # Validate the exact string we hash (no .strip()) so the length check and the stored
    # credential can't disagree — e.g. a password that is only valid once whitespace is
    # trimmed must not be accepted and then hashed with the whitespace intact.
    if len(payload.password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")

    existing = db.scalar(select(User).where(User.email == email))
    if existing is not None:
        raise HTTPException(status_code=409, detail="An account with this email already exists")

    user = User(
        email=email,
        display_name=display_name,
        password_hash=hash_password(payload.password),
        role="student",
        is_active=True,
        preferred_lang="en",
        daily_target=settings.default_daily_target,
        exam_dates_json={},
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        # Two sign-ups for the same email at the same moment (e.g. a double tap).
        db.rollback()
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    db.refresh(user)

    raw_token, _session = create_user_session(db, user)
    _set_session_cookie(response, raw_token)
    return AuthResponse(token=raw_token, user=to_public_user(user))


@router.post("/login", response_model=AuthResponse)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> AuthResponse:
    email = payload.email.strip().lower()
    address = client_key(request)
    _failed_login_rl.check(address, count=False)
    _account_login_rl.check(f"auth_login_account:{address}:{email}")
    user = db.scalar(select(User).where(User.email == email))
    if user is None or not verify_password(payload.password, user.password_hash):
        _failed_login_rl.record(address)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is disabled")

    # MFA gate: accounts with MFA enabled (all admins) must present a valid TOTP code.
    if user.mfa_enabled:
        step = totp_matched_step(user.mfa_secret or "", payload.mfa_code or "")
        if step is None:
            _failed_login_rl.record(address)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="A valid authentication code is required",
            )
        # Replay guard: reject a code from a step we've already accepted, so the same
        # 6-digit code can't be reused within its validity window (defends a sniffed code).
        if user.mfa_last_step is not None and step <= user.mfa_last_step:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="That authentication code was already used — wait for the next one",
            )
        user.mfa_last_step = step
        db.add(user)

    raw_token, _session = create_user_session(db, user)
    _set_session_cookie(response, raw_token)
    return AuthResponse(token=raw_token, user=to_public_user(user))


@router.get("/me", response_model=AuthMeResponse, dependencies=[Depends(read_only)])
def get_me(user: User | None = Depends(get_optional_user)) -> AuthMeResponse:
    if user is None:
        return AuthMeResponse(authenticated=False, user=None)
    return AuthMeResponse(authenticated=True, user=to_public_user(user))


@router.post("/logout")
def logout(
    response: Response,
    raw_token: str | None = Depends(extract_raw_token),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    revoke_session_token(db, raw_token)
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/",
        samesite=SESSION_COOKIE_SAMESITE,
        secure=SESSION_COOKIE_SECURE,
    )
    return {"ok": True}
