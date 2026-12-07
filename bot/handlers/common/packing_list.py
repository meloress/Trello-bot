"""Korpus upakovka: Bazis detal ro'yxati (Excel) botga keladi (2026-12-02).

Asosiy yo'l — Melores Office KANALI: Bazis operatori `.b3d` bilan birga
`AA2239_....xlsx` faylni tashlaydi, bot (kanal admini) uni o'zi oladi —
faqat env `PACKING_CHANNEL_IDS`dagi kanaldan (boshqa kanal jim o'tkaziladi).
Zaxira yo'l — admin/rahbar faylni botga SHAXSAN yuboradi (bot hali kanalga
admin qilinmagan bo'lsa ham ishlaydi).

Fayl nomida zakaz raqami bo'lmasa — kanalda jim o'tkaziladi (u yerda boshqa
Excel'lar ham bo'lishi mumkin). `.b3d`, rasm va h.k. umuman ushlanmaydi.
Shaxsiy chatdagi boshqa xabarlar `common_start_router` catch-all'iga o'tadi."""

import logging

from aiogram import Bot, F, Router
from aiogram.types import Message

from config import settings
from core.database import async_session
from db.repositories import EmployeeRepository
from services import packing_service
from utils.enums import Role

logger = logging.getLogger(__name__)

router = Router(name="common_packing_list")

LIST_EXTENSIONS = (".xlsx", ".csv", ".xls")
UPLOADER_ROLES = (Role.ADMIN, Role.SUPERVISOR)
MAX_BYTES = 10 * 1024 * 1024


def _is_list_file(message: Message) -> bool:
    name = (message.document.file_name or "").lower() if message.document else ""
    return name.endswith(LIST_EXTENSIONS)


async def _is_uploader(message: Message) -> bool:
    if message.from_user is None:
        return False
    async with async_session() as session:
        employee = await EmployeeRepository(session).get_by_telegram_id(message.from_user.id)
    return employee is not None and employee.is_active and employee.role in UPLOADER_ROLES


def result_text(res: packing_service.SaveResult) -> str:
    if res.status == "packed":
        return f"ℹ️ {res.order_number}-zakaz allaqachon qadoqlangan — yangi ro'yxat qabul qilinmadi."
    head = "✅ Detal ro'yxati qabul qilindi" if res.status == "created" else "🔄 Detal ro'yxati yangilandi"
    lines = [f"{head}: {res.order_number}-zakaz", f"🧩 {res.kinds} xil detal, {res.pieces} dona"]
    if res.removed:
        lines.append(f"➖ Ro'yxatdan chiqarildi: {res.removed} xil")
    if res.skipped:
        lines.append(f"ℹ️ Kodsiz qator o'tkazildi: {res.skipped} (furnitura, jami va h.k.)")
    if res.packed_now:
        lines.append("📦 Hamma detal allaqachon belgilangan — zakaz qadoqlandi")
    return "\n".join(lines)


async def handle_list_file(message: Message, bot: Bot, *, quiet_unknown: bool) -> str | None:
    """Faylni o'qib saqlaydi. Javob matni (None — jim o'tkazish)."""
    document = message.document
    number = packing_service.order_number(document.file_name)
    if number is None:
        return None if quiet_unknown else "⚠️ Fayl nomida zakaz raqami yo'q (masalan AA2239_....xlsx)."
    if document.file_size and document.file_size > MAX_BYTES:
        return "⚠️ Fayl juda katta (10 MB dan ortiq)."
    try:
        data = (await bot.download(document)).getvalue()
        rows = packing_service.read_table(document.file_name, data)
        parts, skipped = packing_service.parse_rows(rows)
    except packing_service.UnsupportedFormat as exc:
        return f"⚠️ {number}: {exc}"
    except ValueError as exc:
        return f"⚠️ {number}: {exc}"
    if not parts:
        return f"⚠️ {number}: ro'yxatda kodli detal topilmadi (Обозначение «07-05» ko'rinishida bo'lishi kerak)."
    res = await packing_service.save_list(bot, number, document.file_name, parts, skipped)
    logger.info("packing: ro'yxat %s (%s) — %s, %s dona", number, document.file_name, res.status, res.pieces)
    return result_text(res)


def allowed_channels() -> set[int]:
    return {int(x) for x in settings.packing_channel_ids.replace(" ", "").split(",") if x}


@router.channel_post(F.document.func(lambda d: (d.file_name or "").lower().endswith(LIST_EXTENSIONS)))
async def on_channel_list(message: Message, bot: Bot) -> None:
    if message.chat.id not in allowed_channels():
        # Jim: begona kanalga javob ham yozilmaydi. Haqiqiy kanal bo'lsa — id shu logdan olinadi.
        logger.warning("packing: ruxsatsiz kanal %s (%s) — fayl olinmadi; o'zimizniki bo'lsa PACKING_CHANNEL_IDS'ga qo'shing",
                       message.chat.id, message.chat.title)
        return
    try:
        text = await handle_list_file(message, bot, quiet_unknown=True)
    except Exception:
        logger.exception("packing: kanal fayli xatosi")
        text = "⚠️ Ro'yxatni o'qishda kutilmagan xato — admin tekshiradi."
    if text:
        await message.reply(text)


@router.message(F.chat.type == "private", F.document, _is_list_file, _is_uploader)
async def on_private_list(message: Message, bot: Bot) -> None:
    try:
        text = await handle_list_file(message, bot, quiet_unknown=False)
    except Exception:
        logger.exception("packing: shaxsiy fayl xatosi")
        text = "⚠️ Ro'yxatni o'qishda kutilmagan xato."
    await message.answer(text)
