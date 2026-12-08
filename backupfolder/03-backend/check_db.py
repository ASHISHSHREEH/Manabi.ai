"""Read-only sanity check: which DB is DATABASE_URL pointed at, and who's in it.

Prints the host (password masked), total users, and any admin accounts, so you can
confirm you're pointed at the PROD Neon before running `python -m app.cli create-admin`.

    python check_db.py
"""
from __future__ import annotations

import re

from sqlalchemy import func, select

from app.config import DATABASE_URL
from app.database import SessionLocal
from app.models import User


def _mask(url: str) -> str:
    # postgresql+psycopg://user:PASSWORD@host/db -> hide the password only
    return re.sub(r"(://[^:]+:)[^@]+(@)", r"\1****\2", url)


def main() -> None:
    print("DATABASE_URL:", _mask(DATABASE_URL))
    with SessionLocal() as db:
        total = db.scalar(select(func.count()).select_from(User))
        admins = db.scalars(select(User).where(User.role == "admin")).all()
        print(f"Total users: {total}")
        print(f"Admins: {len(admins)}")
        for a in admins:
            print(f"  - {a.email}  (active={a.is_active}, mfa_enabled={a.mfa_enabled})")
        recent = db.scalars(
            select(User).order_by(User.created_at.desc()).limit(5)
        ).all()
        print("Most recent sign-ups:")
        for u in recent:
            print(f"  - {u.email}  role={u.role}  created={u.created_at:%Y-%m-%d}")


if __name__ == "__main__":
    main()
