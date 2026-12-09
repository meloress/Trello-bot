"""packing_orders.kind — korpus va fasad upakovkasi bitta zakaz raqamida alohida

Bir zakazning korpusi ham, FASADI ham bir xil raqam bilan keladi (2600 korpus +
"FASAD 2600"). Avval `order_number` yagona edi — fasad ro'yxati korpusnikini
almashtirib yuborardi. Endi yagona: (order_number, kind). Eski qatorlar — korpus.

Revision ID: b4f2d9e6a1c8
Revises: e7a1c3b5d920
Create Date: 2026-12-09
"""
from alembic import op
import sqlalchemy as sa

revision = "b4f2d9e6a1c8"
down_revision = "e7a1c3b5d920"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("packing_orders", sa.Column("kind", sa.String(10), nullable=False, server_default="korpus"))
    op.drop_constraint("uq_packing_orders_order_number", "packing_orders", type_="unique")
    op.create_unique_constraint("uq_packing_orders_number_kind", "packing_orders", ["order_number", "kind"])


def downgrade() -> None:
    op.drop_constraint("uq_packing_orders_number_kind", "packing_orders", type_="unique")
    op.execute("DELETE FROM packing_orders WHERE kind <> 'korpus'")
    op.create_unique_constraint("uq_packing_orders_order_number", "packing_orders", ["order_number"])
    op.drop_column("packing_orders", "kind")
