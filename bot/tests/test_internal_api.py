"""Web panel -> bot boshqarish yo'li (`miniapp/internal.py`): kalitsiz/noto'g'ri
kalit/sir o'rnatilmagan -> 403, mebel xodimi -> 403, to'g'ri kalit -> admin
handleri PANEL_ADMIN bilan ishlaydi, `/active` holatni aniq o'rnatadi (toggle emas).

DB'ga ulanmaydi: handlerlar va `_is_mebel` soxtalashtiriladi, ilova localhost'da
ko'tariladi. `python tests/test_internal_api.py`.
"""

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import aiohttp  # noqa: E402
from aiohttp import web  # noqa: E402

from miniapp import internal  # noqa: E402
from utils.enums import Role  # noqa: E402

SECRET = "test-secret"
calls: list = []


async def fake_detail(request):
    calls.append(("detail", request["employee"].role, request["employee"].department_id))
    return web.json_response({"id": int(request.match_info["employee_id"])})


async def fake_update(request):
    calls.append(("update", await request.json()))  # body middleware'da o'qilgan bo'lsa ham qayta o'qiladi
    return web.json_response({"id": int(request.match_info["employee_id"])})


async def fake_deactivate(employee_id):
    calls.append(("deactivate", employee_id))


async def fake_reactivate(employee_id):
    calls.append(("reactivate", employee_id))


async def fake_is_mebel(employee_id, department_id=None):
    return employee_id == 13 or department_id == 99


async def _run() -> None:
    internal.admin.employee_detail = fake_detail
    internal.admin.update_employee = fake_update
    internal.employee_service.deactivate_employee = fake_deactivate
    internal.employee_service.reactivate_employee = fake_reactivate
    internal._is_mebel = fake_is_mebel
    internal.settings.web_session_secret = SECRET
    good = {internal.KEY_HEADER: internal.internal_key(SECRET)}

    runner = web.AppRunner(internal.create_internal_app())
    await runner.setup()
    site = web.TCPSite(runner, host="127.0.0.1", port=0)
    await site.start()
    url = f"http://127.0.0.1:{runner.addresses[0][1]}"
    try:
        async with aiohttp.ClientSession() as s:
            async def status(method, path, headers=None, json=None):
                async with s.request(method, url + path, headers=headers, json=json) as r:
                    return r.status

            assert await status("GET", "/employees/5") == 403  # kalitsiz
            assert await status("GET", "/employees/5", {internal.KEY_HEADER: "x" * 64}) == 403
            assert await status("GET", "/employees/5", {internal.KEY_HEADER: SECRET}) == 403  # xom sir kalit emas
            assert calls == []

            assert await status("GET", "/employees/5", good) == 200
            assert calls.pop() == ("detail", Role.ADMIN, None)

            assert await status("POST", "/employees/5", good, {"full_name": "A B"}) == 200
            assert calls.pop() == ("update", {"full_name": "A B"})

            assert await status("POST", "/employees/13", good, {"full_name": "A B"}) == 403  # mebel xodimi
            assert await status("POST", "/employees/5", good, {"department_id": 99}) == 403  # mebel bo'limiga
            assert calls == []

            assert await status("POST", "/employees/5/active", good, {"active": False}) == 200
            assert await status("POST", "/employees/5/active", good, {"active": False}) == 200
            assert calls == [("deactivate", 5), ("deactivate", 5)]  # ikki marta bosish qaytarib yoqmaydi
            calls.clear()
            assert await status("POST", "/employees/5/active", good, {"active": True}) == 200
            assert calls == [("reactivate", 5)]

            assert await status("POST", "/tasks/5/deadline", good, {}) == 404  # ro'yxatda yo'q yo'l

            internal.settings.web_session_secret = ""
            assert await status("GET", "/employees/5", {internal.KEY_HEADER: internal.internal_key("")}) == 403  # o'chiq
    finally:
        await runner.cleanup()
    print("test_internal_api: OK")


if __name__ == "__main__":
    asyncio.run(_run())
