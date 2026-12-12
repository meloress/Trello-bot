"""Mini App: upakovka — korpus va fasad (2026-12-02, `services/packing_service.py`).

Kim kiradi: upakovka bo'limi xodimi (bo'limida `trello_start_list` bor), admin,
rahbar, kuzatuvchi. Kuzatuvchi faqat ko'radi. Belgini bekor qilish — o'zi
qo'ygan bo'lsa yoki admin/rahbar (servis ham tekshiradi).
Bo'lim xodimi faqat o'z bo'limi turidagi zakazni ko'radi va belgilaydi
(2026-12-09: "Fasad seh" xodimi — fasad, "Korpus upakovka" — korpus);
admin/rahbar/kuzatuvchi — hammasini (`request["packing_viewer"] = None`).
Web paneldan topshirilgan zakaz (2026-12-12) — faqat topshirilganlarga, ular bo'limdan
tashqarida bo'lsa ham (`packing_service.can_see`)."""


from aiohttp import web

from core.database import async_session
from db.repositories import DepartmentRepository
from miniapp.util import current_module, err
from services import packing_money, packing_service
from utils.enums import Role
from utils.modules import MEBEL

routes = web.RouteTableDef()

MANAGER_ROLES = (Role.ADMIN, Role.SUPERVISOR, Role.OBSERVER)
UNDO_ROLES = (Role.ADMIN, Role.SUPERVISOR)


async def packing_department(employee):
    """Xodimning bo'limi upakovka bo'limi bo'lsa (start-listi bor) — o'sha bo'lim, aks holda None."""
    if employee.department_id is None:
        return None
    async with async_session() as session:
        department = await DepartmentRepository(session).get_by_id(employee.department_id)
    return department if department is not None and department.trello_start_list else None


async def is_packing_staff(employee) -> bool:
    return await packing_department(employee) is not None


@web.middleware
async def packing_access_middleware(request: web.Request, handler):
    employee = request.get("employee")
    if employee is None or current_module(request) == MEBEL:
        return err("forbidden", 403)
    request["packing_viewer"] = None
    if employee.role not in MANAGER_ROLES:
        # bo'limi turi + admin panelda biriktirilgan turlar (2026-12-12, TZ: "har qanday foydalanuvchini")
        kinds = await packing_service.packer_kinds(employee.id, await packing_department(employee))
        if not kinds and not await packing_service.has_assigned(employee.id, open_only=False):
            return err("forbidden", 403)
        request["packing_viewer"] = (employee.id, kinds)
    if employee.role == Role.OBSERVER and request.method not in ("GET", "HEAD", "OPTIONS"):
        return err("forbidden", 403)
    return await handler(request)


def _scan_json(res: packing_service.ScanResult) -> web.Response:
    return web.json_response({"result": res.result, "part": res.part, "order": res.order,
                              "progress": res.progress, "packed": res.packed_now, "scan_id": res.scan_id})


def _int(value) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


async def _hidden(request: web.Request, order_id: int) -> bool:
    """Bo'lim xodimi boshqa turdagi yoki boshqaga topshirilgan zakazga tegmaydi."""
    viewer = request["packing_viewer"]
    if viewer is None:
        return False
    access = await packing_service.order_access(order_id)
    return access is None or not packing_service.can_see(access[1], access[0], *viewer)


@routes.get("/orders")
async def list_orders(request: web.Request) -> web.Response:
    state = request.query.get("state", "open")
    if state not in ("open", "packed"):
        return err("invalid_state")
    kind = request.query.get("kind") or None
    if kind is not None and kind not in packing_service.KINDS:
        return err("invalid_kind")
    return web.json_response(await packing_service.list_orders(state, kind, request["packing_viewer"]))


@routes.get("/orders/{order_id}")
async def order_detail(request: web.Request) -> web.Response:
    order_id = _int(request.match_info["order_id"])
    data = await packing_service.order_detail(order_id) if order_id is not None else None
    viewer = request["packing_viewer"]
    if data is None or (viewer is not None and not packing_service.can_see(data["assignee_ids"], data["kind"], *viewer)):
        return err("not_found", 404)
    employee = request["employee"]
    for scan in data["scans"]:
        scan["can_undo"] = data["packed_at"] is None and (
            scan["employee_id"] == employee.id or employee.role in UNDO_ROLES)
    data["read_only"] = employee.role == Role.OBSERVER
    return web.json_response(data)


@routes.post("/orders/{order_id}/scan")
async def scan(request: web.Request) -> web.Response:
    order_id = _int(request.match_info["order_id"])
    try:
        body = await request.json()
    except ValueError:
        return err("invalid_body")
    code = str((body or {}).get("code") or "")[:200]
    if order_id is None or not code:
        return err("invalid_body")
    if await _hidden(request, order_id):
        return err("not_found", 404)
    bot, employee = request.config_dict["bot"], request["employee"]
    res = await packing_service.scan(bot, order_id, employee.id, code)
    if res.result == "not_found":
        return err("not_found", 404)
    if res.result == "video_needed":  # qo'lda belgisi bor zakazning oxirgi birkasi — video chatda
        await packing_service.request_video(bot, employee, order_id, res.part["id"])
    return _scan_json(res)


@routes.post("/orders/{order_id}/parts/{part_id}/mark")
async def mark(request: web.Request) -> web.Response:
    order_id, part_id = _int(request.match_info["order_id"]), _int(request.match_info["part_id"])
    if order_id is None or part_id is None or await _hidden(request, order_id):
        return err("not_found", 404)
    bot, employee = request.config_dict["bot"], request["employee"]
    res = await packing_service.mark(bot, order_id, part_id, employee.id)
    if res.result == "not_found":
        return err("not_found", 404)
    if res.result == "video_needed":  # oxirgi dona video bilan — bot chatda kutadi
        await packing_service.request_video(bot, employee, order_id, part_id)
    return _scan_json(res)


@routes.get("/settings")
async def settings(request: web.Request) -> web.Response:
    """Narx/muddat qoidalari va sifat nazorati ro'yxati — ekranda "bonus oynasi N soat qoldi" uchun."""
    return web.json_response(await packing_service.public_settings())


@routes.post("/orders/{order_id}/mode")
async def set_mode(request: web.Request) -> web.Response:
    """Korpus: «Blokli yoki razmerli?» -> sized | block_qr | block_check."""
    order_id = _int(request.match_info["order_id"])
    try:
        mode = str((await request.json() or {}).get("mode") or "")
    except ValueError:
        return err("invalid_body")
    if order_id is None or await _hidden(request, order_id):
        return err("not_found", 404)
    result = await packing_service.set_mode(order_id, mode)
    status = {"ok": 200, "not_found": 404, "packed": 409, "bad_mode": 400}[result]
    return web.json_response({"result": result}, status=status)


@routes.post("/orders/{order_id}/finish")
async def finish(request: web.Request) -> web.Response:
    """«Tayyor» / «100% o'raldi»: video kerak bo'lsa bot chatda so'raydi."""
    order_id = _int(request.match_info["order_id"])
    if order_id is None or await _hidden(request, order_id):
        return err("not_found", 404)
    bot, employee = request.config_dict["bot"], request["employee"]
    result = await packing_service.finish(bot, order_id, employee.id)
    if result == "not_found":
        return err("not_found", 404)
    if result == "video_needed":
        await packing_service.request_video(bot, employee, order_id)
    return web.json_response({"result": result})


@routes.get("/report")
async def report(request: web.Request) -> web.Response:
    """Oylik hisobot. Upakovkachi — faqat o'ziniki; admin/rahbar/kuzatuvchi — hamma yoki `employee_id`."""
    month = packing_money.parse_month(request.query.get("month"))
    if month is None:
        return err("invalid_month")
    kind = request.query.get("kind") or None
    if kind is not None and kind not in packing_service.KINDS:
        return err("invalid_kind")
    viewer = request["packing_viewer"]
    employee_id = viewer[0] if viewer is not None else _int(request.query.get("employee_id"))
    return web.json_response(await packing_service.report(month, employee_id, kind))


@routes.delete("/scans/{scan_id}")
async def undo(request: web.Request) -> web.Response:
    scan_id = _int(request.match_info["scan_id"])
    result = await packing_service.undo_scan(scan_id, request["employee"]) if scan_id is not None else "not_found"
    status = {"ok": 200, "not_found": 404, "forbidden": 403, "packed": 409}[result]
    return web.json_response({"result": result}, status=status)
