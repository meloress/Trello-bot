"""Korpus upakovka: departments.trello_start_list + packing_orders/parts/scans

Revision ID: a8c4e2f7d913
Revises: f2c8d4a6b1e3
Create Date: 2026-12-02

Bazis Excel ro'yxati, Nanxing QR skanerlari (`services/packing_service.py`).
Faqat qo'shadi — mavjud ustun/jadvallarga tegmaydi.
"""

import sqlalchemy as sa
from alembic import op

revision = "a8c4e2f7d913"
down_revision = "f2c8d4a6b1e3"
branch_labels = None
depends_on = None


def _timestamps():
    return [
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    ]


def upgrade() -> None:
    op.add_column("departments", sa.Column("trello_start_list", sa.String(80), nullable=True))
    op.create_table(
        "packing_orders",
        *_timestamps(),
        sa.Column("order_number", sa.String(10), nullable=False),
        sa.Column("trello_card_id", sa.String(40), nullable=True),
        sa.Column("card_name", sa.String(255), nullable=True),
        sa.Column("task_id", sa.Integer(), nullable=True),
        sa.Column("arrived_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("packed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("list_file_name", sa.String(255), nullable=True),
        sa.Column("list_uploaded_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["task_id"], ["tasks.id"], ondelete="SET NULL", name="fk_packing_orders_task_id"),
        sa.UniqueConstraint("order_number", name="uq_packing_orders_order_number"),
    )
    op.create_table(
        "packing_parts",
        *_timestamps(),
        sa.Column("order_id", sa.Integer(), nullable=False),
        sa.Column("block", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("length", sa.Numeric(8, 1), nullable=True),
        sa.Column("width", sa.Numeric(8, 1), nullable=True),
        sa.Column("thickness", sa.Numeric(8, 1), nullable=True),
        sa.Column("material", sa.String(120), nullable=True),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("scanned", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(["order_id"], ["packing_orders.id"], ondelete="CASCADE",
                                name="fk_packing_parts_order_id"),
        sa.UniqueConstraint("order_id", "block", "position", name="uq_packing_part_code"),
    )
    op.create_table(
        "packing_scans",
        *_timestamps(),
        sa.Column("part_id", sa.Integer(), nullable=False),
        sa.Column("employee_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(60), nullable=False),
        sa.Column("manual", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("scanned_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["part_id"], ["packing_parts.id"], ondelete="CASCADE",
                                name="fk_packing_scans_part_id"),
        sa.ForeignKeyConstraint(["employee_id"], ["employees.id"], name="fk_packing_scans_employee_id"),
    )
    op.create_index("ix_packing_scans_part_id", "packing_scans", ["part_id"])


def downgrade() -> None:
    op.drop_index("ix_packing_scans_part_id", table_name="packing_scans")
    op.drop_table("packing_scans")
    op.drop_table("packing_parts")
    op.drop_table("packing_orders")
    op.drop_column("departments", "trello_start_list")
