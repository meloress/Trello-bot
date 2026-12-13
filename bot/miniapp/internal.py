"""Web panel -> bot: boshqarish amallari (2026-12-07).

Web panel (`web/`, Node) Python kodini import qila olmaydi, lekin xodimni
tahrirlash/bo'shatish `employee_service` orqali o'tishi shart (brigada
bog'lanishlari `sync_brigade_links`da). Shuning uchun panel shu yerga HTTP
bilan murojaat qiladi va admin Mini App'ining O'SHA handlerlari ishlaydi.

Kalit: `X-Internal-Key` = HMAC-SHA256(WEB_SESSION_SECRET, "melores-internal-api").
WEB_SESSION_SECRET ikkala Railway servisida bir xil; panelning cookie kaliti
bilan bir xil bo'lib qolmasligi uchun HMAC bilan ajratilgan. O'rnatilmagan
bo'lsa — hamma so'rov 403 (o'chiq).

Faqat Nazorat Trello: muzlatilgan mebel ("Fasad seh") xodimi, bo'limi va
bo'lim jarima qoidasiga tegmaydi (CLAUDE.md). Ruxsat berilgan yo'llar
ro'yxati shu faylda — admin API'ning qolgani bu yerga ochilmagan.

2026-12-09 (user: "admin va rahbar webda hamma narsani qila olsin"): bo'lim
qo'shish/tahrirlash/o'chirish, bot sozlamalari, eslatmalar, jarima jadvali.
"""

import hashlib
import hmac
import re
from types import SimpleNamespace

from aiohttp import web

from config import settings
from core.database import async_session
from db.repositories import DepartmentRepository, EmployeeRepository, PenaltyRuleRepository
from miniapp.api import admin
from miniapp.util import err
from handlers.common.web_security import not_me_keyboard
from services import employee_service, notification_service, packing_service, supply_service
from utils.enums import Role
from utils.modules import MEBEL, NAZORAT_TRELLO

KEY_HEADER = "X-Internal-Key"
# request["employee"] o'rniga: admin handlerlari faqat .role va .department_id'ni o'qiydi
PANEL_ADMIN = SimpleNamespace(id=None, role=Role.ADMIN, department_id=None, full_name="Web panel")


def internal_key(secret: str) -> str:
    return hmac.new(secret.encode(), b"melores-internal-api", hashlib.sha256).hexdigest()


async def _is_mebel(employee_id: int | None = None, department_ids=(), rule_id: int | None = None) -> bool:
    """So'rov tegadigan bo'limlardan biri muzlatilgan mebel moduliga tegishlimi: xodimning hozirgi bo'limi,
    yo'ldagi/tanadagi bo'lim, jarima qoidasining bo'limi. Noto'g'ri id — ValueError (middleware 400 qaytaradi)."""
    ids = {int(d) for d in department_ids if d not in (None, "")}
    async with async_session() as session:
        if employee_id is not None:
            employee = await EmployeeRepository(session).get_by_id(employee_id)
            ids.add(employee.department_id if employee else None)
        if rule_id is not None:
            rule = await PenaltyRuleRepository(session).get_by_id(rule_id)
            ids.add(rule.department_id if rule else None)
        departments = DepartmentRepository(session)
        for dep_id in ids - {None}:
            department = await departments.get_by_id(dep_id)
            if department is not None and department.module == MEBEL:
                return True
    return False


@web.middleware
async def internal_auth_middleware(request: web.Request, handler):
    secret = settings.web_session_secret
    given = request.headers.get(KEY_HEADER, "")
    if not secret or not hmac.compare_digest(given.encode(), internal_key(secret).encode()):
        return err("forbidden", 403)
    request["employee"] = PANEL_ADMIN
    body = {}
    if request.method in ("POST", "PUT") and request.can_read_body:
        try:
            body = await request.json()  # aiohttp tanani saqlaydi — handler uni qayta o'qiy oladi
        except ValueError:
            return err("bad_json")
        if not isinstance(body, dict):
            return err("bad_json")
    info = request.match_info
    employee_id, department_id, rule_id = info.get("employee_id"), info.get("department_id"), info.get("rule_id")
    if employee_id or department_id or rule_id or body.get("department_id") is not None:
        try:
            mebel = await _is_mebel(int(employee_id) if employee_id else None, (department_id, body.get("department_id")),
                                    int(rule_id) if rule_id else None)
        except (TypeError, ValueError):
            return err("department_id noto'g'ri")
        if mebel:
            return err("Fasad seh (muzlatilgan) xodim va bo'limlariga paneldan tegilmaydi", 403)
    return await handler(request)


async def set_active(request: web.Request) -> web.Response:
    """Mini App'dagi toggle'dan farqi: holat aniq beriladi — ikki marta bosish
    xodimni qaytarib faollashtirib qo'ymaydi."""
    employee_id = int(request.match_info["employee_id"])
    active = (await request.json()).get("active")
    if not isinstance(active, bool):  # bool("false") == True bo'lardi
        return web.json_response({"error": "active true yoki false bo'lishi kerak"}, status=400)
    try:
        if active:
            await employee_service.reactivate_employee(employee_id)
        else:
            await employee_service.deactivate_employee(employee_id)
    except employee_service.EmployeeNotFoundError:
        return err("not_found", 404)
    return web.json_response({"id": employee_id, "is_active": active})


# --- Bo'limlar (Nazorat Trello) --------------------------------------------------------------
# Webdan faqat HOZIR ishlaydigan maydonlar. Eski zanjir sozlamalari (keyingi bo'lim, fork, starts_stopped,
# navbat SLA, blok…) bot o'zi zakaz ochgan davrdan qolgan — zakazlar endi faqat Trello'dan, ular hech narsaga
# ta'sir qilmaydi, shuning uchun panelga chiqarilmagan (Mini App'da hali bor).
DEPT_TEXT = {"name": ("Bo'lim nomi", 100), "trello_list_id": ("Trello ro'yxat id", 50),
             "trello_label": ("Trello yorlig'i", 50), "trello_start_list": ("Boshlanish ro'yxati", 80),
             "telegram_chat_id": ("Telegram guruh id", 50), "factory_name": ("Zavod", 100)}
DEPT_BOOL = {"silent_penalty": "Ballni xodimga aytmaslik", "is_hidden": "Yashirish"}
MAX_SLA_HOURS = 24 * 365


def department_fields(body: dict, *, creating: bool) -> tuple[dict, str | None]:
    """Panel yuborgan maydonlarni tekshiradi -> (yoziladigan maydonlar, xato matni). Sof funksiya —
    tests/test_internal_api.py. Kelmagan maydon o'zgarmaydi; bo'sh matn/son = NULL (sozlama olib tashlanadi)."""
    out: dict = {}
    for field, (label, cap) in DEPT_TEXT.items():
        if field not in body:
            continue
        value = body[field]
        if value is not None and not isinstance(value, str):
            return {}, f"{label} matn bo'lishi kerak"
        value = (value or "").strip() or None
        if value and len(value) > cap:
            return {}, f"{label} {cap} belgidan oshmasin"
        out[field] = value
    if "default_sla_hours" in body:
        raw = body["default_sla_hours"]
        if raw in (None, ""):
            out["default_sla_hours"] = None
        else:
            if isinstance(raw, bool) or not isinstance(raw, (int, str)) or not re.fullmatch(r"\d+", str(raw).strip()):
                return {}, "Reja (soat) butun son bo'lishi kerak"
            hours = int(str(raw).strip())
            if not 1 <= hours <= MAX_SLA_HOURS:
                return {}, f"Reja 1 dan {MAX_SLA_HOURS} soatgacha bo'lishi kerak"
            out["default_sla_hours"] = hours
    for field, label in DEPT_BOOL.items():
        if field in body:
            if not isinstance(body[field], bool):
                return {}, f"{label}: ha yoki yo'q bo'lishi kerak"
            out[field] = body[field]
    if (creating or "name" in out) and not out.get("name"):
        return {}, "Bo'lim nomini yozing"
    if out.get("telegram_chat_id") and not re.fullmatch(r"-?\d+", out["telegram_chat_id"]):
        return {}, "Telegram guruh id faqat raqam bo'ladi (masalan -1001234567890)"
    return out, None


async def _clash(session, fields: dict, own_id: int | None) -> str | None:
    """Nazorat Trello ichida bir xil nom, yorliq yoki boshlanish ro'yxati ikki bo'limda bo'lmasin —
    aks holda bitta label/ro'yxat ikki bo'limga ish ochardi."""
    for d in await DepartmentRepository(session).list_all():
        if d.id == own_id or d.module != NAZORAT_TRELLO:
            continue
        for field, what in (("name", "nomli"), ("trello_label", "yorlig'li"), ("trello_start_list", "boshlanish ro'yxatli")):
            mine, theirs = fields.get(field), getattr(d, field)
            if mine and theirs and mine.strip().lower() == theirs.strip().lower():
                return f"«{mine}» {what} bo'lim allaqachon bor: {d.name}"
    return None


def _department_json(d) -> dict:
    return {"id": d.id, "name": d.name, **{f: getattr(d, f) for f in (*DEPT_TEXT, *DEPT_BOOL, "default_sla_hours")}}


async def create_department(request: web.Request) -> web.Response:
    fields, error = department_fields(await request.json(), creating=True)
    if error:
        return err(error)
    async with async_session() as session:
        clash = await _clash(session, fields, None)
        if clash:
            return err(clash, 409)
        department = await DepartmentRepository(session).create(module=NAZORAT_TRELLO, **fields)
        await session.commit()
    return web.json_response(_department_json(department), status=201)


async def update_department(request: web.Request) -> web.Response:
    fields, error = department_fields(await request.json(), creating=False)
    if error:
        return err(error)
    if not fields:
        return err("Hech narsa o'zgarmagan")
    async with async_session() as session:
        repo = DepartmentRepository(session)
        department = await repo.get_by_id(int(request.match_info["department_id"]))
        if department is None or department.module != NAZORAT_TRELLO:
            return err("Bo'lim topilmadi", 404)
        clash = await _clash(session, fields, department.id)
        if clash:
            return err(clash, 409)
        await repo.update(department, **fields)
        await session.commit()
    return web.json_response(_department_json(department))


PACKING_ERRORS = {"not_found": ("Zakaz topilmadi", 404), "packed": ("Bu zakaz allaqachon qadoqlangan", 409),
                  "bad_employee": ("Faqat faol ishchi yoki brigadirga topshiriladi", 400)}


async def assign_packing(request: web.Request) -> web.Response:
    """Upakovka zakazini kimga topshirish (2026-12-12): {"employee_ids": [..]} — bo'sh = bo'limning hammasiga."""
    ids = (await request.json()).get("employee_ids")
    if not isinstance(ids, list) or len(ids) > 30 or not all(isinstance(i, int) and not isinstance(i, bool) for i in ids):
        return err("employee_ids — xodim id'lari ro'yxati bo'lishi kerak")
    result, added = await packing_service.assign(request.config_dict.get("bot"), int(request.match_info["order_id"]), ids)
    if result != "ok":
        text, status = PACKING_ERRORS[result]
        return err(text, status)
    return web.json_response({"ok": True, "added": added})


async def rate_packing(request: web.Request) -> web.Response:
    """Brigadir bahosini admin tuzatadi (web panel, 2026-12-12): {"rating": bonus|norm|bad, "rated_by": id|null}.
    Pul — tuzatilgan oyga (`packing_service.rate(replace=True)`)."""
    body = await request.json()
    rated_by = body.get("rated_by")
    if rated_by is not None and (not isinstance(rated_by, int) or isinstance(rated_by, bool)):
        return err("rated_by — xodim id")
    result, amount = await packing_service.rate(int(request.match_info["order_id"]), str(body.get("rating") or ""),
                                                rated_by, replace=True)
    if result == "bad_rating":
        return err("rating — bonus, norm yoki bad")
    if result == "not_found":
        return err("Qadoqlangan zakaz topilmadi", 404)
    return web.json_response({"ok": True, "amount": amount})


# --- Ta'minot (F1, services/supply_service.py) ---------------------------------------------------------------
# Web panel yuboradi: {"actor_label": login nomi, ...}. Audit supply_audit'ga servisning o'zida yoziladi.

def _supply_actor(body: dict) -> tuple[None, str]:
    return None, f"web: {str(body.get('actor_label') or 'panel')[:90]}"


def _supply_error(exc: Exception) -> web.Response:
    if isinstance(exc, LookupError):
        return err("Topilmadi", 404)
    text = str(exc)
    return err(text, 409 if "katalogda bor" in text else 400)


async def save_catalog(request: web.Request) -> web.Response:
    body = await request.json()
    item_id = request.match_info.get("item_id")
    data = {k: body[k] for k in supply_service.CATALOG_FIELDS if k in body}
    try:
        item = await supply_service.save_catalog_item(data, _supply_actor(body), int(item_id) if item_id else None)
    except (LookupError, ValueError) as exc:
        return _supply_error(exc)
    return web.json_response(item)


async def import_catalog(request: web.Request) -> web.Response:
    body = await request.json()
    text = body.get("text")
    if not isinstance(text, str) or not text.strip() or len(text) > 1_000_000:
        return err("CSV matni kerak (1 MB gacha)")
    return web.json_response(await supply_service.import_catalog(text, _supply_actor(body)))


async def set_supply_roles(request: web.Request) -> web.Response:
    body = await request.json()
    roles = body.get("roles")
    if not isinstance(roles, list) or not all(isinstance(r, str) for r in roles):
        return err("roles — rollar ro'yxati")
    try:
        result = await supply_service.set_roles(int(request.match_info["employee_id"]), roles, _supply_actor(body))
    except (LookupError, ValueError) as exc:
        return _supply_error(exc)
    return web.json_response({"roles": sorted(result)})


async def set_supply_seller(request: web.Request) -> web.Response:
    body = await request.json()
    seller_id = body.get("seller_id")
    if seller_id is not None and (not isinstance(seller_id, int) or isinstance(seller_id, bool)):
        return err("seller_id — xodim id yoki null")
    try:
        await supply_service.set_order_seller(int(request.match_info["order_id"]), seller_id, _supply_actor(body))
    except (LookupError, ValueError) as exc:
        return _supply_error(exc)
    return web.json_response({"ok": True})


async def security_alert(request: web.Request) -> web.Response:
    """Web panel xavfsizlik ogohlantirishi (2026-12-13, audit M-5): ko'p xato kirish -> faol ADMIN'larga Telegram.
    Matn oddiy (parse_mode yo'q) — login nomidagi belgilar xabarni buzolmaydi."""
    text = str((await request.json()).get("text") or "").strip()[:1500]
    if not text:
        return err("text")
    bot = request.config_dict.get("bot")
    if bot is None:
        return err("bot yo'q", 503)
    sent = 0
    for chat_id in await _admin_chat_ids():
        sent += await notification_service._send(bot, chat_id, text, report_block=False)
    return web.json_response({"ok": True, "sent": sent})


async def security_code(request: web.Request) -> web.Response:
    """Web panel 2FA (2026-12-13, audit M-1): 6 xonali kirish kodi xodimning O'Z chatiga. Kodni web yaratadi va
    tekshiradi (5 daqiqa, bir martalik) — bot faqat yetkazadi va hech qayerga yozmaydi."""
    body = await request.json()
    employee_id, code = body.get("employee_id"), str(body.get("code") or "")
    if not isinstance(employee_id, int) or isinstance(employee_id, bool) or not re.fullmatch(r"\d{6}", code):
        return err("employee_id yoki kod noto'g'ri")
    async with async_session() as session:
        employee = await EmployeeRepository(session).get_by_id(employee_id)
    if employee is None or not employee.is_active or not employee.telegram_id:
        return err("no_telegram", 409)
    bot = request.config_dict.get("bot")
    if bot is None:
        return err("bot yo'q", 503)
    action = _CODE_ACTIONS.get(str(body.get("purpose") or "login"))
    if action is None:
        return err("purpose")
    login_id = _login_id(body.get("login_id"))
    tail = " Pastdagi tugmani bosing — login darhol yopiladi." if login_id else ""
    if action:  # parol almashtirish / zaxira kod / loginlar — kirish kodi emas (2026-12-13)
        text = (f"🔐 Web panel: {action} kodi: {code}\n\n"
                "5 daqiqa amal qiladi va bir marta ishlatiladi. Kodni hech kimga aytmang.\n"
                f"Siz hozir {action}ni so'ramagan bo'lsangiz — panelingiz kimdadir ochiq qolgan, kodni bermang.{tail}")
    else:
        text = (f"🔐 Web panelga kirish kodi: {code}\n\n"
                "5 daqiqa amal qiladi va bir marta ishlatiladi. Kodni hech kimga aytmang.\n"
                f"Siz hozir panelga kirmayotgan bo'lsangiz — parolingizni kimdir bilib olgan.{tail}")
    kb = not_me_keyboard(login_id) if login_id else None
    if not await notification_service._send(bot, employee.telegram_id, text, reply_markup=kb, report_block=False):
        return err("not_sent", 502)
    return web.json_response({"ok": True})


_CODE_ACTIONS = {"login": "", "password": "parolni almashtirish", "backup_codes": "zaxira kod yaratish",
                 "sudo": "loginlar va huquqlarni boshqarish (login ochish, huquq berish, parol tiklash, admin/rahbar roli)"}


def _login_id(value) -> int | None:
    """web_users.id — «Bu men emasman» tugmasi uchun; yo'q/noto'g'ri — tugmasiz."""
    return value if isinstance(value, int) and not isinstance(value, bool) and value > 0 else None


async def security_notify(request: web.Request) -> web.Response:
    """Web panel: login egasining o'z chatiga xavfsizlik xabari (parol almashdi, zaxira kodlar...; 2026-12-13).
    Matn oddiy (parse_mode yo'q). Telegram'i yo'q — 409, web buni xato deb hisoblamaydi."""
    body = await request.json()
    employee_id, text = body.get("employee_id"), str(body.get("text") or "").strip()[:1500]
    if not isinstance(employee_id, int) or isinstance(employee_id, bool) or not text:
        return err("employee_id yoki text")
    async with async_session() as session:
        employee = await EmployeeRepository(session).get_by_id(employee_id)
    if employee is None or not employee.telegram_id:
        return err("no_telegram", 409)
    bot = request.config_dict.get("bot")
    if bot is None:
        return err("bot yo'q", 503)
    login_id = _login_id(body.get("lock_login_id"))
    kb = not_me_keyboard(login_id) if login_id else None
    if not await notification_service._send(bot, employee.telegram_id, text, reply_markup=kb, report_block=False):
        return err("not_sent", 502)
    return web.json_response({"ok": True})


async def _admin_chat_ids() -> list[int]:
    async with async_session() as session:
        return [e.telegram_id for e in await EmployeeRepository(session).list_by_role(Role.ADMIN) if e.telegram_id]


def create_internal_app() -> web.Application:
    app = web.Application(middlewares=[internal_auth_middleware])
    app.router.add_get("/employees/{employee_id:\\d+}", admin.employee_detail)
    app.router.add_post("/employees/{employee_id:\\d+}", admin.update_employee)
    app.router.add_post("/employees/{employee_id:\\d+}/active", set_active)
    app.router.add_post("/departments", create_department)
    app.router.add_post("/departments/{department_id:\\d+}", update_department)
    app.router.add_delete("/departments/{department_id:\\d+}", admin.delete_department)  # faqat bo'sh bo'lim
    app.router.add_post("/settings", admin.update_settings)  # bot keshi va job vaqtlari o'zida yangilanadi
    app.router.add_post("/reminders", admin.add_reminder)
    app.router.add_put("/reminders/{index:\\d+}", admin.edit_reminder)
    app.router.add_delete("/reminders/{index:\\d+}", admin.delete_reminder)
    app.router.add_post("/penalty-rules", admin.create_penalty_rule)
    app.router.add_post("/penalty-rules/{rule_id:\\d+}", admin.update_penalty_rule)  # ochiq yuqori qator himoyasi o'zida
    app.router.add_delete("/penalty-rules/{rule_id:\\d+}", admin.delete_penalty_rule)
    app.router.add_post("/packing/orders/{order_id:\\d+}/assignees", assign_packing)
    app.router.add_post("/packing/orders/{order_id:\\d+}/rating", rate_packing)
    app.router.add_post("/supply/catalog", save_catalog)
    app.router.add_post("/supply/catalog/import", import_catalog)
    app.router.add_post("/supply/catalog/{item_id:\\d+}", save_catalog)
    app.router.add_post("/supply/roles/{employee_id:\\d+}", set_supply_roles)
    app.router.add_post("/supply/orders/{order_id:\\d+}/seller", set_supply_seller)
    app.router.add_post("/security/alert", security_alert)
    app.router.add_post("/security/code", security_code)
    app.router.add_post("/security/notify", security_notify)
    return app
