"""packing_orders.assignee_ids — upakovka zakazi kimga topshirilgan (web paneldan, 2026-12-12)

Bo'sh = bo'limning hammasi ko'radi (avvalgidek). To'ldirilgan = faqat shu xodimlar
ko'radi va belgilaydi (bo'limdan tashqaridagi odam ham bo'lishi mumkin).

Revision ID: a3e9c5f1b7d2
Revises: d2a8f4c6b913
Create Date: 2026-12-12
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "a3e9c5f1b7d2"
down_revision = "d2a8f4c6b913"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("packing_orders", sa.Column("assignee_ids", postgresql.ARRAY(sa.Integer()), nullable=False,
                                              server_default="{}"))


def downgrade() -> None:
    op.drop_column("packing_orders", "assignee_ids")
