"""announcements: custom tone and audience

Revision ID: b2c3d4e5f6a8
Revises: a1b2c3d4e5f7
Create Date: 2026-12-31 07:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b2c3d4e5f6a8"
down_revision: Union[str, Sequence[str], None] = "a1b2c3d4e5f7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("announcements", sa.Column("tone_name", sa.String(length=40), nullable=True))
    op.add_column("announcements", sa.Column("tone_color", sa.String(length=7), nullable=True))
    # Everything written before this was for students.
    op.add_column(
        "announcements",
        sa.Column("audience", sa.String(length=16), nullable=False, server_default="students"),
    )


def downgrade() -> None:
    op.drop_column("announcements", "audience")
    op.drop_column("announcements", "tone_color")
    op.drop_column("announcements", "tone_name")
