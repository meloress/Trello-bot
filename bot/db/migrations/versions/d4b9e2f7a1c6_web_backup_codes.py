"""web_backup_codes — web panel 2FA zaxira kodlari (2026-12-13, xavfsizlik auditi M-1).

Har login uchun 10 ta bir martalik kod, bazada faqat sha256 (kodning o'zi saqlanmaydi). Bot bu jadvalni
o'qimaydi (modeli yo'q); env.py `web_` prefiksini autogenerate'dan yashiradi.

Revision ID: d4b9e2f7a1c6
Revises: b8d3f1a6c2e9
Create Date: 2026-12-13
"""

from alembic import op

revision = "d4b9e2f7a1c6"
down_revision = "b8d3f1a6c2e9"
branch_labels = None
depends_on = None

UPGRADE = """
CREATE TABLE web_backup_codes (
    id         serial PRIMARY KEY,
    user_id    integer NOT NULL REFERENCES web_users(id) ON DELETE CASCADE,
    code_hash  varchar(64) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    used_at    timestamptz
);
CREATE INDEX ix_web_backup_codes_user ON web_backup_codes (user_id) WHERE used_at IS NULL;
"""
DOWNGRADE = "DROP TABLE web_backup_codes;"


def upgrade() -> None:
    for sql in UPGRADE.split(";\n"):  # asyncpg: bitta so'rov — bitta buyruq
        if sql.strip():
            op.execute(sql)


def downgrade() -> None:
    for sql in DOWNGRADE.split(";\n"):
        if sql.strip():
            op.execute(sql)
