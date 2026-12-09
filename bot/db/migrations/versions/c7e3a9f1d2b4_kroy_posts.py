"""kroy_posts — zakaz kroy guruhiga birinchi tashlangan payt (kodeks: kroychi muddati shundan)

Revision ID: c7e3a9f1d2b4
Revises: b4f2d9e6a1c8
Create Date: 2026-12-09
"""
from alembic import op
import sqlalchemy as sa

revision = "c7e3a9f1d2b4"
down_revision = "b4f2d9e6a1c8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "kroy_posts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("order_number", sa.String(10), nullable=False),
        sa.Column("posted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("chat_id", sa.BigInteger(), nullable=False),
        sa.Column("message_id", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("order_number", name="uq_kroy_posts_order_number"),
    )


def downgrade() -> None:
    op.drop_table("kroy_posts")
