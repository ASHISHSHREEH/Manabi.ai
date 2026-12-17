"""users.target_exam — student's working-toward level (dashboard landing level)

Revision ID: f2a3b4c5d6e7
Revises: e1f2a3b4c5d6
Create Date: 2026-12-11 09:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f2a3b4c5d6e7"
down_revision: Union[str, Sequence[str], None] = "e1f2a3b4c5d6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Nullable: existing students stay NULL (resolved by the app's landing-level logic).
    op.add_column("users", sa.Column("target_exam", sa.String(length=16), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "target_exam")
