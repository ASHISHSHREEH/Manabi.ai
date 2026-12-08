"""totp_last_step — add users.mfa_last_step for TOTP replay protection

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-12-09 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "e5f6a7b8c9d0"
down_revision: Union[str, Sequence[str], None] = "d4e5f6a7b8c9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Additive + nullable: existing rows keep NULL (no code consumed yet), so the first
    # login after deploy sets the baseline step. No backfill needed.
    op.add_column("users", sa.Column("mfa_last_step", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "mfa_last_step")
