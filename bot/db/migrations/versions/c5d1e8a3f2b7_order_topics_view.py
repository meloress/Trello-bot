"""order_topics.view — zakaz tahlili (web panel statistikasi uchun)

Revision ID: c5d1e8a3f2b7
Revises: a8c4e2f7d913
Create Date: 2026-12-06
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "c5d1e8a3f2b7"
down_revision = "a8c4e2f7d913"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("order_topics", sa.Column("view", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("order_topics", "view")
