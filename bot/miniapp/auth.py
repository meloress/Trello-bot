"""Telegram WebApp `initData` autentifikatsiyasi (Telegram hujjatlari
bo'yicha HMAC-SHA256 imzo tekshiruvi). Chat handlerlardagi
`middlewares/auth.py`ning Mini App analogi: shu yerda ham foydalanuvchi
`employees.telegram_id` orqali aniqlanadi va so'rovga biriktiriladi — lekin
manba Telegram update emas, brauzer yuborgan `X-Telegram-Init-Data` header.
"""

import hashlib
import hmac
import json
import logging
import re
import time
from urllib.parse import parse_qsl

from aiohttp import web

from config import settings
from core.database import async_session
from db.repositories import EmployeeRepository
from utils.enums import Role
from utils.modules import ENABLED_MODULES

logger = logging.getLogger(__name__)

INIT_DATA_MAX_AGE_SECONDS = 24 * 3600
INIT_DATA_HEADER = "X-Telegram-Init-Data"


class InitDataInvalidError(Exception):
    """`initData` imzosi noto'g'ri, eskirgan yoki formatga mos emas."""


def _verify_init_data(init_data: str, bot_token: str) -> dict[str, str]:
    if not init_data:
        raise InitDataInvalidError("initData bo'sh")

    pairs = dict(parse_qsl(init_data, strict_parsing=True))
    received_hash = pairs.pop("hash", None)
    if not received_hash:
        raise InitDataInvalidError("hash maydoni yo'q")

    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(pairs.items()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    computed_hash = hmac.new(secret_key, data_check_string.encode(), hashlib.sha256).hexdigest()

    if not hmac.compare_digest(computed_hash.encode(), received_hash.encode()):  # baytda: ASCII bo'lmagan hash 500 bermasin
        raise InitDataInvalidError("hash mos kelmadi")

    try:
        auth_date = int(pairs.get("auth_date", "0"))
    except ValueError:
        raise InitDataInvalidError("auth_date noto'g'ri")
    if time.time() - auth_date > INIT_DATA_MAX_AGE_SECONDS:
        raise InitDataInvalidError("initData muddati o'tgan")

    return pairs


@web.middleware
async def auth_middleware(request: web.Request, handler):
    init_data = request.headers.get(INIT_DATA_HEADER, "")
    try:
        pairs = _verify_init_data(init_data, settings.bot_token)
        user = json.loads(pairs["user"])
        telegram_id = int(user["id"])
    except (InitDataInvalidError, KeyError, ValueError, json.JSONDecodeError) as exc:
        logger.info("Mini App autentifikatsiya rad etildi: %s", exc)
        return web.json_response({"error": "unauthorized"}, status=401)

    async with async_session() as session:
        employee = await EmployeeRepository(session).get_by_telegram_id(telegram_id)

    if employee is None:
        return web.json_response({"error": "not_registered"}, status=403)
    if not employee.is_active:
        return web.json_response({"error": "inactive"}, status=403)

    # Vaqtincha o'chirilgan modulga (hozir "Fasad seh") eski keshlangan
    # frontend yoki qo'lda yuborilgan so'rov ham o'tmasin.
    module = request.headers.get("X-Module")
    if module and module not in ENABLED_MODULES:
        return web.json_response({"error": "module_disabled"}, status=403)

    request["employee"] = employee
    return await handler(request)


def role_middleware(*roles: Role):
    """Sub-app darajasida ulanadigan rol tekshiruvi — `RoleAccessMiddleware`ning
    Mini App analogi. `auth_middleware` allaqachon `request["employee"]`ni
    o'rnatgan bo'lishi kerak (parent app'da ulangan)."""

    @web.middleware
    async def middleware(request: web.Request, handler):
        employee = request.get("employee")
        if employee is None or (roles and employee.role not in roles):
            return web.json_response({"error": "forbidden"}, status=403)
        return await handler(request)

    return middleware


# Faqat ADMIN yozadi (2026-12-12 audit): rahbar (SUPERVISOR) ham `/admin`ga kiradi, lekin Sozlamalar
# (bo'lim, sozlama, eslatma, jarima jadvali) va xodim tahrirlash/bo'shatish unga berilmagan — frontend
# yashirardi, server esa o'tkazib yuborardi (rahbar o'zini `role: admin` qila olardi).
_ADMIN_ONLY_WRITES = re.compile(r"/admin/(departments|settings|reminders|penalty-rules|employees/\d+)(/|$)")


@web.middleware
async def admin_only_writes_middleware(request: web.Request, handler):
    employee = request.get("employee")
    if (employee is not None and employee.role != Role.ADMIN
            and request.method not in ("GET", "HEAD", "OPTIONS") and _ADMIN_ONLY_WRITES.search(request.path)):
        return web.json_response({"error": "forbidden"}, status=403)
    return await handler(request)


@web.middleware
async def observer_read_only_middleware(request: web.Request, handler):
    """Kuzatuvchi (TZ 3-band): "faqat ko'rish huquqi, o'zgartirish yo'q".
    `/admin` ma'lumotlarini o'qiy oladi, lekin hech qanday yozuvchi so'rov
    (POST/PUT/DELETE) o'tmaydi — frontend tugmani yashirsa ham, server ham to'sadi."""
    employee = request.get("employee")
    # Yagona istisno — yangi xodim qo'shish (2026-11-14, user); cheklovi `admin.create_employee`da.
    adds_employee = request.method == "POST" and request.path.rstrip("/").endswith("/admin/employees")
    if (employee is not None and employee.role == Role.OBSERVER
            and request.method not in ("GET", "HEAD", "OPTIONS") and not adds_employee):
        return web.json_response({"error": "forbidden"}, status=403)
    return await handler(request)
