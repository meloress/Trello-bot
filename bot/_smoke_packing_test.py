"""Upakovka QR sinovi (2026-12-15, foydalanuvchi): test akkaunt + faqat unga topshirilgan TEST zakaz.

    python _smoke_packing_test.py setup     # 178 = «Test upakovka» (bo'limsiz ishchi), zakaz 9901 (korpus)
    python _smoke_packing_test.py status
    python _smoke_packing_test.py cleanup   # zakaz 9901 va uning skan/pul yozuvlari o'chadi, 178 yana o'chiriladi

Zakazning Trello kartasi va holdi yo'q: ball yozilmaydi, karta ko'chmaydi. «Tayyor» bosilsa pul yozuvi (packing_records)
va rahbar/kuzatuvchilarga «Qadoqlandi» xabari ketadi — cleanup yozuvni o'chiradi.
"""
import asyncio
import sys

from sqlalchemy import delete, select

from core.database import async_session
from db.models.packing import PackingOrder, PackingPart, PackingRecord, PackingScan
from services import employee_service, packing_service

EMPLOYEE_ID = 178
NUMBER = "9901"
TITLE = "TEST — upakovka sinovi (9901)"
PARTS = [
    dict(block=1, position=1, name="Yon devor", length=720, width=560, thickness=16, material="LDSP Oq 16", quantity=2),
    dict(block=1, position=2, name="Tom", length=800, width=560, thickness=16, material="LDSP Oq 16", quantity=1),
    dict(block=1, position=3, name="Polka", length=760, width=520, thickness=16, material="LDSP Oq 16", quantity=3),
    dict(block=2, position=1, name="Eshik", length=716, width=396, thickness=16, material="LDSP Oq 16", quantity=2),
    dict(block=2, position=2, name="Orqa devor", length=796, width=716, thickness=3, material="DVP 3", quantity=1),
]


async def _order(session):
    return await session.scalar(select(PackingOrder).where(PackingOrder.order_number == NUMBER, PackingOrder.kind == "korpus"))


async def setup():
    await employee_service.update_employee(EMPLOYEE_ID, full_name="Test upakovka", department_id=None, is_active=True)
    res = await packing_service.save_list(None, NUMBER, f"AA{NUMBER}_TEST.xlsx", PARTS, kind="korpus")
    async with async_session() as session:
        order = await _order(session)
        order.card_name = TITLE
        order.assignee_ids = [EMPLOYEE_ID]
        await session.commit()
        print("setup:", res.status, "order id", order.id, "pieces", res.pieces)


async def status():
    async with async_session() as session:
        order = await _order(session)
        if order is None:
            return print("zakaz yo'q")
        parts = (await session.scalars(select(PackingPart).where(PackingPart.order_id == order.id).order_by(PackingPart.block, PackingPart.position))).all()
        print(order.id, order.card_name, "assignees", order.assignee_ids, "mode", order.corpus_mode, "packed", order.packed_at)
        for p in parts:
            print(f"  {p.block:02d}-{p.position:02d} {p.name}: {p.scanned}/{p.quantity}")


async def cleanup():
    async with async_session() as session:
        order = await _order(session)
        if order is not None:
            part_ids = select(PackingPart.id).where(PackingPart.order_id == order.id)
            await session.execute(delete(PackingScan).where(PackingScan.part_id.in_(part_ids)))
            await session.execute(delete(PackingRecord).where(PackingRecord.order_id == order.id))
            await session.execute(delete(PackingPart).where(PackingPart.order_id == order.id))
            await session.delete(order)
            await session.commit()
    await employee_service.update_employee(EMPLOYEE_ID, is_active=False)
    print("cleanup: tayyor")


async def reset():
    """Qayta sinash: skanlar, pul yozuvi va «qadoqlandi» o'chadi, ro'yxat va topshiriq qoladi."""
    from sqlalchemy import update
    from db.models.packing import PackingRating
    async with async_session() as session:
        order = await _order(session)
        part_ids = select(PackingPart.id).where(PackingPart.order_id == order.id)
        await session.execute(delete(PackingScan).where(PackingScan.part_id.in_(part_ids)))
        await session.execute(delete(PackingRecord).where(PackingRecord.order_id == order.id))
        await session.execute(delete(PackingRating).where(PackingRating.order_id == order.id))
        await session.execute(update(PackingPart).where(PackingPart.order_id == order.id).values(scanned=0))
        order.packed_at = None
        await session.commit()
    print("reset: tayyor")


if __name__ == "__main__":
    asyncio.run({"setup": setup, "status": status, "cleanup": cleanup, "reset": reset}[sys.argv[1]]())
