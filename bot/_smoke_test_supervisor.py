"""Vaqtinchalik nazoratchi — rahbar yangi ekranlarni o'zi sinab ko'rishi uchun.

Sinovdan keyin o'chiriladi (pastdagi `delete()` ni ishga tushirish kifoya —
bu yozuvda vazifa/ball/brigada yo'q, ya'ni FK muammosi bo'lmaydi).

    .venv/Scripts/python _smoke_test_supervisor.py          # yaratish
    .venv/Scripts/python _smoke_test_supervisor.py delete   # o'chirish
"""

import asyncio
import sys

from core.database import async_session
from db.repositories import EmployeeRepository
from services import employee_service
from utils.enums import Role

NAME = "Nazoratchi TEST"
PHONE = "+998904172407"


async def create() -> None:
    async with async_session() as session:
        existing = await EmployeeRepository(session).get_by_phone_number(PHONE)
    if existing is not None:
        print(f"allaqachon mavjud: #{existing.id} {existing.full_name} "
              f"({existing.role.value}, tg={'bog`langan' if existing.telegram_id else 'YO`Q'})")
        return

    employee = await employee_service.create_employee(
        full_name=NAME,
        phone_number=PHONE,
        role=Role.SUPERVISOR,
        department_id=None,  # bo'limsiz = global, hammasini ko'radi
    )
    print(f"yaratildi: #{employee.id} {employee.full_name} · {employee.role.value} · {PHONE}")
    print("Endi IKKINCHI Telegram profilingizdan botga /start bosing va")
    print("kontaktni ulashing — tizim raqam bo'yicha o'zi bog'laydi.")


async def delete() -> None:
    async with async_session() as session:
        repo = EmployeeRepository(session)
        employee = await repo.get_by_phone_number(PHONE)
        if employee is None:
            print("topilmadi — allaqachon o'chirilgan")
            return
        employee_id, full_name = employee.id, employee.full_name
        await repo.delete(employee)
        await session.commit()
    print(f"o'chirildi: #{employee_id} {full_name}")


asyncio.run(delete() if len(sys.argv) > 1 and sys.argv[1] == "delete" else create())
