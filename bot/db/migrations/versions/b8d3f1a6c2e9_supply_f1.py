"""Ta'minot moduli F1 (2026-12-13, TZ_Melores_Ezza_platforma.md): supply_orders / supply_roles /
supply_audit (faqat yoziladi — trigger) / catalog_items / catalog_price_history. Faqat Melores.

Revision ID: b8d3f1a6c2e9
Revises: f1c7b3e9a2d4
Create Date: 2026-12-13
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "b8d3f1a6c2e9"
down_revision = "f1c7b3e9a2d4"
branch_labels = None
depends_on = None


def _ts():
    return [sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False)]


def _employee(name, table, nullable=True, ondelete=None):
    return sa.Column(name, sa.Integer(), sa.ForeignKey("employees.id", ondelete=ondelete, name=f"fk_{table}_{name}"),
                     nullable=nullable)


def upgrade() -> None:
    op.create_table(
        "supply_orders", *_ts(),
        sa.Column("number", sa.String(10), nullable=False),
        sa.Column("title", sa.String(255), nullable=True),
        sa.Column("client", sa.String(200), nullable=True),
        sa.Column("seller_name", sa.String(100), nullable=True),
        _employee("seller_id", "supply_orders"),
        sa.Column("seller_manual", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("card_ids", postgresql.ARRAY(sa.String(40)), nullable=False, server_default="{}"),
        sa.Column("stage", sa.String(20), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("number", name="uq_supply_orders_number"),
    )
    op.create_index("ix_supply_orders_seller_id", "supply_orders", ["seller_id"])
    op.create_table(
        "supply_roles", *_ts(),
        _employee("employee_id", "supply_roles", nullable=False, ondelete="CASCADE"),
        sa.Column("role", sa.String(20), nullable=False),
        sa.UniqueConstraint("employee_id", "role", name="uq_supply_roles_employee_role"),
    )
    op.create_table(
        "supply_audit", *_ts(),
        _employee("actor_id", "supply_audit"),
        sa.Column("actor_label", sa.String(100), nullable=True),
        sa.Column("entity", sa.String(30), nullable=False),
        sa.Column("entity_id", sa.Integer(), nullable=True),
        sa.Column("action", sa.String(30), nullable=False),
        sa.Column("before", postgresql.JSONB(), nullable=True),
        sa.Column("after", postgresql.JSONB(), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
    )
    op.create_index("ix_supply_audit_entity", "supply_audit", ["entity", "entity_id"])
    op.execute(
        "CREATE FUNCTION supply_audit_readonly() RETURNS trigger AS $$ "
        "BEGIN RAISE EXCEPTION 'supply_audit faqat yoziladi'; END $$ LANGUAGE plpgsql"
    )
    op.execute(
        "CREATE TRIGGER supply_audit_readonly BEFORE UPDATE OR DELETE ON supply_audit "
        "FOR EACH ROW EXECUTE FUNCTION supply_audit_readonly()"
    )
    op.create_table(
        "catalog_items", *_ts(),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("code", sa.String(50), nullable=True),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("unit", sa.String(10), nullable=False),
        sa.Column("price", sa.Numeric(14, 2), nullable=True),
        sa.Column("supplier", sa.String(120), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("note", sa.Text(), nullable=True),
    )
    op.create_index("uq_catalog_items_kind_name_unit", "catalog_items",
                    ["kind", sa.text("lower(name)"), "unit"], unique=True)
    op.create_table(
        "catalog_price_history", *_ts(),
        sa.Column("item_id", sa.Integer(), sa.ForeignKey("catalog_items.id", ondelete="CASCADE",
                                                         name="fk_catalog_price_history_item_id"), nullable=False),
        sa.Column("old_price", sa.Numeric(14, 2), nullable=True),
        sa.Column("new_price", sa.Numeric(14, 2), nullable=True),
        _employee("actor_id", "catalog_price_history"),
        sa.Column("actor_label", sa.String(100), nullable=True),
    )
    op.create_index("ix_catalog_price_history_item_id", "catalog_price_history", ["item_id"])


def downgrade() -> None:
    op.drop_table("catalog_price_history")
    op.drop_index("uq_catalog_items_kind_name_unit", table_name="catalog_items")
    op.drop_table("catalog_items")
    op.execute("DROP TRIGGER supply_audit_readonly ON supply_audit")
    op.execute("DROP FUNCTION supply_audit_readonly()")
    op.drop_table("supply_audit")
    op.drop_table("supply_roles")
    op.drop_index("ix_supply_orders_seller_id", table_name="supply_orders")
    op.drop_table("supply_orders")
