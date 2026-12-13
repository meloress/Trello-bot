"""web_audit_log faqat yoziladi (2026-12-13, xavfsizlik auditi M-5): UPDATE/DELETE trigger bilan rad etiladi —
supply_audit'dagi kabi. Panel jurnalga faqat INSERT qiladi (web/src/audit.js), shuning uchun hech narsa buzilmaydi.

Eslatma: superuser (yoki jadval egasi) triggerni o'chira oladi — to'liq himoya ilova minimal huquqli rol bilan
ulanganda (audit H-1, 4-bosqich).

Revision ID: e8c1a5d3f9b2
Revises: d4b9e2f7a1c6
Create Date: 2026-12-13
"""

from alembic import op

revision = "e8c1a5d3f9b2"
down_revision = "d4b9e2f7a1c6"
branch_labels = None
depends_on = None

UPGRADE = """
CREATE FUNCTION web_audit_log_readonly() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'web_audit_log faqat yoziladi'; END $$ LANGUAGE plpgsql;
CREATE TRIGGER web_audit_log_readonly BEFORE UPDATE OR DELETE ON web_audit_log
FOR EACH ROW EXECUTE FUNCTION web_audit_log_readonly();
CREATE TRIGGER web_audit_log_no_truncate BEFORE TRUNCATE ON web_audit_log
FOR EACH STATEMENT EXECUTE FUNCTION web_audit_log_readonly();
"""
DOWNGRADE = """
DROP TRIGGER web_audit_log_no_truncate ON web_audit_log;
DROP TRIGGER web_audit_log_readonly ON web_audit_log;
DROP FUNCTION web_audit_log_readonly();
"""


def upgrade() -> None:
    for sql in UPGRADE.split(";\n"):  # asyncpg: bitta so'rov — bitta buyruq
        if sql.strip():
            op.execute(sql)


def downgrade() -> None:
    for sql in DOWNGRADE.split(";\n"):
        if sql.strip():
            op.execute(sql)
