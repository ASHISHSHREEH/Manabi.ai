"""more platform settings, support notes

Revision ID: d4e5f6a7b9c0
Revises: d4e5f6a8b9c0
Create Date: 2027-01-01 06:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d4e5f6a7b9c0"
down_revision: Union[str, Sequence[str], None] = "d4e5f6a8b9c0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

COLUMNS = (
    sa.Column("support_contact", sa.String(length=200), nullable=False, server_default=""),
    sa.Column("maintenance_message", sa.String(length=300), nullable=False, server_default=""),
    sa.Column("default_daily_target", sa.Integer(), nullable=False, server_default="20"),
    sa.Column("max_students", sa.Integer(), nullable=False, server_default="0"),
    sa.Column("tutor_daily_limit", sa.Integer(), nullable=True),
    sa.Column("tutor_monthly_budget_usd", sa.Float(), nullable=True),
)


def upgrade() -> None:
    for column in COLUMNS:
        op.add_column("platform_settings", column)
    op.create_table(
        "support_notes",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column(
            "user_id",
            sa.String(length=64),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("author_email", sa.String(length=255), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_support_notes_user_id", "support_notes", ["user_id"])


def downgrade() -> None:
    op.drop_table("support_notes")
    for column in reversed(COLUMNS):
        op.drop_column("platform_settings", column.name)
