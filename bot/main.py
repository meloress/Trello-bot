import asyncio

import logging

from aiogram import Bot, Dispatcher
from aiogram.types import (BotCommand, BotCommandScopeAllGroupChats, BotCommandScopeAllPrivateChats,
                           MenuButtonWebApp, WebAppInfo)
from apscheduler.schedulers.asyncio import AsyncIOScheduler

from config import settings
from core.logger import setup_logging
from core.scheduler import scheduler
from handlers.common.client_link import router as common_client_link_router
from handlers.common.order_merge import router as common_order_merge_router
from handlers.common.web_security import router as common_web_security_router
from handlers.common.kroy_group import router as common_kroy_group_router
from handlers.common.packing_list import router as common_packing_list_router
from handlers.common.packing_rating import router as common_packing_rating_router
from handlers.common.packing_video import router as common_packing_video_router
from handlers.common.packing_review import router as common_packing_review_router
from handlers.common.ball import router as common_ball_router
from handlers.common.start import fallback_router as common_fallback_router
from handlers.common.start import router as common_start_router
from jobs import (
    daily_sync_job,
    lead_follow_up_job,
    nazorat_trello_watch_job,
    order_topics_job,
    overdue_watch_job,
    reminder_job,
    report_job,
    trello_ingest_job,
)
from miniapp.server import run as run_miniapp_server
from services import settings_service, supply_service
from utils import sections

logger = logging.getLogger(__name__)
_BG: set = set()  # fon vazifalariga havola (GC o'chirmasin)


async def start_sections(bot: Bot, bot_username: str) -> None:
    """Birlashgan bo'limlar (utils/sections.py): o'z jadvallari, rejalashtiruvchisi va ish vaqtlari —
    eski alohida botlarning main.py'sidagi qadamlar aynan shu tartibda. Har birining o'z
    AsyncIOScheduler'i (job id'lari, Sozlamalardan qayta rejalash `jobs.SCHEDULER` orqali)."""
    if sections.CHECKLIST_ENABLED:
        from checklist import db as cl_db, jobs as cl_jobs, logic as cl_logic, service as cl_service  # noqa: PLC0415
        await cl_db.init_db()
        async with cl_db.async_session() as session:
            await cl_service.load_schedule(session)
        cl_jobs.SCHEDULER = AsyncIOScheduler(timezone=cl_logic.TZ, job_defaults={"misfire_grace_time": 300, "coalesce": True})
        cl_jobs.reschedule(bot)
        cl_jobs.SCHEDULER.start()

        async def _catch_up() -> None:  # 21:00 da bot o'chiq bo'lgan bo'lsa — yopilmagan kunlar
            try:
                await cl_jobs.catch_up(bot)
            except Exception:
                logger.exception("checklist catch_up xatosi")
        task = asyncio.create_task(_catch_up())
        _BG.add(task)
        task.add_done_callback(_BG.discard)
        logger.info("Checklist bo'limi yoqildi")
    if sections.VAZIFA_ENABLED:
        from vazifa import db as vz_db, handlers as vz_handlers, jobs as vz_jobs, logic as vz_logic  # noqa: PLC0415
        from vazifa import service as vz_service  # noqa: PLC0415
        await vz_db.init_db()
        vz_handlers.MERGED = True
        vz_jobs.BOT_USERNAME = bot_username
        vz_jobs.SCHEDULER = AsyncIOScheduler(timezone=vz_logic.TZ, job_defaults={"misfire_grace_time": 300, "coalesce": True})
        vz_jobs.schedule_all(bot)
        async with vz_db.async_session() as session:
            vz_jobs.reschedule_stats(bot, (await vz_service.get_settings(session)).stats_times)
        vz_jobs.SCHEDULER.start()
        logger.info("Vazifa bo'limi yoqildi")
    if sections.CHECKLIST_ENABLED or sections.VAZIFA_ENABLED:
        private = [BotCommand(command="start", description="Boshlash")]
        if sections.VAZIFA_ENABLED:
            private.append(BotCommand(command="vazifalar", description="Mening ochiq vazifalarim"))
        private.append(BotCommand(command="ball", description="Oylik ball va jarimalar"))
        if sections.VAZIFA_ENABLED:
            private.append(BotCommand(command="bekor", description="Joriy qadamni bekor qilish"))
        await bot.set_my_commands(private, scope=BotCommandScopeAllPrivateChats())
        if sections.VAZIFA_ENABLED:
            await bot.set_my_commands([BotCommand(command="ulash", description="Guruhni bo'limga ulash")],
                                      scope=BotCommandScopeAllGroupChats())


def build_dispatcher() -> Dispatcher:
    """Routerlar tartibi bilan dispetcher (tests/test_sections_routing.py ham shuni ishlatadi)."""
    dp = Dispatcher()

    # Chat endi FAQAT `/start` (ro'yxatdan o'tish + Mini App tugmasi) va
    # `/mijoz` (mijozlar Mini App'ga kira olmaydi) qo'llab-quvvatlaydi —
    # qolgan HAMMA funksiya Mini App ichida (`bot/miniapp/`).
    #
    # TARTIB MUHIM: "Mini App'ni oching" catch-all'i (`common_fallback_router`,
    # 2026-12-11 gacha `common_start_router`ning oxirgi handleri edi)
    # `StateFilter(None)` — HOLAT yo'q holatdagi HAR QANDAY xabarni ushlaydi
    # (aiogram bitta routerning o'z handlerlarini ro'yxatga olish tartibida
    # sinab ko'radi, birinchisi mos kelsa — TO'XTAYDI, keyingi router UMUMAN
    # chaqirilmaydi). Shu sabab u ENG OXIRIDA ro'yxatdan
    # o'tkaziladi — aks holda masalan yangi "/mijoz" xabari (HOLAT=None
    # holatda keladi) shu catch-all'ga tushib qolib, o'ziga mo'ljallangan
    # routerga umuman yetib bormaydi (tekshirilgan: avvalgi tartibda —
    # `common_start_router` birinchi — aynan shu sodir bo'lardi,
    # `_test_router_order.py` repro orqali tasdiqlangan).
    dp.include_router(common_client_link_router)
    dp.include_router(common_order_merge_router)  # faqat callback_query — xabar catch-all'iga tegmaydi
    dp.include_router(common_web_security_router)  # faqat wsec: tugmalari («Bu men emasman»)
    # Upakovka Excel'i: kanal posti + admin/rahbarning shaxsiy fayli — catch-all'dan OLDIN
    # Kroy guruhi: zakaz raqamini yozadi va xabarni keyingi routerlarga o'tkazadi (SkipHandler) — upakovkadan OLDIN
    dp.include_router(common_kroy_group_router)
    dp.include_router(common_packing_list_router)
    dp.include_router(common_packing_rating_router)  # faqat pk:rt: tugmalari
    dp.include_router(common_packing_video_router)  # fasad oxirgi dona videosi — kutilmasa jim o'tadi
    dp.include_router(common_packing_review_router)  # pkv: tugmalari + rad etish sababi — kutilmasa jim o'tadi
    dp.include_router(common_start_router)
    # Birlashgan bo'limlar (2026-12-11, utils/sections.py) — /start'dan KEYIN (ro'yxatdan o'tish
    # Trello'niki), "Mini App'ni oching" catch-all'idan OLDIN. Checklist Vazifa'dan oldin: savoli
    # ochiq odamning matni javob; qolganini SkipHandler bilan Vazifa'ga o'tkazadi.
    if sections.CHECKLIST_ENABLED or sections.VAZIFA_ENABLED:
        dp.include_router(common_ball_router)
    if sections.CHECKLIST_ENABLED:
        from checklist.handlers import router as checklist_router  # noqa: PLC0415
        dp.include_router(checklist_router)
    if sections.VAZIFA_ENABLED:
        from vazifa.handlers import router as vazifa_router  # noqa: PLC0415
        dp.include_router(vazifa_router)
    dp.include_router(common_fallback_router)
    return dp


async def main() -> None:
    setup_logging()

    bot = Bot(token=settings.bot_token)
    dp = build_dispatcher()

    # Mini App bo'lim tugmasi: faqat MINIAPP_BASE_URL sozlangan bo'lsa (masalan
    # Railway'da public domain yoqilgach) — lokal ishlab chiqishda bu qadam
    # jim o'tkazib yuboriladi, chat funksiyalariga ta'sir qilmaydi.
    if settings.miniapp_base_url:
        await bot.set_chat_menu_button(
            menu_button=MenuButtonWebApp(
                text="Ilova", web_app=WebAppInfo(url=settings.miniapp_base_url)
            )
        )

    # app_settings'ni oldindan keshlab olamiz -- reminder_job/report_job
    # schedule_all() shu yerdan mos sozlamani oladi; admin /reminders yoki
    # /settings (report_time) orqali o'zgartirsa, handler o'sha funksiyani
    # qayta chaqirib job'larni yangilaydi.
    app_settings = await settings_service.get_settings()
    reminder_job.schedule_all(bot, app_settings.reminder_schedule)
    report_job.schedule_all(bot, app_settings.report_time)

    scheduler.add_job(
        daily_sync_job.run, "cron", hour=1, minute=0, args=[bot], id="daily_sync_job"
    )
    scheduler.add_job(
        overdue_watch_job.run, "cron", minute=0, args=[bot], id="overdue_watch_job"
    )
    scheduler.add_job(
        lead_follow_up_job.run, "cron", hour=10, minute=0, args=[bot], id="lead_follow_up_job"
    )
    scheduler.add_job(
        trello_ingest_job.run, "interval", minutes=5, args=[bot], id="trello_ingest_job"
    )
    scheduler.add_job(
        nazorat_trello_watch_job.run, "interval", minutes=1, args=[bot], id="nazorat_trello_watch_job"
    )
    scheduler.add_job(
        order_topics_job.run, "interval", minutes=5, args=[bot], id="order_topics_job"
    )
    order_topics_job.schedule_daily(bot, app_settings.order_topics_time)
    # ta'minot: zakazlar order_topics'dan (raqam bo'yicha bitta qator, sotuvchi karta nomidan)
    scheduler.add_job(supply_service.sync_orders, "interval", minutes=5, id="supply_sync_orders")

    scheduler.start()
    me = await bot.get_me()
    try:  # Vazifa/Checklist ishga tushmasa ham Trello bot (polling, Mini App) ishlayversin (2026-12-12 audit)
        await start_sections(bot, me.username)
    except Exception:
        logger.exception("Vazifa/Checklist bo'limlari ishga tushmadi — Trello bot ishlashda davom etadi")
    try:
        await asyncio.gather(
            dp.start_polling(bot),
            run_miniapp_server(bot, settings.port, me.username),
        )
    finally:
        scheduler.shutdown()


if __name__ == "__main__":
    asyncio.run(main())
