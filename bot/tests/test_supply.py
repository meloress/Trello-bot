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
from db.models import Employee, OrderTopic  # noqa: E402
from utils.enums import Role  # noqa: E402

ACTOR = (None, "test")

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


async def emp(name, role=Role.SELLER):
    async with async_session() as s:
        e = Employee(full_name=f"TST {name}", role=role, is_active=True)
        s.add(e)
        await s.commit()
        return e


async def topic(card, number, seller, finished=None):
    async with async_session() as s:
        s.add(OrderTopic(card_id=card, order_number=number, thread_id=1, finished_at=finished,
                         view={"number": number, "title": f"{number} Ali aka Chilonzor kuxnya", "seller": seller,
                               "current": "KROY"}))
        await s.commit()


async def audit_count(entity, action=None):
    q = "SELECT count(*) FROM supply_audit WHERE entity = :e" + (" AND action = :a" if action else "")
    async with async_session() as s:
        return (await s.execute(text(q), {"e": entity, "a": action})).scalar()


async def sync_creates_one_row_per_number():
    from services import supply_service
    await clean()
    seller = await emp("Abdurahim Qodirov")
    await topic("c1", "2700", "Abdurahm")
    await topic("c2", "2700", "Abdurahm")
    await supply_service.sync_orders()
    async with async_session() as s:
        rows = (await s.execute(text("SELECT seller_id, card_ids, client, stage FROM supply_orders"))).all()
    assert len(rows) == 1, rows
    assert rows[0].seller_id == seller.id and sorted(rows[0].card_ids) == ["c1", "c2"], rows
    assert rows[0].client == "Ali aka Chilonzor" and rows[0].stage == "KROY", rows
    assert await audit_count("order", "create") == 1
    assert await supply_service.sync_orders() == 0  # o'zgarish yo'q — qayta yozilmaydi
    print("  bitta raqam = bitta zakaz, \"Abdurahm\" topildi")


async def manual_seller_survives_sync():
    from services import supply_service
    await clean()
    await emp("Abdurahim Qodirov")
    other = await emp("Husniddin Latipov")
    await topic("c1", "2700", "Abdurahm")
    await supply_service.sync_orders()
    async with async_session() as s:
        order_id = (await s.execute(text("SELECT id FROM supply_orders"))).scalar()
    await supply_service.set_order_seller(order_id, other.id, ACTOR)
    await supply_service.sync_orders()
    async with async_session() as s:
        assert (await s.execute(text("SELECT seller_id FROM supply_orders"))).scalar() == other.id
    print("  qo'lda qo'yilgan sotuvchi sinxrondan keyin ham turadi")


async def seller_sees_only_own():
    from services import supply_service
    await clean()
    a, b = await emp("Abdurahim Qodirov"), await emp("Husniddin Latipov")
    fin = await emp("Moliya Ayol", Role.WORKER)
    await supply_service.set_roles(fin.id, ["finance"], ACTOR)
    await topic("c1", "2700", "Abdurahm")
    await topic("c2", "2701", "Husniddin")
    await supply_service.sync_orders()
    own = await supply_service.list_orders(a)
    assert [o["number"] for o in own] == ["2700"], own
    b_order = (await supply_service.list_orders(b))[0]
    assert await supply_service.order_detail(a, b_order["id"]) is None
    assert {o["number"] for o in await supply_service.list_orders(fin)} == {"2700", "2701"}
    try:
        await supply_service.set_roles(fin.id, ["boss"], ACTOR)
    except ValueError:
        pass
    else:
        raise AssertionError("noma'lum rol o'tdi")
    assert await supply_service.roles_of(fin.id) == {"finance"}
    print("  sotuvchi faqat o'zinikini ko'radi, moliyachi hammasini")


async def price_history_only_on_price_change():
    from services import supply_service
    await clean()
    item = await supply_service.save_catalog_item(
        {"kind": "furnitura", "name": "Petlya", "unit": "dona", "price": "1000"}, ACTOR)
    await supply_service.save_catalog_item({"name": "Petlya Blum"}, ACTOR, item["id"])
    await supply_service.save_catalog_item({"price": "1200"}, ACTOR, item["id"])
    async with async_session() as s:
        hist = (await s.execute(text("SELECT old_price, new_price FROM catalog_price_history"))).all()
    assert [(str(h.old_price), str(h.new_price)) for h in hist] == [("1000.00", "1200.00")], hist
    assert await audit_count("catalog") == 3
    await supply_service.save_catalog_item({"price": "1 200,00", "name": "Petlya Blum"}, ACTOR, item["id"])
    assert await audit_count("catalog") == 3  # o'zgarishsiz saqlash — audit yo'q
    try:
        await supply_service.save_catalog_item({"kind": "furnitura", "name": "petlya blum", "unit": "dona"}, ACTOR)
    except ValueError as exc:
        assert "katalogda bor" in str(exc)
    else:
        raise AssertionError("takror nom o'tdi")
    print("  narx tarixi faqat narx o'zgarganda yoziladi")


async def import_updates_and_reports_errors():
    from services import supply_service
    await clean()
    csv_text = "tur;nomi;birlik;narx\nkromka;Кромка 19,2;m;1 500,50\nkromka;X;sht;1\nyo'q;Y;m;1\n"
    res = await supply_service.import_catalog(csv_text, ACTOR)
    assert res["added"] == 1 and res["updated"] == 0 and len(res["errors"]) == 2, res
    res = await supply_service.import_catalog("tur;nomi;birlik;narx\nkromka;КРОМКА 19,2;m;5\n", ACTOR)
    assert res == {"added": 0, "updated": 1, "errors": []}, res
    res = await supply_service.import_catalog("tur;nomi;birlik;narx\nkromka;Кромка 19,2;m;\n", ACTOR)
    async with async_session() as s:
        assert str((await s.execute(text("SELECT price FROM catalog_items"))).scalar()) == "5.00"
    print("  import: yangilaydi, xatolarni aytadi, bo'sh narx eskisini o'chirmaydi")


async def main():
    if not TEST_DB:
        print("test_supply: o'tkazildi (TEST_DATABASE_URL yo'q)")
        return
    await db_audit_append_only()
    await sync_creates_one_row_per_number()
    await manual_seller_survives_sync()
    await seller_sees_only_own()
    await price_history_only_on_price_change()
    await import_updates_and_reports_errors()
    print("test_supply: OK")


if __name__ == "__main__":
    asyncio.run(main())
