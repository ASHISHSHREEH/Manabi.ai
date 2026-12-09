"""attempt_pause_resume — add exam_attempts.paused_remaining_sec for resumable mocks

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-12-09 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f6a7b8c9d0e1"
down_revision: Union[str, Sequence[str], None] = "e5f6a7b8c9d0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Additive + nullable: existing attempts stay NULL (running / governed by expires_at).
    # An integer value means the countdown is frozen with that many seconds left while the
    # student is away; resuming recomputes expires_at and clears it back to NULL.
    op.add_column(
        "exam_attempts",
        sa.Column("paused_remaining_sec", sa.Integer(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("exam_attempts", "paused_remaining_sec")
