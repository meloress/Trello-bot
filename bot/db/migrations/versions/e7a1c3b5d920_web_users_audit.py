"""web_users + web_audit_log — web panelga shaxsiy loginlar va "kim nima qildi" jurnali

Bot bu jadvallarni o'qimaydi (modeli yo'q); faqat web/ ishlatadi. env.py `web_` prefiksini
autogenerate'dan yashiradi.

Revision ID: e7a1c3b5d920
Revises: c5d1e8a3f2b7
Create Date: 2026-12-07
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "e7a1c3b5d920"
down_revision = "c5d1e8a3f2b7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "web_users",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("login", sa.String(32), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("full_name", sa.String(255), nullable=False),
        sa.Column("employee_id", sa.Integer(), sa.ForeignKey("employees.id", name="fk_web_users_employee_id"), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("pages", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("actions", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("token_version", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("must_change_password", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("uq_web_users_login", "web_users", [sa.text("lower(login)")], unique=True)
    op.create_index("uq_web_users_employee_id", "web_users", ["employee_id"], unique=True)

    op.create_table(
        "web_audit_log",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("login", sa.String(32), nullable=False),
        sa.Column("action", sa.String(40), nullable=False),
        sa.Column("target", sa.Text(), nullable=False, server_default=""),
        sa.Column("details", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.create_index("ix_web_audit_log_at", "web_audit_log", ["at"])


def downgrade() -> None:
    op.drop_table("web_audit_log")
    op.drop_index("uq_web_users_employee_id", table_name="web_users")
    op.drop_index("uq_web_users_login", table_name="web_users")
    op.drop_table("web_users")
