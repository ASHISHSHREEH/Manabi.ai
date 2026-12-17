"""questions.audio_url — optional listening audio reference

Revision ID: a1b2c3d4e5f7
Revises: f2a3b4c5d6e7
Create Date: 2026-12-18 03:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "a1b2c3d4e5f7"
down_revision: Union[str, Sequence[str], None] = "f2a3b4c5d6e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Nullable: every existing question stays text-only until audio is recorded.
    op.add_column("questions", sa.Column("audio_url", sa.String(length=512), nullable=True))


def downgrade() -> None:
    op.drop_column("questions", "audio_url")
