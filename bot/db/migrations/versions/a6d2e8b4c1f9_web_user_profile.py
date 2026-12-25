"""web_users: display_name, photo, photo_at — har kim panelda o'ziga ism va rasm qo'yadi (2026-12-25, foydalanuvchi).

Login va full_name (asl ism) o'zgarmaydi: zakaz, ball va jurnal asl ismga bog'langan, rahbar ham shuni ko'radi.
photo — 320x320 JPEG (≤70 KB, brauzer qirqib yuboradi). Faqat web/ ishlatadi.

Revision ID: a6d2e8b4c1f9
Revises: f3a7c9e1b5d8
Create Date: 2026-12-25
"""

import sqlalchemy as sa
from alembic import op

revision = "a6d2e8b4c1f9"
down_revision = "f3a7c9e1b5d8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("web_users", sa.Column("display_name", sa.String(40), nullable=True))
    op.add_column("web_users", sa.Column("photo", sa.LargeBinary(), nullable=True))
    op.add_column("web_users", sa.Column("photo_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("web_users", "photo_at")
    op.drop_column("web_users", "photo")
    op.drop_column("web_users", "display_name")
