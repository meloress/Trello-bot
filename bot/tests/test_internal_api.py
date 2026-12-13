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


async def fake_is_mebel(employee_id=None, department_ids=(), rule_id=None):
    deps = {int(d) for d in department_ids if d not in (None, "")}  # haqiqiysi kabi: noto'g'ri id -> ValueError
    return employee_id == 13 or 99 in deps or 77 in deps or rule_id == 55


def named(tag):
    async def handler(request):
        body = await request.json() if request.method != "DELETE" else None  # handlerlar kabi to.g.ridan-to.g.ri
        calls.append((tag, dict(request.match_info), body, request["employee"].role))
        return web.json_response({"ok": True})
    return handler


def check_department_fields() -> None:
    f = internal.department_fields
    assert f({}, creating=True)[1]  # nomsiz yaratilmaydi
    assert f({"name": "   "}, creating=False)[1]  # nom bo'shatilmaydi
    assert f({"default_sla_hours": 24}, creating=False) == ({"default_sla_hours": 24}, None)  # nomsiz tahrir — mumkin
    ok, error = f({"name": "  Raspil  ", "trello_label": " muborak ", "trello_start_list": "", "default_sla_hours": "48",
                   "silent_penalty": True, "is_hidden": False, "telegram_chat_id": " -1001 ",
                   "module": "mebel", "next_department_id": 3}, creating=True)
    assert error is None
    assert ok == {"name": "Raspil", "trello_label": "muborak", "trello_start_list": None, "default_sla_hours": 48,
                  "silent_penalty": True, "is_hidden": False, "telegram_chat_id": "-1001"}  # module/zanjir e'tiborsiz
    assert f({"default_sla_hours": None}, creating=False) == ({"default_sla_hours": None}, None)  # reja olib tashlanadi
    assert f({"default_sla_hours": ""}, creating=False) == ({"default_sla_hours": None}, None)
    for bad in (0, -5, 1.5, "abc", True, 24 * 365 + 1):
        assert f({"default_sla_hours": bad}, creating=False)[1], bad
    assert f({"telegram_chat_id": "guruh"}, creating=False)[1]
    assert f({"trello_label": "x" * 51}, creating=False)[1]
    assert f({"name": 5}, creating=False)[1]
    assert f({"silent_penalty": "ha"}, creating=False)[1]


async def _run() -> None:
    internal.admin.employee_detail = fake_detail
    internal.admin.update_employee = fake_update
    internal.employee_service.deactivate_employee = fake_deactivate
    internal.employee_service.reactivate_employee = fake_reactivate
    internal._is_mebel = fake_is_mebel
    internal.create_department = named("dept.create")
    internal.update_department = named("dept.update")
    for name in ("delete_department", "update_settings", "add_reminder", "edit_reminder", "delete_reminder",
                 "create_penalty_rule", "update_penalty_rule", "delete_penalty_rule"):
        setattr(internal.admin, name, named(name))
    async def fake_assign(bot, order_id, ids):
        calls.append(("assign", order_id, ids))
        return ("packed", []) if order_id == 9 else ("ok", ids)

    internal.packing_service.assign = fake_assign

    async def fake_rate(order_id, rating, rated_by, *, replace=False):
        calls.append(("rate", order_id, rating, rated_by, replace))
        if rating not in ("bonus", "norm", "bad"):
            return "bad_rating", 0
        return ("not_found", 0) if order_id == 9 else ("ok", 500)

    internal.packing_service.rate = fake_rate

    async def fake_save_item(data, actor, item_id=None):
        calls.append(("item", item_id, data, actor))
        if item_id == 9:
            raise LookupError(9)
        if data.get("name") == "dup":
            raise ValueError("Bu nom katalogda bor")
        return {"id": item_id or 1, **data}

    async def fake_import(text, actor):
        calls.append(("import", text, actor))
        return {"added": 1, "updated": 0, "errors": []}

    async def fake_set_roles(employee_id, roles, actor):
        calls.append(("roles", employee_id, roles))
        if "boss" in roles:
            raise ValueError("Noma'lum rol: boss")
        return set(roles)

    async def fake_seller(order_id, seller_id, actor):
        calls.append(("seller", order_id, seller_id))

    svc = internal.supply_service
    svc.save_catalog_item, svc.import_catalog, svc.set_roles, svc.set_order_seller = (
        fake_save_item, fake_import, fake_set_roles, fake_seller)
    internal.settings.web_session_secret = SECRET
    good = {internal.KEY_HEADER: internal.internal_key(SECRET)}

    sent: list = []
    markups: list = []  # «Bu men emasman» tugmasi (2026-12-13)

    async def fake_admins():
        return [111, 222]

    async def fake_send(bot, chat_id, text, *, reply_markup=None, report_block=True):
        sent.append((bot, chat_id, text, report_block))
        markups.append(reply_markup.inline_keyboard[0][0].callback_data if reply_markup else None)
        return chat_id == 111

    internal._admin_chat_ids = fake_admins

    class FakeEmployees:
        def __init__(self, session):
            pass

        async def get_by_id(self, employee_id):
            from types import SimpleNamespace as NS
            return {7: NS(id=7, is_active=True, telegram_id=777), 8: NS(id=8, is_active=True, telegram_id=None),
                    9: NS(id=9, is_active=False, telegram_id=999)}.get(employee_id)

    class FakeSession:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

    internal.EmployeeRepository = FakeEmployees
    internal.async_session = FakeSession
    internal.notification_service._send = fake_send
    app = internal.create_internal_app()
    app["bot"] = "BOT"
    runner = web.AppRunner(app)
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
            calls.clear()

            # Bo'limlar, sozlamalar, eslatmalar, jarima jadvali (2026-12-09)
            assert await status("POST", "/departments", {}, {"name": "X"}) == 403  # kalitsiz
            assert await status("POST", "/departments", good, {"name": "X"}) == 200
            assert await status("POST", "/departments/5", good, {"name": "Y"}) == 200
            assert await status("DELETE", "/departments/5", good) == 200
            assert await status("POST", "/settings", good, {"report_time": "20:00"}) == 200
            assert await status("POST", "/reminders", good, {"time": "09:00", "urgency": "info"}) == 200
            assert await status("PUT", "/reminders/0", good, {"time": "10:00", "urgency": "info"}) == 200
            assert await status("DELETE", "/reminders/0", good) == 200
            assert await status("POST", "/penalty-rules", good, {"min_hours_late": 0, "score": -1}) == 200
            assert await status("POST", "/penalty-rules/7", good, {"min_hours_late": 0, "score": -1}) == 200
            assert await status("DELETE", "/penalty-rules/7", good) == 200
            assert [c[0] for c in calls] == ["dept.create", "dept.update", "delete_department", "update_settings",
                                             "add_reminder", "edit_reminder", "delete_reminder", "create_penalty_rule",
                                             "update_penalty_rule", "delete_penalty_rule"]
            assert all(c[3] == Role.ADMIN for c in calls)
            assert calls[1][1] == {"department_id": "5"} and calls[1][2] == {"name": "Y"}  # body qayta o'qiladi
            calls.clear()

            # Muzlatilgan Fasad seh (mebel): bo'limi, uning jarima qoidasi va unga qoida qo'shish — 403
            assert await status("POST", "/departments/77", good, {"name": "Y"}) == 403
            assert await status("DELETE", "/departments/77", good) == 403
            assert await status("POST", "/penalty-rules/55", good, {"min_hours_late": 0, "score": -1}) == 403
            assert await status("DELETE", "/penalty-rules/55", good) == 403
            assert await status("POST", "/penalty-rules", good, {"department_id": 99, "min_hours_late": 0, "score": -1}) == 403
            assert await status("POST", "/penalty-rules/7", good, {"department_id": 77, "min_hours_late": 0, "score": -1}) == 403
            assert await status("POST", "/penalty-rules", good, {"department_id": "abc", "score": -1}) == 400
            async with s.post(url + "/departments/5", headers={**good, "Content-Type": "application/json"}, data="{bad") as r:
                assert r.status == 400  # buzuq JSON
            async with s.post(url + "/departments/5", headers=good, json=[1, 2]) as r:
                assert r.status == 400  # obyekt emas
            assert calls == []

            # Upakovka zakazini topshirish (2026-12-12)
            assert await status("POST", "/packing/orders/3/assignees", {}, {"employee_ids": [5]}) == 403  # kalitsiz
            assert calls == []
            for bad in ({}, {"employee_ids": "5"}, {"employee_ids": [True]}, {"employee_ids": ["5"]},
                        {"employee_ids": list(range(31))}):
                assert await status("POST", "/packing/orders/3/assignees", good, bad) == 400, bad
            assert calls == []
            assert await status("POST", "/packing/orders/3/assignees", good, {"employee_ids": [5, 6]}) == 200
            assert await status("POST", "/packing/orders/3/assignees", good, {"employee_ids": []}) == 200  # hammaga qaytadi
            assert await status("POST", "/packing/orders/9/assignees", good, {"employee_ids": [5]}) == 409
            assert calls == [("assign", 3, [5, 6]), ("assign", 3, []), ("assign", 9, [5])]
            calls.clear()

            # Brigadir bahosini admin tuzatadi (2026-12-12) — har doim replace=True
            assert await status("POST", "/packing/orders/3/rating", {}, {"rating": "bad"}) == 403  # kalitsiz
            assert await status("POST", "/packing/orders/3/rating", good, {"rating": "bad", "rated_by": "x"}) == 400
            assert await status("POST", "/packing/orders/3/rating", good, {"rating": "zo'r"}) == 400
            assert await status("POST", "/packing/orders/3/rating", good, {"rating": "bad", "rated_by": 4}) == 200
            assert await status("POST", "/packing/orders/9/rating", good, {"rating": "norm"}) == 404
            assert calls == [("rate", 3, "zo'r", None, True), ("rate", 3, "bad", 4, True), ("rate", 9, "norm", None, True)]
            calls.clear()

            # Ta'minot (F1): kalitsiz 403, xato kirish 400, takror nom 409, yo'q element 404
            for path in ("/supply/catalog", "/supply/catalog/1", "/supply/catalog/import", "/supply/roles/5",
                         "/supply/orders/3/seller"):
                assert await status("POST", path, {}, {"roles": []}) == 403, path  # kalitsiz
            assert calls == []
            item = {"kind": "kromka", "name": "K", "unit": "m", "price": "1", "module": "x", "actor_label": "ali"}
            assert await status("POST", "/supply/catalog", good, item) == 200
            assert await status("POST", "/supply/catalog", good, {**item, "name": "dup"}) == 409
            assert await status("POST", "/supply/catalog/9", good, {"price": "2"}) == 404
            assert calls[0] == ("item", None, {"kind": "kromka", "name": "K", "unit": "m", "price": "1"}, (None, "web: ali"))
            calls.clear()
            assert await status("POST", "/supply/catalog/import", good, {"text": ""}) == 400
            assert await status("POST", "/supply/catalog/import", good, {"text": "tur;nomi;birlik"}) == 200
            assert await status("POST", "/supply/roles/5", good, {"roles": "seller"}) == 400
            assert await status("POST", "/supply/roles/5", good, {"roles": ["boss"]}) == 400
            assert await status("POST", "/supply/roles/5", good, {"roles": ["seller", "finance"]}) == 200
            assert await status("POST", "/supply/roles/13", good, {"roles": ["seller"]}) == 403  # mebel xodimi
            assert await status("POST", "/supply/orders/3/seller", good, {"seller_id": "5"}) == 400
            assert await status("POST", "/supply/orders/3/seller", good, {"seller_id": None}) == 200
            assert [c[0] for c in calls] == ["import", "roles", "roles", "seller"], calls
            calls.clear()

            # Xavfsizlik ogohlantirishi (2026-12-13, audit M-5): faqat kalit bilan, adminlarga oddiy matn
            assert await status("POST", "/security/alert", {}, {"text": "x"}) == 403
            assert await status("POST", "/security/alert", good, {"text": "  "}) == 400
            assert sent == []
            assert await status("POST", "/security/alert", good, {"text": "Ko'p xato kirish"}) == 200
            assert sent == [("BOT", 111, "Ko'p xato kirish", False), ("BOT", 222, "Ko'p xato kirish", False)]

            # 2FA kodi (audit M-1): faqat kalit bilan, faqat 6 raqam, faqat faol va Telegram'i bor xodimga
            sent.clear()
            assert await status("POST", "/security/code", {}, {"employee_id": 7, "code": "123456"}) == 403
            for bad in ({"employee_id": "7", "code": "123456"}, {"employee_id": True, "code": "123456"},
                        {"employee_id": 7, "code": "12345"}, {"employee_id": 7, "code": "12345a"}):
                assert await status("POST", "/security/code", good, bad) == 400, bad
            assert await status("POST", "/security/code", good, {"employee_id": 8, "code": "123456"}) == 409  # Telegram yo'q
            assert await status("POST", "/security/code", good, {"employee_id": 9, "code": "123456"}) == 409  # bo'shatilgan
            assert await status("POST", "/security/code", good, {"employee_id": 5, "code": "123456"}) == 409  # yo'q
            assert sent == []
            assert await status("POST", "/security/code", good, {"employee_id": 7, "code": "042917"}) == 502  # fake_send: 777 yetmadi
            assert [(c, "042917" in t) for _, c, t, _ in sent] == [(777, True)]
            assert "kirish kodi" in sent[0][2]
            # Muhim amal kodi (2026-12-13): matn amalni aytadi — kirish kodi bilan adashtirilmaydi; noma'lum purpose — 400
            sent.clear()
            assert await status("POST", "/security/code", good, {"employee_id": 7, "code": "123456", "purpose": "x"}) == 400
            assert await status("POST", "/security/code", good, {"employee_id": 7, "code": "123456", "purpose": "password"}) == 502
            assert "parolni almashtirish kodi: 123456" in sent[0][2] and "kirish kodi" not in sent[0][2], sent
            # login_id berilsa — «Bu men emasman» tugmasi shu loginga; berilmasa/noto'g'ri bo'lsa — tugmasiz
            markups.clear()
            for lid in (61, None, "61", True, -1):
                await status("POST", "/security/code", good, {"employee_id": 7, "code": "123456", "purpose": "sudo", "login_id": lid})
            assert markups == ["wsec:ask:61", None, None, None, None], markups
            assert "loginlarni boshqarish" in sent[-1][2]

            # Egasiga xabar (parol almashdi): faqat kalit bilan, faqat Telegram'i bor xodimga
            sent.clear()
            assert await status("POST", "/security/notify", {}, {"employee_id": 7, "text": "x"}) == 403
            for bad in ({"employee_id": "7", "text": "x"}, {"employee_id": 7, "text": "  "}):
                assert await status("POST", "/security/notify", good, bad) == 400, bad
            assert await status("POST", "/security/notify", good, {"employee_id": 8, "text": "x"}) == 409
            assert sent == []
            assert await status("POST", "/security/notify", good, {"employee_id": 7, "text": "Parol almashdi"}) == 502
            assert [(c, t) for _, c, t, _ in sent] == [(777, "Parol almashdi")]
            markups.clear()
            await status("POST", "/security/notify", good, {"employee_id": 7, "text": "x", "lock_login_id": 61})
            await status("POST", "/security/notify", good, {"employee_id": 7, "text": "x"})  # admin tiklagan — tugmasiz
            assert markups == ["wsec:ask:61", None], markups

            internal.settings.web_session_secret = ""
            assert await status("GET", "/employees/5", {internal.KEY_HEADER: internal.internal_key("")}) == 403  # o'chiq
    finally:
        await runner.cleanup()
    print("test_internal_api: OK")


def check_web_security_parse() -> None:
    from handlers.common.web_security import parse
    assert parse("wsec:ask:61") == ("ask", 61)
    assert parse("wsec:lock:61") == ("lock", 61)
    for bad in ("wsec:drop:61", "wsec:lock:x", "wsec:lock", "twin:1:2:3", "", "wsec:lock:61:9"):
        assert parse(bad) is None, bad


if __name__ == "__main__":
    check_department_fields()
    check_web_security_parse()
    asyncio.run(_run())
