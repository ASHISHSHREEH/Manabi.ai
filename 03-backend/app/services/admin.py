from __future__ import annotations

import secrets
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import User, UserSession
from app.services.audit import record_admin_action
from app.services.auth import hash_password
from app.services.totp import generate_totp_secret, provisioning_uri


def revoke_live_sessions(db: Session, user_id: str) -> int:
    """Revoke every un-revoked session for a user. Called on any privilege change
    (promotion, demotion, suspension) so a Bearer token minted under the OLD state is
    invalidated immediately — e.g. a student's pre-MFA token can't survive promotion to
    admin and skip the TOTP gate. Returns the count revoked. Caller commits."""
    now = datetime.now(timezone.utc)
    live = db.scalars(
        select(UserSession).where(
            UserSession.user_id == user_id, UserSession.revoked_at.is_(None)
        )
    ).all()
    for s in live:
        s.revoked_at = now
    return len(live)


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
    admin_role: str | None = None,
) -> User:
    """Create an admin with MFA enabled. Raises ValueError on invalid input or a
    duplicate email. No credentials are ever defaulted — the caller supplies them.
    `admin_role` NULL resolves to the full-access owner (the bootstrap/first admin);
    pass an explicit role to create a restricted admin."""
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
        admin_role=admin_role,
        is_active=True,
        preferred_lang="en",
        daily_target=20,
        exam_dates_json={},
        mfa_enabled=True,
        mfa_secret=mfa_secret,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def grant_admin(db: Session, *, actor: User, target_id: str) -> tuple[User, str, str]:
    """Promote an existing account to admin from the console. Provisions a fresh TOTP
    secret (admins must have MFA) and returns it with an otpauth URI so the granting admin
    can enrol the new admin's authenticator. Audited. Raises ValueError on invalid input.

    The target keeps their existing password; they log in with it plus the new TOTP code.
    """
    target = db.get(User, target_id)
    if target is None:
        raise ValueError("No account with that id")
    if target.role == "admin":
        raise ValueError("That account is already an admin")

    secret = generate_totp_secret()
    target.role = "admin"
    # New admins start as a manageable "manager" (not owner) so they can later be adjusted
    # or restricted. Ownership is granted explicitly, by an owner, via set_admin_role.
    target.admin_role = "manager"
    target.mfa_enabled = True
    target.mfa_secret = secret
    # Kill any sessions issued before this promotion: those Bearer tokens predate the
    # TOTP requirement, so without this they'd be valid admin tokens that never passed MFA.
    revoke_live_sessions(db, target.id)
    record_admin_action(
        db,
        actor=actor,
        action="user.grant_admin",
        resource_type="user",
        resource_id=target.id,
        summary=f"Granted admin to {target.email}",
    )
    db.commit()
    db.refresh(target)
    return target, secret, provisioning_uri(secret, target.email)


def revoke_admin(db: Session, *, actor: User, target_id: str) -> User:
    """Demote an admin back to student and clear their MFA. Audited. Guards: you cannot
    revoke your own access, and the platform must always keep at least one active admin."""
    target = db.get(User, target_id)
    if target is None:
        raise ValueError("No account with that id")
    if target.role != "admin":
        raise ValueError("That account is not an admin")
    if target.id == actor.id:
        raise ValueError("You cannot revoke your own admin access")
    from app.services.permissions import OWNER_ROLE, effective_role

    # The owner is locked: it can't be demoted to student here either, so ownership is never
    # stripped behind the set_admin_role guard's back.
    if effective_role(target) == OWNER_ROLE:
        raise ValueError("The owner cannot be revoked — transfer ownership is disabled")
    if count_active_admins(db, exclude_user_id=target.id) < 1:
        raise ValueError("Cannot revoke the last active admin")

    target.role = "student"
    target.admin_role = None
    target.mfa_enabled = False
    target.mfa_secret = None
    # Cut live admin sessions on demotion so the ex-admin's token can't keep hitting
    # admin routes until it happens to expire.
    revoke_live_sessions(db, target.id)
    record_admin_action(
        db,
        actor=actor,
        action="user.revoke_admin",
        resource_type="user",
        resource_id=target.id,
        summary=f"Revoked admin from {target.email}",
    )
    db.commit()
    db.refresh(target)
    return target


def set_admin_role(db: Session, *, actor: User, target_id: str, admin_role: str) -> User:
    """Change an admin account's RBAC tier. Guards: target must be an admin, you cannot
    change your own tier (so you can't accidentally strip your own admin-management rights),
    and the platform must always keep at least one full-access 'owner'. Audited."""
    from app.services.permissions import OWNER_ROLE, effective_role, role_exists

    target = db.get(User, target_id)
    if target is None:
        raise ValueError("No account with that id")
    if target.role != "admin":
        raise ValueError("That account is not an admin")
    if not role_exists(db, admin_role):
        raise ValueError("Unknown admin role")
    if target.id == actor.id:
        raise ValueError("You cannot change your own admin role")

    old_role = effective_role(target)
    # The owner is locked: an existing owner's role can't be changed here at all (no
    # demotion / no silent re-tier), so ownership can't be stripped through this path.
    if old_role == OWNER_ROLE:
        raise ValueError("The owner role is locked and cannot be changed here")
    # Only an owner may hand out the owner role — prevents a non-owner who happens to hold
    # admins.manage (e.g. via a custom role) from escalating someone to full owner.
    if admin_role == OWNER_ROLE and effective_role(actor) != OWNER_ROLE:
        raise ValueError("Only an owner can assign the owner role")

    target.admin_role = admin_role
    # A tier change alters privileges, so cut live sessions: the next request re-reads the
    # new role rather than trusting a token minted under the old one.
    revoke_live_sessions(db, target.id)
    record_admin_action(
        db,
        actor=actor,
        action="user.set_admin_role",
        resource_type="user",
        resource_id=target.id,
        summary=f"Changed admin role of {target.email}: {old_role!r} → {admin_role!r}",
    )
    db.commit()
    db.refresh(target)
    return target


def set_user_active(db: Session, *, actor: User, target_id: str, is_active: bool) -> User:
    """Suspend or re-activate an account. Guards: you cannot change your own status, and
    you cannot suspend the last active admin. Suspending also revokes the account's live
    sessions so access is cut immediately (not just at next login)."""
    target = db.get(User, target_id)
    if target is None:
        raise ValueError("No account with that id")
    if target.id == actor.id:
        raise ValueError("You cannot change your own account status")
    if not is_active and target.role == "admin" and count_active_admins(db, exclude_user_id=target.id) < 1:
        raise ValueError("Cannot suspend the last active admin")

    target.is_active = is_active
    if not is_active:
        revoke_live_sessions(db, target.id)

    record_admin_action(
        db,
        actor=actor,
        action="user.suspend" if not is_active else "user.activate",
        resource_type="user",
        resource_id=target.id,
        summary=f"{'Suspended' if not is_active else 'Activated'} {target.email}",
    )
    db.commit()
    db.refresh(target)
    return target


# No characters that get mixed up when read aloud or copied by hand (0/o, 1/l/i).
_TEMP_PASSWORD_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"


def generate_temporary_password() -> str:
    """Twelve random characters in three groups, e.g. ``k7mp-x2dq-9hvb`` (~59 bits)."""
    return "-".join(
        "".join(secrets.choice(_TEMP_PASSWORD_ALPHABET) for _ in range(4)) for _ in range(3)
    )


def reset_student_password(db: Session, *, actor: User, target_id: str) -> tuple[User, str]:
    """Replace a student's forgotten password with a generated one and return it. Only the
    hash is stored, so the caller must show it now. Signs the student out everywhere.

    Students only: resetting an admin's password would be a way to take that account over.
    The audit entry records who did it, never the password."""
    target = db.get(User, target_id)
    if target is None:
        raise ValueError("No account with that id")
    if target.role != "student":
        raise ValueError("Only student passwords can be reset here")

    password = generate_temporary_password()
    target.password_hash = hash_password(password)
    revoke_live_sessions(db, target.id)
    record_admin_action(
        db,
        actor=actor,
        action="user.reset_password",
        resource_type="user",
        resource_id=target.id,
        summary=f"Reset the password of {target.email}",
    )
    db.commit()
    db.refresh(target)
    return target, password


def update_user_profile(db: Session, *, actor: User, target_id: str, display_name: str) -> User:
    """Edit an account's display name (audited)."""
    target = db.get(User, target_id)
    if target is None:
        raise ValueError("No account with that id")
    name = display_name.strip()
    if not name:
        raise ValueError("Display name is required")
    old = target.display_name
    target.display_name = name
    record_admin_action(
        db,
        actor=actor,
        action="user.update_profile",
        resource_type="user",
        resource_id=target.id,
        summary=f"Renamed {target.email}: {old!r} → {name!r}",
    )
    db.commit()
    db.refresh(target)
    return target
