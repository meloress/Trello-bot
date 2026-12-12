"""Upakovka puli (2026-12-12, Upakovka_modul_TZ.md): packing_settings / packing_records / packing_ratings,
packing_orders.corpus_mode; start listlari TZ'dagi listlarga.

Start listlari (real doskaning harakat tarixidan, 2026-12-12): korpus — "Korpus sehga keldi upakovka bo'lmadi"
(keyingisi "korpus sklad 24"), fasad — "Malyarka sklad oralgan fasadlar 24 soat" (keyingisi
"Dostavka qilinishi kerak 24"). "laminox 100%"/"eman 100%" listlari doskada endi yo'q.

Revision ID: f1c7b3e9a2d4
Revises: a3e9c5f1b7d2
Create Date: 2026-12-12
"""

import json

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "f1c7b3e9a2d4"
down_revision = "a3e9c5f1b7d2"
branch_labels = None
depends_on = None

CHECKLIST = ["Sifatsiz bo'lsa — qaytar", "Komplektatsiyani tekshir, chala bo'lsa qaytar",
             "Zarar yoki chizilgan joy bo'lsa upakovka qilma"]

def _ts():
    return [sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False)]

def upgrade() -> None:
    op.add_column("packing_orders", sa.Column("corpus_mode", sa.String(20), nullable=True))
    integer = lambda name, default: sa.Column(name, sa.Integer(), nullable=False, server_default=str(default))  # noqa: E731
    op.create_table(
        "packing_settings", *_ts(),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("unit", sa.String(10), nullable=False, server_default="m2"),
        integer("base_price", 0), integer("price_sized", 0), integer("price_block_qr", 0),
        integer("price_block_check", 0), integer("fast_hours", 24), integer("slow_hours", 72),
        integer("fast_bonus", 500), integer("slow_penalty", 500), integer("rating_bonus", 500),
        integer("rating_bad", 500),
        sa.Column("checklist", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("done_list", sa.String(120), nullable=True),
        sa.Column("packer_ids", postgresql.ARRAY(sa.Integer()), nullable=False, server_default="{}"),
        sa.UniqueConstraint("kind", name="uq_packing_settings_kind"),
    )
    op.create_table(
        "packing_records", *_ts(),
        sa.Column("order_id", sa.Integer(), sa.ForeignKey("packing_orders.id", ondelete="CASCADE",
                                                          name="fk_packing_records_order_id"), nullable=False),
        sa.Column("employee_id", sa.Integer(), sa.ForeignKey("employees.id", name="fk_packing_records_employee_id"),
                  nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("corpus_mode", sa.String(20), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("area_m2", sa.Numeric(10, 3), nullable=False),
        sa.Column("pieces", sa.Integer(), nullable=False),
        sa.Column("share", sa.Numeric(6, 4), nullable=False),
        sa.Column("unit", sa.String(10), nullable=False),
        sa.Column("base_rate", sa.Integer(), nullable=False),
        sa.Column("adj_rate", sa.Integer(), nullable=False),
        sa.Column("time_zone", sa.String(10), nullable=False),
        sa.Column("base_amount", sa.Integer(), nullable=False),
        sa.Column("time_amount", sa.Integer(), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.UniqueConstraint("order_id", "employee_id", name="uq_packing_records_order_employee"),
    )
    op.create_index("ix_packing_records_employee_id", "packing_records", ["employee_id"])
    op.create_table(
        "packing_ratings", *_ts(),
        sa.Column("order_id", sa.Integer(), sa.ForeignKey("packing_orders.id", ondelete="CASCADE",
                                                          name="fk_packing_ratings_order_id"), nullable=False),
        sa.Column("rated_by", sa.Integer(), sa.ForeignKey("employees.id", name="fk_packing_ratings_rated_by"),
                  nullable=True),
        sa.Column("rating", sa.String(10), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("rated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("balance_month", sa.Date(), nullable=False),
        sa.UniqueConstraint("order_id", name="uq_packing_ratings_order_id"),
    )
    checklist = json.dumps(CHECKLIST, ensure_ascii=False).replace("'", "''")
    op.execute("INSERT INTO packing_settings (kind, base_price, done_list, checklist) VALUES "
               f"('fasad', 1500, 'dostavka qilinishi', '{checklist}'::jsonb), "
               f"('korpus', 0, 'korpus sklad', '{checklist}'::jsonb)")
    op.execute("UPDATE departments SET trello_start_list = 'sehga keldi' "
               "WHERE name = 'Korpus upakovka' AND module = 'fasad_sex'")
    op.execute("UPDATE departments SET trello_start_list = 'malyarka sklad' "
               "WHERE name = 'Fasad upakovka' AND module = 'fasad_sex'")

def downgrade() -> None:
    op.drop_table("packing_ratings")
    op.drop_index("ix_packing_records_employee_id", table_name="packing_records")
    op.drop_table("packing_records")
    op.drop_table("packing_settings")
    op.drop_column("packing_orders", "corpus_mode")
