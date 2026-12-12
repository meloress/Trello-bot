"""Ta'minot moduli F1 — DB bilan oqim (reja: docs/superpowers/plans/2026-12-12-taminot-f1-poydevor.md).

Faqat lokal Postgres'da (bazani tozalaydi, shuning uchun faqat localhost'dagi `vz_test*`):

    TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:PORT/vz_test_supply   (oldin: python -m alembic upgrade head)
    .venv/Scripts/python tests/test_supply.py
"""

import asyncio
import os
import sys
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

TEST_DB = os.environ.get("TEST_DATABASE_URL")
if TEST_DB:
    parsed = urlparse(TEST_DB)
    assert parsed.hostname in ("127.0.0.1", "localhost") and parsed.path.lstrip("/").startswith("vz_test"), \
        "test_supply faqat localhost'dagi vz_test* bazani tozalaydi"
    os.environ["DATABASE_URL"] = TEST_DB  # config importidan OLDIN

from sqlalchemy import text  # noqa: E402
from sqlalchemy.exc import DBAPIError, IntegrityError  # noqa: E402

from core.database import async_session  # noqa: E402

CLEAN = ("ALTER TABLE supply_audit DISABLE TRIGGER supply_audit_readonly; "
         "DELETE FROM supply_audit; ALTER TABLE supply_audit ENABLE TRIGGER supply_audit_readonly; "
         "DELETE FROM catalog_price_history; DELETE FROM catalog_items; DELETE FROM supply_roles; "
         "DELETE FROM supply_orders; DELETE FROM order_topics; "
         "DELETE FROM employees WHERE full_name LIKE 'TST %'")


async def clean():
    async with async_session() as s:
        for stmt in CLEAN.split("; "):
            await s.execute(text(stmt))
        await s.commit()


async def db_audit_append_only():
    await clean()
    async with async_session() as s:
        await s.execute(text("INSERT INTO supply_audit (entity, action) VALUES ('test', 'create')"))
        await s.commit()
    for stmt in ("UPDATE supply_audit SET reason = 'x'", "DELETE FROM supply_audit"):
        async with async_session() as s:
            try:
                await s.execute(text(stmt))
                await s.commit()
            except DBAPIError as exc:
                assert "faqat yoziladi" in str(exc), exc
            else:
                raise AssertionError(f"audit o'zgardi: {stmt}")
    async with async_session() as s:
        assert (await s.execute(text("SELECT count(*) FROM supply_audit WHERE reason IS NULL"))).scalar() == 1

    async with async_session() as s:
        await s.execute(text("INSERT INTO catalog_items (kind, name, unit) VALUES ('kromka', 'Кромка 19,2', 'm')"))
        await s.commit()
    async with async_session() as s:
        try:
            await s.execute(text("INSERT INTO catalog_items (kind, name, unit) VALUES ('kromka', 'КРОМКА 19,2', 'm')"))
            await s.commit()
        except IntegrityError:
            pass
        else:
            raise AssertionError("katalogda takror nom o'tib ketdi")
    print("  audit faqat yoziladi, katalog takrori rad etiladi")


async def main():
    if not TEST_DB:
        print("test_supply: o'tkazildi (TEST_DATABASE_URL yo'q)")
        return
    await db_audit_append_only()
    print("test_supply: OK")


if __name__ == "__main__":
    asyncio.run(main())
