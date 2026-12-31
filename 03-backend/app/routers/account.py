"""What a signed-in person can do to their own account: password, email, other devices.

A wrong current password answers 400, not 401: the website reads 401 as "your session is over".
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db, read_only
from app.models import User, UserSession
from app.routers.auth import EMAIL_RE
from app.schemas import (
    AccountResponse,
    ChangeEmailRequest,
    ChangePasswordRequest,
    SignedOutDevicesResponse,
)
from app.services.auth import (
    extract_raw_token,
    get_current_user,
    hash_password,
    hash_session_token,
    utcnow,
    verify_password,
)
from app.services.rate_limit import _ALL_LIMITERS, SlidingWindowRateLimiter

router = APIRouter(prefix="/api/v1/account", tags=["account"])

# Someone holding a stolen session must not be able to guess the password behind it.
_password_check_rl = SlidingWindowRateLimiter(max_requests=10, window_seconds=300.0)
_ALL_LIMITERS.append(_password_check_rl)


def _require_password(user: User, password: str) -> None:
    _password_check_rl.check(f"account_password:{user.id}")
    if not verify_password(password, user.password_hash):
        raise HTTPException(status_code=400, detail="Your current password is not correct")


def _other_live_sessions(user: User, raw_token: str | None):
    """Conditions matching this person's sessions on every device except the one asking."""
    return (
        UserSession.user_id == user.id,
        UserSession.token_hash != hash_session_token(raw_token or ""),
        UserSession.revoked_at.is_(None),
        UserSession.expires_at > utcnow(),
    )


def _sign_out_others(db: Session, user: User, raw_token: str | None) -> int:
    """Caller commits."""
    result = db.execute(
        update(UserSession)
        .where(*_other_live_sessions(user, raw_token))
        .values(revoked_at=utcnow())
        .execution_options(synchronize_session=False)
    )
    return result.rowcount


@router.get("", response_model=AccountResponse, dependencies=[Depends(read_only)])
def get_account(
    user: User = Depends(get_current_user),
    raw_token: str | None = Depends(extract_raw_token),
    db: Session = Depends(get_db),
) -> AccountResponse:
    others = db.scalar(
        select(func.count()).select_from(UserSession).where(*_other_live_sessions(user, raw_token))
    )
    return AccountResponse(email=user.email, created_at=user.created_at, other_devices=others or 0)


@router.post("/password", response_model=SignedOutDevicesResponse)
def change_password(
    payload: ChangePasswordRequest,
    user: User = Depends(get_current_user),
    raw_token: str | None = Depends(extract_raw_token),
    db: Session = Depends(get_db),
) -> SignedOutDevicesResponse:
    """Signs out every other device, so a changed password also locks out whoever knew the old one."""
    # Not stripped, like at sign-up: what is checked is exactly what is saved.
    if len(payload.new_password) < 8:
        raise HTTPException(status_code=422, detail="Password must be at least 8 characters")
    if payload.new_password == payload.current_password:
        raise HTTPException(status_code=422, detail="Choose a password you are not using now")
    _require_password(user, payload.current_password)

    user.password_hash = hash_password(payload.new_password)
    signed_out = _sign_out_others(db, user, raw_token)
    db.commit()
    return SignedOutDevicesResponse(signed_out=signed_out)


@router.post("/email", response_model=AccountResponse)
def change_email(
    payload: ChangeEmailRequest,
    user: User = Depends(get_current_user),
    raw_token: str | None = Depends(extract_raw_token),
    db: Session = Depends(get_db),
) -> AccountResponse:
    if user.role != "student":
        raise HTTPException(status_code=403, detail="Only student accounts can change their email here")
    email = payload.new_email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=422, detail="Enter a valid email address")
    _require_password(user, payload.current_password)

    taken = HTTPException(status_code=409, detail="An account with this email already exists")
    if db.scalar(select(User.id).where(User.email == email, User.id != user.id)) is not None:
        raise taken
    user.email = email
    try:
        db.commit()
    except IntegrityError:  # someone signed up with it in this same moment
        db.rollback()
        raise taken
    return get_account(user, raw_token, db)


@router.post("/sign-out-others", response_model=SignedOutDevicesResponse)
def sign_out_other_devices(
    user: User = Depends(get_current_user),
    raw_token: str | None = Depends(extract_raw_token),
    db: Session = Depends(get_db),
) -> SignedOutDevicesResponse:
    signed_out = _sign_out_others(db, user, raw_token)
    db.commit()
    return SignedOutDevicesResponse(signed_out=signed_out)
