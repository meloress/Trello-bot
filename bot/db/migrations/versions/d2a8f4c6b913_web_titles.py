"""web_titles + web_employee_titles — web panelda qo'shiladigan lavozimlar ("Haydovchi", "Buxgalter")

Lavozim — faqat nom: har biri 6 ta roldan biri "kabi ishlaydi" (`role`), xodimning `employees.role`
ustuni o'sha rol bo'lib qoladi, shuning uchun botlar hech narsani bilishi shart emas. Bot bu
jadvallarni o'qimaydi (modeli yo'q); env.py `web_` prefiksini autogenerate'dan yashiradi.

Revision ID: d2a8f4c6b913
Revises: c7e3a9f1d2b4
Create Date: 2026-12-09
"""
from alembic import op
import sqlalchemy as sa

revision = "d2a8f4c6b913"
down_revision = "c7e3a9f1d2b4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "web_titles",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("uq_web_titles_name", "web_titles", [sa.text("lower(name)")], unique=True)
    op.create_table(
        "web_employee_titles",
        sa.Column("employee_id", sa.Integer(),
                  sa.ForeignKey("employees.id", name="fk_web_employee_titles_employee_id", ondelete="CASCADE"),
                  primary_key=True),
        sa.Column("title_id", sa.Integer(),
                  sa.ForeignKey("web_titles.id", name="fk_web_employee_titles_title_id", ondelete="CASCADE"),
                  nullable=False),
    )


def downgrade() -> None:
    op.drop_table("web_employee_titles")
    op.drop_index("uq_web_titles_name", table_name="web_titles")
    op.drop_table("web_titles")
