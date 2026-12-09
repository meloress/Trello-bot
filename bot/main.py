import asyncio

from aiogram import Bot, Dispatcher
from aiogram.types import MenuButtonWebApp, WebAppInfo

from config import settings
from core.logger import setup_logging
from core.scheduler import scheduler
from handlers.common.client_link import router as common_client_link_router
from handlers.common.order_merge import router as common_order_merge_router
from handlers.common.kroy_group import router as common_kroy_group_router
from handlers.common.packing_list import router as common_packing_list_router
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
from services import settings_service


async def main() -> None:
    setup_logging()

    bot = Bot(token=settings.bot_token)
    dp = Dispatcher()

    # Chat endi FAQAT `/start` (ro'yxatdan o'tish + Mini App tugmasi) va
    # `/mijoz` (mijozlar Mini App'ga kira olmaydi) qo'llab-quvvatlaydi —
    # qolgan HAMMA funksiya Mini App ichida (`bot/miniapp/`).
    #
    # TARTIB MUHIM: `common_start_router`ning oxirgi handleri
    # `StateFilter(None)` — HOLAT yo'q holatdagi HAR QANDAY xabarni ushlaydi
    # (aiogram bitta routerning o'z handlerlarini ro'yxatga olish tartibida
    # sinab ko'radi, birinchisi mos kelsa — TO'XTAYDI, keyingi router UMUMAN
    # chaqirilmaydi). Shu sabab `common_start_router` ENG OXIRIDA ro'yxatdan
    # o'tkaziladi — aks holda masalan yangi "/mijoz" xabari (HOLAT=None
    # holatda keladi) shu catch-all'ga tushib qolib, o'ziga mo'ljallangan
    # routerga umuman yetib bormaydi (tekshirilgan: avvalgi tartibda —
    # `common_start_router` birinchi — aynan shu sodir bo'lardi,
    # `_test_router_order.py` repro orqali tasdiqlangan).
    dp.include_router(common_client_link_router)
    dp.include_router(common_order_merge_router)  # faqat callback_query — xabar catch-all'iga tegmaydi
    # Upakovka Excel'i: kanal posti + admin/rahbarning shaxsiy fayli — catch-all'dan OLDIN
    # Kroy guruhi: zakaz raqamini yozadi va xabarni keyingi routerlarga o'tkazadi (SkipHandler) — upakovkadan OLDIN
    dp.include_router(common_kroy_group_router)
    dp.include_router(common_packing_list_router)
    dp.include_router(common_start_router)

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

    scheduler.start()
    try:
        await asyncio.gather(
            dp.start_polling(bot),
            run_miniapp_server(bot, settings.port),
        )
    finally:
        scheduler.shutdown()


if __name__ == "__main__":
    asyncio.run(main())
