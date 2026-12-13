"""Mini App HTTP serveri (aiohttp): statik frontend + `/api/miniapp/*` REST
API. Bot jarayoni ichida, `main.py`da polling bilan bir vaqtda ishga
tushadi (`asyncio.gather`) — alohida deploy/servis emas.

Rol bo'yicha ruxsat sub-app darajasida ulanadi (`role_middleware`): parent
`api_app`ning `auth_middleware`si `request["employee"]`ni o'rnatadi, har bir
rol sub-app'i (`/admin`, `/brigadier`, `/seller`) o'z ustiga qo'shimcha
tekshiruv qo'shadi. `common`/`worker` sub-app darajasiga muhtoj emas — har
qanday RO'YXATDAN O'TGAN xodim uchun ochiq (worker amallari chatdagi kabi
faqat vazifaga BIRIKTIRILGAN bo'lishga tayanadi, rolga emas)."""

import json
from pathlib import Path

from aiogram import Bot
from aiohttp import web

from miniapp.api import admin, brigadier, common, packing, seller, supply, worker
from miniapp.internal import create_internal_app
from miniapp.auth import admin_only_writes_middleware, auth_middleware, observer_read_only_middleware, role_middleware
from utils import sections
from utils.enums import Role

PUBLIC_DIR = Path(__file__).resolve().parent / "public"


async def _index(request: web.Request) -> web.FileResponse:
    """`add_static` "/" so'roviga index.html'ni AVTOMATIK bermaydi (uni
    papka sifatida ko'radi, `show_index=False` bo'lgani uchun 403 qaytaradi)
    — Mini App ochilganda aynan shu "/" so'raladi, shuning uchun aniq route
    kerak. Static mount'dan OLDIN ro'yxatga olinishi kerak."""
    return web.FileResponse(PUBLIC_DIR / "index.html")


@web.middleware
async def no_cache_middleware(request: web.Request, handler) -> web.StreamResponse:
    """Telegram'ning Mini App WebView'i statik fayllarni (JS/CSS) juda
    qattiq keshlaydi: Railway'ga deploy qilingandan keyin ham foydalanuvchi
    eski `app.js`ni ko'rib turaveradi — Telegram'ni fon/oldinga o'tkazish
    yetmaydi, uni TO'LIQ yopib qayta ochish kerak bo'lardi (haqiqiy holat).
    Sababi: `add_static`/`FileResponse` hech qanday `Cache-Control`
    yubormaydi, shuning uchun WebView o'z heuristikasi bilan keshlaydi.

    `no-cache` = "keshla, lekin ISHLATISHDAN OLDIN serverdan so'ra".
    `no-store` EMAS — `FileResponse` `Last-Modified`/`ETag` yuboradi, shuning
    uchun fayl o'zgarmagan bo'lsa javob bo'sh `304` bo'ladi (arzon), o'zgargan
    bo'lsa darhol yangisi keladi. Root ilovaga ulangani uchun statik fayllarni
    ham, `/api/miniapp/*` JSON javoblarini ham qamrab oladi — API javoblari
    ham keshlanmasligi kerak (ball/vazifa holati doim yangi bo'lsin).

    `setdefault` — agar biror handler o'zi aniq `Cache-Control` qo'ysa,
    ustidan yozilmaydi."""
    try:
        response = await handler(request)
    except json.JSONDecodeError:  # buzuq JSON tana — 500 emas, 400 (2026-12-12 audit)
        response = web.json_response({"error": "JSON noto'g'ri"}, status=400)
    response.headers.setdefault("Cache-Control", "no-cache")
    # audit L-3 (2026-12-13): brauzer turini taxmin qilmasin, havola orqali manzil sizmasin. frame-ancestors YO'Q —
    # Telegram Web Mini App'ni iframe ichida ochadi.
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    return response


def _slash_redirect(prefix: str):
    async def handler(request: web.Request) -> web.Response:
        raise web.HTTPFound(f"{prefix}/" + (f"?{request.query_string}" if request.query_string else ""))
    return handler


def mount_sections(app: web.Application, bot: Bot, bot_username: str) -> None:
    """Birlashgan bo'limlar (utils/sections.py): Vazifa va Checklist Mini App'lari shu domenning
    /vazifa/ va /checklist/ yo'lida — Telegram Mini App metodlari boshqa domendan bloklanadi
    (Bot API 10.2), shuning uchun alohida servis emas. Ularning /api/internal/* (web panel) ham shu
    yerda: <domen>/vazifa/api/internal/... — kaliti o'zlariniki (HMAC(DATABASE_URL)).
    `add_static("/")` dan OLDIN ulanishi shart, aks holda "/" statik resursi bu yo'llarni yutadi."""
    if sections.VAZIFA_ENABLED:
        from vazifa import webapp as vz_webapp  # noqa: PLC0415
        app.router.add_get(vz_webapp.PREFIX, _slash_redirect(vz_webapp.PREFIX))
        app.add_subapp(vz_webapp.PREFIX, vz_webapp.create_app(bot, bot_username))
    if sections.CHECKLIST_ENABLED:
        from checklist import webapp as cl_webapp  # noqa: PLC0415
        app.router.add_get(cl_webapp.PREFIX, _slash_redirect(cl_webapp.PREFIX))
        app.add_subapp(cl_webapp.PREFIX, cl_webapp.create_app(bot, bot_username))


def create_app(bot: Bot, bot_username: str = "") -> web.Application:
    api_app = web.Application(middlewares=[auth_middleware])
    api_app.add_routes(common.routes)
    api_app.add_routes(worker.routes)

    admin_app = web.Application(
        middlewares=[role_middleware(Role.ADMIN, Role.SUPERVISOR, Role.OBSERVER), observer_read_only_middleware,
                     admin_only_writes_middleware]
    )
    admin_app.add_routes(admin.routes)
    api_app.add_subapp("/admin", admin_app)

    brigadier_app = web.Application(middlewares=[role_middleware(Role.BRIGADIER, Role.SUPERVISOR)])
    brigadier_app.add_routes(brigadier.routes)
    api_app.add_subapp("/brigadier", brigadier_app)

    seller_app = web.Application(middlewares=[role_middleware(Role.SELLER)])
    seller_app.add_routes(seller.routes)
    api_app.add_subapp("/seller", seller_app)

    # Korpus upakovka: upakovka bo'limi xodimi + admin/rahbar/kuzatuvchi (miniapp/api/packing.py)
    packing_app = web.Application(middlewares=[packing.packing_access_middleware])
    packing_app.add_routes(packing.routes)
    api_app.add_subapp("/packing", packing_app)
    # Ta'minot zakazlari: sotuvchi faqat o'ziniki (miniapp/api/supply.py)
    supply_app = web.Application(middlewares=[supply.supply_access_middleware])
    supply_app.add_routes(supply.routes)
    api_app.add_subapp("/supply", supply_app)

    # 4 MB: oldin upakovka paket rasmi uchun edi (2026-12-12 dan video chatda keladi) — zarari yo'q, qoldi.
    # 15 MB: Vazifa — web paneldan vazifa fayli (10 MB) base64 bilan; so'rov hajmi ROOT ilovadan olinadi.
    max_mb = 15 if sections.VAZIFA_ENABLED else 4
    app = web.Application(middlewares=[no_cache_middleware], client_max_size=max_mb * 1024 * 1024)
    # `add_subapp()` sub-app "state"ni ota-ilovadan avtomatik meros qilib
    # olmaydi — shu sabab "bot" faqat shu (ROOT) darajada saqlanadi, va
    # handlerlar ichida (istalgan chuqurlikdagi sub-app bo'lsa ham)
    # `request.app["bot"]` EMAS, `request.config_dict["bot"]` orqali
    # o'qiladi (aiohttp'ning shu maqsad uchun mo'ljallangan ChainMapProxy'i —
    # `match_info.apps` bo'yicha barcha ota-ilovalarni ko'rib chiqadi).
    app["bot"] = bot
    app.add_subapp("/api/miniapp", api_app)
    app.add_subapp("/api/internal", create_internal_app())  # web panel boshqaruvi
    mount_sections(app, bot, bot_username)
    app.router.add_get("/", _index)
    app.router.add_static("/", PUBLIC_DIR, show_index=False)
    return app


async def run(bot: Bot, port: int, bot_username: str = "") -> None:
    app = create_app(bot, bot_username)
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, host="0.0.0.0", port=port)
    await site.start()
