"""users.preferences_json — display and study preferences from the student's settings page

Revision ID: d4e5f6a8b9c0
Revises: c3d4e5f6a8b9
Create Date: 2026-12-31 21:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d4e5f6a8b9c0"
down_revision: Union[str, Sequence[str], None] = "c3d4e5f6a8b9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Nullable: NULL means the student has changed nothing yet.
    op.add_column("users", sa.Column("preferences_json", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "preferences_json")
