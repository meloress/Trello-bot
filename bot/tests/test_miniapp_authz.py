"""Mini App ruxsat (authorization) tekshiruvlari — HAQIQIY HTTP so'rovlar
orqali, `04-texnik-qarz-topilmalar.md`dagi "faqat kod o'qish bilan
tasdiqlangan" kamchiligini yopadi.

Ikki qatlam tekshiriladi:
  1. `_department_scope_ok()` — sof funksiya sifatida, hamma rol
     kombinatsiyasida (nazoratchi o'z bo'limidan tashqariga kira olmasligi).
  2. Butun HTTP zanjiri — `auth_middleware` (initData HMAC imzosi) +
     `role_middleware` (sub-app rol darveshi) + endpoint ichidagi
     bo'lim-cheklash — haqiqiy `aiohttp` server, haqiqiy imzolangan
     so'rovlar bilan.

Bazaga ULANMAYDI va Telegram'ga chiqmaydi: `miniapp.auth`ning DB
qidiruvi soxta obyektlar bilan almashtiriladi, so'rovlar esa
localhost'dagi efemer portga boradi. Tanlangan endpoint'lar bo'lim
tekshiruvidan O'TA OLMAGAN holatda bazaga umuman murojaat qilmaydi —
shuning uchun rad etish yo'lini bazasiz sinash mumkin.

Oddiy `python tests/test_miniapp_authz.py` bilan ishlaydi (pytest yo'q).
"""

import asyncio
import hashlib
import hmac
import json
import sys
import time
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlencode

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import aiohttp  # noqa: E402
from aiohttp import web  # noqa: E402

from utils.enums import Role  # noqa: E402

BOT_TOKEN = "123456:TEST-TOKEN-NOT-REAL"


def _emp(role, department_id, telegram_id=555, is_active=True):
    return SimpleNamespace(
        id=1, role=role, department_id=department_id,
        telegram_id=telegram_id, is_active=is_active, full_name="Test Xodim",
    )


# --------------------------------------------------------------------------
# 1-qatlam: `_department_scope_ok()` sof funksiya sifatida
# --------------------------------------------------------------------------

def test_scope_function():
    from miniapp.api.admin import _department_scope_ok

    cases = [
        # (rol,               xodim bo'limi, so'ralgan bo'lim, kutilgan)
        (Role.ADMIN,          None,  7,    True),   # admin cheklovsiz
        (Role.ADMIN,          3,     7,    True),   # bo'limli admin ham cheklovsiz
        (Role.SUPERVISOR,     3,     3,    True),   # o'z bo'limi — mumkin
        (Role.SUPERVISOR,     3,     7,    False),  # BOSHQA bo'lim — RAD
        (Role.SUPERVISOR,     3,     None, False),  # bo'limsiz resurs — RAD
        (Role.SUPERVISOR,     None,  7,    True),   # global nazoratchi — cheklovsiz
        (Role.WORKER,         3,     7,    True),   # bu funksiya ishchini cheklamaydi
        (Role.BRIGADIER,      3,     7,    True),   #   (ular boshqa gate ostida)
    ]
    for role, own_dept, target_dept, expected in cases:
        request = {"employee": _emp(role, own_dept)}
        got = _department_scope_ok(request, target_dept)
        assert got is expected, f"{role.value} own={own_dept} target={target_dept}: {got} != {expected}"
    print(f"  1-qatlam: _department_scope_ok {len(cases)}/{len(cases)} holat to'g'ri")


# --------------------------------------------------------------------------
# 2-qatlam: haqiqiy HTTP — imzo + rol darveshi + bo'lim cheklash
# --------------------------------------------------------------------------

def _sign_init_data(telegram_id: int, token: str = BOT_TOKEN) -> str:
    """Telegram WebApp initData'sini haqiqiy qoidasi bo'yicha imzolaydi
    (secret = HMAC_SHA256("WebAppData", bot_token)) — `miniapp/auth.py`
    aynan shu tekshiruvni bajaradi."""
    pairs = {
        "auth_date": str(int(time.time())),
        "query_id": "TEST",
        "user": json.dumps({"id": telegram_id, "first_name": "Test"}),
    }
    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(pairs.items()))
    secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    pairs["hash"] = hmac.new(secret, data_check_string.encode(), hashlib.sha256).hexdigest()
    return urlencode(pairs)


class _FakeSession:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


def _install_fake_auth_db(employee):
    """`auth_middleware`ning DB qidiruvini almashtiradi — shu test uchun
    haqiqiy Postgres kerak emas. Qaytarilgan funksiya asl holatni tiklaydi."""
    import miniapp.auth as auth

    original_session, original_repo, original_token = (
        auth.async_session, auth.EmployeeRepository, auth.settings.bot_token,
    )

    class _FakeRepo:
        def __init__(self, session):
            pass

        async def get_by_telegram_id(self, telegram_id):
            if employee is None or employee.telegram_id != telegram_id:
                return None
            return employee

    auth.async_session = lambda: _FakeSession()
    auth.EmployeeRepository = _FakeRepo
    auth.settings.bot_token = BOT_TOKEN

    def restore():
        auth.async_session = original_session
        auth.EmployeeRepository = original_repo
        auth.settings.bot_token = original_token

    return restore


async def _serve(app):
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, host="127.0.0.1", port=0)
    await site.start()
    return runner, runner.addresses[0][1]


async def test_http_layer():
    from miniapp.server import create_app

    # Nazoratchi (SUPERVISOR), 3-bo'limga biriktirilgan.
    supervisor = _emp(Role.SUPERVISOR, department_id=3, telegram_id=555)
    restore = _install_fake_auth_db(supervisor)
    runner, port = await _serve(create_app(bot=object()))
    base = f"http://127.0.0.1:{port}/api/miniapp"

    try:
        async with aiohttp.ClientSession() as http:
            signed = {"X-Telegram-Init-Data": _sign_init_data(555)}

            # (a) O'Z bo'limi bo'lmagan bo'limni tahrirlash -> 403.
            #     Bu endpoint bo'lim tekshiruvidan o'tmasa bazaga TEGMAYDI.
            async with http.post(f"{base}/admin/departments/7", headers=signed, json={}) as r:
                assert r.status == 403, f"boshqa bo'lim tahriri 403 kutilgan, {r.status} keldi"

            # (a2) 2026-12-12 audit: rahbar Sozlamalar va xodim tahririga umuman yozolmaydi — o'z bo'limida ham,
            #      o'zini ham (avval `{"role": "admin"}` bilan o'zini admin qila olardi). Bazaga tegmaydi.
            for method, path, body in (("POST", "/admin/employees/1", {"role": "admin"}),
                                       ("POST", "/admin/employees/1/toggle-active", {}),
                                       ("POST", "/admin/departments/3", {}), ("POST", "/admin/departments", {}),
                                       ("POST", "/admin/settings", {}), ("POST", "/admin/reminders", {}),
                                       ("DELETE", "/admin/reminders/0", None), ("POST", "/admin/penalty-rules", {}),
                                       ("DELETE", "/admin/penalty-rules/1", None)):
                async with http.request(method, f"{base}{path}", headers=signed, json=body) as r:
                    assert r.status == 403, f"rahbar {method} {path}: 403 kutilgan, {r.status} keldi"
                    assert (await r.json())["error"] == "forbidden"

            # (b) Boshqa bo'lim statistikasi -> 403 (xuddi shunday, bazasiz).
            async with http.get(f"{base}/admin/stats/capacity?department_id=7", headers=signed) as r:
                assert r.status == 403, f"boshqa bo'lim statistikasi 403 kutilgan, {r.status} keldi"

            # (c) Imzosiz so'rov -> 401 (auth_middleware).
            async with http.get(f"{base}/admin/stats/capacity?department_id=3") as r:
                assert r.status == 401, f"imzosiz so'rov 401 kutilgan, {r.status} keldi"

            # (d) Buzilgan imzo -> 401. Faqat hash almashtiriladi.
            bad = _sign_init_data(555).replace("hash=", "hash=00")
            async with http.get(f"{base}/admin/stats/capacity?department_id=3",
                                headers={"X-Telegram-Init-Data": bad}) as r:
                assert r.status == 401, f"buzilgan imzo 401 kutilgan, {r.status} keldi"

            # (e) BOSHQA bot tokeni bilan imzolangan (o'g'irlangan/soxta) -> 401.
            other = _sign_init_data(555, token="999:BOSHQA-TOKEN")
            async with http.get(f"{base}/admin/stats/capacity?department_id=3",
                                headers={"X-Telegram-Init-Data": other}) as r:
                assert r.status == 401, f"boshqa token bilan imzo 401 kutilgan, {r.status} keldi"
        print("  2-qatlam: nazoratchi cheklovi + imzo tekshiruvi 5/5 OK")
    finally:
        await runner.cleanup()
        restore()


async def test_role_gate():
    """Rol darveshi: ISHCHI `/admin/*` ga umuman kira olmasligi kerak
    (sub-app darajasidagi `role_middleware`) — bo'lim tekshiruviga
    yetib ham bormaydi."""
    from miniapp.server import create_app

    worker = _emp(Role.WORKER, department_id=3, telegram_id=777)
    restore = _install_fake_auth_db(worker)
    runner, port = await _serve(create_app(bot=object()))
    base = f"http://127.0.0.1:{port}/api/miniapp"

    try:
        async with aiohttp.ClientSession() as http:
            signed = {"X-Telegram-Init-Data": _sign_init_data(777)}
            for path in ("/admin/stats/capacity?department_id=3", "/brigadier/brigade", "/seller/leads"):
                async with http.get(f"{base}{path}", headers=signed) as r:
                    assert r.status == 403, f"ishchi uchun {path}: 403 kutilgan, {r.status} keldi"
                    assert (await r.json())["error"] == "forbidden"
        print("  3-qatlam: ishchi admin/brigadir/sotuvchi bo'limlariga kira olmadi 3/3 OK")
    finally:
        await runner.cleanup()
        restore()


async def test_inactive_and_unknown():
    """Ro'yxatdan o'tmagan va deaktivlashtirilgan xodim -> 403."""
    from miniapp.server import create_app

    runner, port = await _serve(create_app(bot=object()))
    base = f"http://127.0.0.1:{port}/api/miniapp"
    try:
        async with aiohttp.ClientSession() as http:
            # Notanish telegram_id (DB'da yo'q)
            restore = _install_fake_auth_db(None)
            try:
                async with http.get(f"{base}/admin/stats/capacity?department_id=3",
                                    headers={"X-Telegram-Init-Data": _sign_init_data(555)}) as r:
                    assert r.status == 403 and (await r.json())["error"] == "not_registered", r.status
            finally:
                restore()

            # Bor, lekin deaktivlashtirilgan
            restore = _install_fake_auth_db(_emp(Role.ADMIN, None, telegram_id=555, is_active=False))
            try:
                async with http.get(f"{base}/admin/stats/capacity?department_id=3",
                                    headers={"X-Telegram-Init-Data": _sign_init_data(555)}) as r:
                    assert r.status == 403 and (await r.json())["error"] == "inactive", r.status
            finally:
                restore()
        print("  4-qatlam: ro'yxatdan o'tmagan / deaktiv xodim rad etildi 2/2 OK")
    finally:
        await runner.cleanup()


async def test_disabled_module():
    """Vaqtincha o'chirilgan modul ("Fasad seh", `MEBEL_ENABLED=False`) —
    `X-Module: mebel` so'rovi auth qatlamida 403; faol modul o'tadi."""
    from miniapp.server import create_app
    from utils.modules import MEBEL_ENABLED

    if MEBEL_ENABLED:
        print("  5-qatlam: Fasad seh yoqilgan — o'tkazib yuborildi")
        return
    restore = _install_fake_auth_db(_emp(Role.SUPERVISOR, department_id=3, telegram_id=555))
    runner, port = await _serve(create_app(bot=object()))
    base = f"http://127.0.0.1:{port}/api/miniapp"
    try:
        async with aiohttp.ClientSession() as http:
            signed = {"X-Telegram-Init-Data": _sign_init_data(555)}
            async with http.post(f"{base}/admin/departments/7", json={},
                                 headers={**signed, "X-Module": "mebel"}) as r:
                assert r.status == 403 and (await r.json())["error"] == "module_disabled", r.status
            # Faol modul auth'dan o'tadi va endpointning o'z tekshiruviga yetadi.
            async with http.get(f"{base}/admin/stats/capacity?department_id=7",
                                headers={**signed, "X-Module": "fasad_sex"}) as r:
                assert r.status == 403 and (await r.json())["error"] != "module_disabled", r.status
        print("  5-qatlam: o'chirilgan modul rad etildi, faol modul o'tdi 2/2 OK")
    finally:
        await runner.cleanup()
        restore()


async def test_observer_read_only():
    """Kuzatuvchi `/admin` rol darvozasidan o'tadi, lekin yozuvchi so'rov
    (POST) `observer_read_only_middleware`da 403 — handlerga yetmaydi."""
    from miniapp.server import create_app

    restore = _install_fake_auth_db(_emp(Role.OBSERVER, None, telegram_id=555))
    runner, port = await _serve(create_app(bot=object()))
    base = f"http://127.0.0.1:{port}/api/miniapp"
    try:
        async with aiohttp.ClientSession() as http:
            signed = {"X-Telegram-Init-Data": _sign_init_data(555), "X-Module": "fasad_sex"}
            for path in ("/admin/departments/7", "/admin/tasks/1/deadline", "/admin/claims/1/approve",
                         "/admin/employees/5"):
                async with http.post(f"{base}{path}", json={}, headers=signed) as r:
                    assert r.status == 403 and (await r.json())["error"] == "forbidden", (path, r.status)
            # Yagona istisno — xodim qo'shish handlerga yetadi, lekin admin rolini bera olmaydi.
            body = {"full_name": "X", "phone_number": "+998900000000", "role": "admin"}
            async with http.post(f"{base}/admin/employees", json=body, headers=signed) as r:
                assert r.status == 403 and "faqat admin" in (await r.json())["error"], r.status
        print("  6-qatlam: kuzatuvchi yozuvchi so'rov yubora olmaydi 4/4, xodim qo'shish istisnosi OK")
    finally:
        await runner.cleanup()
        restore()


async def test_packing_gate():
    """Upakovka (`/packing`): boshqa bo'lim ishchisi kira olmaydi; kuzatuvchi faqat
    o'qiydi; upakovka bo'limi xodimi middleware'dan o'tadi (handlerga yetadi);
    fasad bo'limi xodimi korpus zakaziga tegmaydi (2026-12-09); web paneldan topshirilgan zakaz
    faqat topshirilganga — bo'limdan tashqaridagi ishchi ham kiradi, bo'limdagi boshqasi tegmaydi (2026-12-12)."""
    from types import SimpleNamespace

    from miniapp.api import packing
    from miniapp.server import create_app

    ps = packing.packing_service
    original = packing.packing_department, ps.order_access, ps.has_assigned, ps.packer_kinds
    departments = {82: SimpleNamespace(name="Korpus upakovka", trello_start_list="raspilda tayyor"),
                   83: SimpleNamespace(name="Fasad seh", trello_start_list="malyarka")}

    async def fake_department(employee):
        return departments.get(employee.department_id)

    # _emp id=1: 3 — boshqa odamga (7) topshirilgan fasad, 4 — 1-xodimga topshirilgan korpus
    orders = {1: ("korpus", []), 2: ("fasad", []), 3: ("fasad", [7]), 4: ("korpus", [1])}
    now = {"tg": None}  # 906 — bo'limdan tashqaridagi, unga zakaz topshirilgan

    async def fake_access(order_id):
        return orders.get(order_id)

    async def fake_assigned(employee_id, open_only=True):
        return now["tg"] == 906

    async def fake_kinds(employee_id, department):  # 907 — bo'limsiz, admin panelda korpus upakovkachisi qilingan
        if now["tg"] == 907:
            return {"korpus"}
        return {ps.department_kind(department)} if department is not None else set()

    packing.packing_department, ps.order_access, ps.has_assigned = fake_department, fake_access, fake_assigned
    ps.packer_kinds = fake_kinds
    try:
        for employee, checks in [
            (_emp(Role.WORKER, department_id=3, telegram_id=901), [("GET", "/packing/orders", 403)]),
            (_emp(Role.OBSERVER, None, telegram_id=902), [("POST", "/packing/orders/1/scan", 403),
                                                          ("POST", "/packing/orders/1/finish", 403),
                                                          ("POST", "/packing/orders/1/mode", 403),
                                                          ("GET", "/packing/report?month=bad", 400),
                                                          ("DELETE", "/packing/scans/1", 403),
                                                          ("GET", "/packing/orders?state=bad", 400),
                                                          ("GET", "/packing/orders?kind=bad", 400)]),
            (_emp(Role.WORKER, department_id=82, telegram_id=903), [("GET", "/packing/orders?state=bad", 400),
                                                                    ("POST", "/packing/orders/x/scan", 400),
                                                                    ("POST", "/packing/orders/2/scan", 404),
                                                                    ("POST", "/packing/orders/2/parts/5/mark", 404),
                                                                    ("POST", "/packing/orders/2/finish", 404),
                                                                    ("POST", "/packing/orders/2/mode", 404)]),
            (_emp(Role.WORKER, department_id=83, telegram_id=905), [("POST", "/packing/orders/1/scan", 404),
                                                                    ("POST", "/packing/orders/1/parts/5/mark", 404),
                                                                    ("POST", "/packing/orders/3/parts/5/mark", 404)]),
            (_emp(Role.SELLER, None, telegram_id=904), [("GET", "/packing/orders", 403)]),
            (_emp(Role.WORKER, department_id=3, telegram_id=906), [("GET", "/packing/orders?state=bad", 400),
                                                                   ("POST", "/packing/orders/2/parts/5/mark", 404),
                                                                   ("POST", "/packing/orders/3/parts/5/mark", 404)]),
            (_emp(Role.WORKER, department_id=3, telegram_id=907), [("GET", "/packing/orders?state=bad", 400),
                                                                   ("POST", "/packing/orders/2/finish", 404),
                                                                   ("POST", "/packing/orders/3/parts/5/mark", 404)]),
        ]:
            now["tg"] = employee.telegram_id
            restore = _install_fake_auth_db(employee)
            runner, port = await _serve(create_app(bot=object()))
            try:
                async with aiohttp.ClientSession() as http:
                    signed = {"X-Telegram-Init-Data": _sign_init_data(employee.telegram_id), "X-Module": "fasad_sex"}
                    for method, path, expected in checks:
                        body = {"code": "AA2239_07.005"} if path.endswith("/scan") and "/x/" not in path else {}
                        async with http.request(method, f"http://127.0.0.1:{port}/api/miniapp{path}",
                                                headers=signed, json=body) as r:
                            assert r.status == expected, (employee.role, method, path, r.status)
            finally:
                await runner.cleanup()
                restore()
        print("  7-qatlam: upakovka — begona ishchi/sotuvchi 403, kuzatuvchi faqat o'qiydi, "
              "korpus/fasad bir-biriga tegmaydi, topshirilgan zakaz faqat topshirilganga OK")
    finally:
        packing.packing_department, ps.order_access, ps.has_assigned, ps.packer_kinds = original


async def test_fasad_gate():
    """Fasad qayerda (`/admin/fasad`, 3-modul): ishchi 403; kuzatuvchi ko'radi (kesh — Trello'siz)."""
    from datetime import datetime, timezone

    from miniapp.api import admin
    from miniapp.server import create_app

    admin._FASAD_CACHE.update(at=datetime.now(timezone.utc), data=[{"name": "kraska seh", "cards": [{"id": "c"}]}])
    try:
        for employee, expected in [(_emp(Role.WORKER, department_id=3, telegram_id=911), 403),
                                   (_emp(Role.SELLER, None, telegram_id=912), 403),
                                   (_emp(Role.OBSERVER, None, telegram_id=913), 200)]:
            restore = _install_fake_auth_db(employee)
            runner, port = await _serve(create_app(bot=object()))
            try:
                async with aiohttp.ClientSession() as http:
                    signed = {"X-Telegram-Init-Data": _sign_init_data(employee.telegram_id), "X-Module": "fasad_sex"}
                    async with http.get(f"http://127.0.0.1:{port}/api/miniapp/admin/fasad", headers=signed) as r:
                        assert r.status == expected, (employee.role, r.status)
                        if expected == 200:
                            body = await r.json()
                            assert body["total"] == 1 and body["groups"][0]["name"] == "kraska seh", body
            finally:
                await runner.cleanup()
                restore()
        print("  8-qatlam: fasad holati — ishchi/sotuvchi 403, kuzatuvchi ko'radi OK")
    finally:
        admin._FASAD_CACHE.update(at=None, data=None)


async def test_supply_gate():
    """Ta'minot (`/supply`): roli yo'q ishchi 403; sotuvchi begona zakazga 404; admin ko'radi."""
    from miniapp.api import supply
    from miniapp.server import create_app

    svc = supply.supply_service
    original = svc.roles_of, svc.list_orders, svc.order_detail

    async def fake_roles(employee_id):
        return {"finance"} if employee_id == 923 else set()

    async def fake_list(viewer, state="open"):
        return [{"id": 1, "number": "2700"}]

    async def fake_detail(viewer, order_id):
        return {"id": 1} if order_id == 1 else None  # 2 — boshqa sotuvchiniki

    svc.roles_of, svc.list_orders, svc.order_detail = fake_roles, fake_list, fake_detail
    try:
        for employee, checks in [
            (_emp(Role.WORKER, department_id=3, telegram_id=921), [("/supply/orders", 403)]),
            (_emp(Role.SELLER, None, telegram_id=922), [("/supply/orders", 200), ("/supply/orders/1", 200),
                                                        ("/supply/orders/2", 404), ("/supply/orders/x", 400),
                                                        ("/supply/orders?state=bad", 400)]),
            (_emp(Role.WORKER, department_id=3, telegram_id=923), [("/supply/orders", 200)]),
            (_emp(Role.OBSERVER, None, telegram_id=924), [("/supply/orders", 403)]),
            (_emp(Role.ADMIN, None, telegram_id=925), [("/supply/orders?state=all", 200)]),
        ]:
            employee.id = employee.telegram_id
            restore = _install_fake_auth_db(employee)
            runner, port = await _serve(create_app(bot=object()))
            try:
                async with aiohttp.ClientSession() as http:
                    signed = {"X-Telegram-Init-Data": _sign_init_data(employee.telegram_id), "X-Module": "fasad_sex"}
                    for path, expected in checks:
                        async with http.get(f"http://127.0.0.1:{port}/api/miniapp{path}", headers=signed) as r:
                            assert r.status == expected, (employee.role, path, r.status)
            finally:
                await runner.cleanup()
                restore()
        print("  9-qatlam: ta'minot — roli yo'q 403, sotuvchi begona zakazga 404, moliyachi/admin ko'radi OK")
    finally:
        svc.roles_of, svc.list_orders, svc.order_detail = original


async def _main():
    test_scope_function()
    await test_http_layer()
    await test_role_gate()
    await test_inactive_and_unknown()
    await test_disabled_module()
    await test_observer_read_only()
    await test_packing_gate()
    await test_fasad_gate()
    await test_supply_gate()
    print("test_miniapp_authz: HAMMASI OK")


asyncio.run(_main())
