"""Mini App: ta'minot zakazlari (F1, `services/supply_service.py`).

Kim kiradi: admin, rahbar, sotuvchi (asosiy roli yoki ta'minot roli), ta'minot roli bor har kim.
Sotuvchi faqat o'z zakazini ko'radi — boshqasiga 404 (borligini ham aytmaydi); tekshiruv servisda.
F1'da faqat o'qish."""

from aiohttp import web

from miniapp.util import current_module, err
from services import supply_service
from utils.enums import Role
from utils.modules import MEBEL

routes = web.RouteTableDef()

STATES = ("open", "done", "all")


async def has_access(employee) -> bool:
    return (employee.role in supply_service.FULL_ROLES or employee.role == Role.SELLER
            or bool(await supply_service.roles_of(employee.id)))


@web.middleware
async def supply_access_middleware(request: web.Request, handler):
    employee = request.get("employee")
    if employee is None or current_module(request) == MEBEL or not await has_access(employee):
        return err("forbidden", 403)
    return await handler(request)


@routes.get("/orders")
async def list_orders(request: web.Request) -> web.Response:
    state = request.query.get("state", "open")
    if state not in STATES:
        return err("bad_state")
    return web.json_response({"orders": await supply_service.list_orders(request["employee"], state)})


@routes.get("/orders/{order_id}")
async def order_detail(request: web.Request) -> web.Response:
    try:
        order_id = int(request.match_info["order_id"])
    except ValueError:
        return err("bad_id")
    order = await supply_service.order_detail(request["employee"], order_id)
    if order is None:
        return err("not_found", 404)
    return web.json_response(order)
