"""Web panel -> bot: boshqarish amallari (2026-12-07).

Web panel (`web/`, Node) Python kodini import qila olmaydi, lekin xodimni
tahrirlash/bo'shatish `employee_service` orqali o'tishi shart (brigada
bog'lanishlari `sync_brigade_links`da). Shuning uchun panel shu yerga HTTP
bilan murojaat qiladi va admin Mini App'ining O'SHA handlerlari ishlaydi.

Kalit: `X-Internal-Key` = HMAC-SHA256(WEB_SESSION_SECRET, "melores-internal-api").
WEB_SESSION_SECRET ikkala Railway servisida bir xil; panelning cookie kaliti
bilan bir xil bo'lib qolmasligi uchun HMAC bilan ajratilgan. O'rnatilmagan
bo'lsa — hamma so'rov 403 (o'chiq).

Faqat Nazorat Trello: muzlatilgan mebel ("Fasad seh") xodimi/bo'limiga
tegmaydi (CLAUDE.md). Ruxsat berilgan yo'llar ro'yxati shu faylda — admin
API'ning qolgani bu yerga ochilmagan.
"""

import hashlib
import hmac
from types import SimpleNamespace

from aiohttp import web

from config import settings
from core.database import async_session
from db.repositories import DepartmentRepository, EmployeeRepository
from miniapp.api import admin
from miniapp.util import err
from services import employee_service
from utils.enums import Role
from utils.modules import MEBEL

KEY_HEADER = "X-Internal-Key"
# request["employee"] o'rniga: admin handlerlari faqat .role va .department_id'ni o'qiydi
PANEL_ADMIN = SimpleNamespace(id=None, role=Role.ADMIN, department_id=None, full_name="Web panel")


def internal_key(secret: str) -> str:
    return hmac.new(secret.encode(), b"melores-internal-api", hashlib.sha256).hexdigest()


async def _is_mebel(employee_id: int, department_id: object = None) -> bool:
    async with async_session() as session:
        employee = await EmployeeRepository(session).get_by_id(employee_id)
        ids = {employee.department_id if employee else None, department_id}
        departments = DepartmentRepository(session)
        for dep_id in ids - {None}:
            department = await departments.get_by_id(int(dep_id))
            if department is not None and department.module == MEBEL:
                return True
    return False


@web.middleware
async def internal_auth_middleware(request: web.Request, handler):
    secret = settings.web_session_secret
    given = request.headers.get(KEY_HEADER, "")
    if not secret or not hmac.compare_digest(given, internal_key(secret)):
        return err("forbidden", 403)
    request["employee"] = PANEL_ADMIN
    employee_id = request.match_info.get("employee_id")
    if employee_id is not None:
        body = await request.json() if request.method == "POST" and request.can_read_body else {}
        if await _is_mebel(int(employee_id), body.get("department_id")):
            return err("Fasad seh xodimlari paneldan o'zgartirilmaydi", 403)
    return await handler(request)


async def set_active(request: web.Request) -> web.Response:
    """Mini App'dagi toggle'dan farqi: holat aniq beriladi — ikki marta bosish
    xodimni qaytarib faollashtirib qo'ymaydi."""
    employee_id = int(request.match_info["employee_id"])
    active = bool((await request.json()).get("active"))
    try:
        if active:
            await employee_service.reactivate_employee(employee_id)
        else:
            await employee_service.deactivate_employee(employee_id)
    except employee_service.EmployeeNotFoundError:
        return err("not_found", 404)
    return web.json_response({"id": employee_id, "is_active": active})


def create_internal_app() -> web.Application:
    app = web.Application(middlewares=[internal_auth_middleware])
    app.router.add_get("/employees/{employee_id:\\d+}", admin.employee_detail)
    app.router.add_post("/employees/{employee_id:\\d+}", admin.update_employee)
    app.router.add_post("/employees/{employee_id:\\d+}/active", set_active)
    return app
