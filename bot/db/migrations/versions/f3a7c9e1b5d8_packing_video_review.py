"""packing_orders.video_review — paket videosini rahbar tasdiqlaydi yoki rad etadi (2026-12-15, foydalanuvchi).

{"text": xabar matni, "msgs": [[chat_id, message_id, "caption"|"text", employee_id], ...], "workers": [employee_id, ...],
 "decision": null|"ok"|"no", "by": employee_id, "at": ISO} — tugmali xabarlar ro'yxati: kim birinchi hal qilsa,
hammasida tugma o'rniga kim hal qilgani yoziladi.

Revision ID: f3a7c9e1b5d8
Revises: e8c1a5d3f9b2
Create Date: 2026-12-15
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "f3a7c9e1b5d8"
down_revision = "e8c1a5d3f9b2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("packing_orders", sa.Column("video_review", JSONB, nullable=True))


def downgrade() -> None:
    op.drop_column("packing_orders", "video_review")
