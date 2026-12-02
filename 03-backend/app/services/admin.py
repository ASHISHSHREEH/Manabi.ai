from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import User
from app.services.auth import hash_password


def count_active_admins(db: Session, *, exclude_user_id: str | None = None) -> int:
    """Active admins, optionally excluding one user — used to guarantee the platform
    never drops its last admin (enforced in user-management, Phase 4)."""
    stmt = select(func.count()).select_from(User).where(
        User.role == "admin", User.is_active.is_(True)
    )
    if exclude_user_id is not None:
        stmt = stmt.where(User.id != exclude_user_id)
    return int(db.scalar(stmt) or 0)


def create_admin_account(
    db: Session,
    *,
    email: str,
    display_name: str,
    password: str,
    mfa_secret: str,
) -> User:
    """Create an admin with MFA enabled. Raises ValueError on invalid input or a
    duplicate email. No credentials are ever defaulted — the caller supplies them."""
    email = email.strip().lower()
    display_name = display_name.strip()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise ValueError("A valid email address is required")
    if not display_name:
        raise ValueError("Display name is required")
    if len(password) < 8:
        raise ValueError("Password must be at least 8 characters")
    if not mfa_secret:
        raise ValueError("An MFA secret is required for admin accounts")
    if db.scalar(select(User).where(User.email == email)) is not None:
        raise ValueError(f"An account with email {email} already exists")

    user = User(
        email=email,
        display_name=display_name,
        password_hash=hash_password(password),
        role="admin",
        is_active=True,
        preferred_lang="en",
        daily_target=20,
        exam_dates_json={"N2": "2027-07-04"},
        mfa_enabled=True,
        mfa_secret=mfa_secret,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user
