"""Mini App: upakovka — korpus va fasad (2026-12-02, `services/packing_service.py`).

Kim kiradi: upakovka bo'limi xodimi (bo'limida `trello_start_list` bor), admin,
rahbar, kuzatuvchi. Kuzatuvchi faqat ko'radi. Belgini bekor qilish — o'zi
qo'ygan bo'lsa yoki admin/rahbar (servis ham tekshiradi).
Bo'lim xodimi faqat o'z bo'limi turidagi zakazni ko'radi va belgilaydi
(2026-12-09: "Fasad seh" xodimi — fasad, "Korpus upakovka" — korpus);
admin/rahbar/kuzatuvchi — hammasini (`request["packing_kind"] = None`)."""

import base64
import binascii

from aiohttp import web

from core.database import async_session
from db.repositories import DepartmentRepository
from miniapp.util import current_module, err
from services import packing_service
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
    request["packing_kind"] = None
    if employee.role not in MANAGER_ROLES:
        department = await packing_department(employee)
        if department is None:
            return err("forbidden", 403)
        request["packing_kind"] = packing_service.department_kind(department)
    if employee.role == Role.OBSERVER and request.method not in ("GET", "HEAD", "OPTIONS"):
        return err("forbidden", 403)
    return await handler(request)


def _scan_json(res: packing_service.ScanResult) -> web.Response:
    return web.json_response({"result": res.result, "part": res.part, "order": res.order,
                              "progress": res.progress, "packed": res.packed_now, "scan_id": res.scan_id})


PHOTO_MAX_BYTES = 3 * 1024 * 1024


def decode_photo(raw) -> bytes | None:
    """Mini App kichraytirib yuborgan JPEG (data URL yoki sof base64) -> bayt; yaroqsiz bo'lsa None."""
    try:
        data = base64.b64decode(str(raw).split(",")[-1], validate=True)
    except (binascii.Error, ValueError):
        return None
    return data if 0 < len(data) <= PHOTO_MAX_BYTES and data[:3] == b"\xff\xd8\xff" else None


def _int(value) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


async def _other_kind(request: web.Request, order_id: int) -> bool:
    """Bo'lim xodimi boshqa turdagi zakazga tegmaydi (masalan korpuschi fasadga)."""
    kind = request["packing_kind"]
    return kind is not None and await packing_service.order_kind(order_id) not in (kind, None)


@routes.get("/orders")
async def list_orders(request: web.Request) -> web.Response:
    state = request.query.get("state", "open")
    if state not in ("open", "packed"):
        return err("invalid_state")
    kind = request["packing_kind"] or request.query.get("kind") or None
    if kind is not None and kind not in packing_service.KINDS:
        return err("invalid_kind")
    return web.json_response(await packing_service.list_orders(state, kind))


@routes.get("/orders/{order_id}")
async def order_detail(request: web.Request) -> web.Response:
    order_id = _int(request.match_info["order_id"])
    data = await packing_service.order_detail(order_id) if order_id is not None else None
    if data is None or (request["packing_kind"] not in (None, data["kind"])):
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
    if await _other_kind(request, order_id):
        return err("not_found", 404)
    res = await packing_service.scan(request.config_dict["bot"], order_id, request["employee"].id, code)
    if res.result == "not_found":
        return err("not_found", 404)
    return _scan_json(res)


@routes.post("/orders/{order_id}/parts/{part_id}/mark")
async def mark(request: web.Request) -> web.Response:
    order_id, part_id = _int(request.match_info["order_id"]), _int(request.match_info["part_id"])
    if order_id is None or part_id is None or await _other_kind(request, order_id):
        return err("not_found", 404)
    try:
        body = await request.json()
    except ValueError:
        body = {}
    photo = None
    if isinstance(body, dict) and body.get("photo"):
        photo = decode_photo(body["photo"])
        if photo is None:
            return err("invalid_photo")
    bot, employee = request.config_dict["bot"], request["employee"]
    res = await packing_service.mark(bot, order_id, part_id, employee.id, photo)
    if res.result == "not_found":
        return err("not_found", 404)
    if res.result == "video_needed":  # fasad: oxirgi dona video bilan — bot chatda kutadi
        await packing_service.request_video(bot, employee, order_id, part_id)
    return _scan_json(res)


@routes.delete("/scans/{scan_id}")
async def undo(request: web.Request) -> web.Response:
    scan_id = _int(request.match_info["scan_id"])
    result = await packing_service.undo_scan(scan_id, request["employee"]) if scan_id is not None else "not_found"
    status = {"ok": 200, "not_found": 404, "forbidden": 403, "packed": 409}[result]
    return web.json_response({"result": result}, status=status)
