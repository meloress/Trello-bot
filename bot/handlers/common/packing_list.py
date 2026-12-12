"""Upakovka (korpus va fasad): Bazis detal ro'yxati (Excel) botga keladi (2026-12-02).

Asosiy yo'l — Melores Office KANALI yoki GURUHI (2026-12-09): Bazis operatori
`.b3d` bilan birga `AA2239_....xlsx` faylni tashlaydi, bot (admin) uni o'zi oladi —
faqat env `PACKING_CHANNEL_IDS`dagi chatdan (kanal ham, guruh ham; boshqasi jim
o'tkaziladi va id'si logga yoziladi). Guruhda bot hujjatni ko'rishi uchun u
guruh ADMINI bo'lishi kerak (yoki BotFather'da privacy o'chirilgan).
Fayl nomida "fasad"/"фасад"/"шпон" bo'lsa — fasad ro'yxati, aks holda korpus
(`packing_service.file_kind`). PDF'dan faqat Bazis'ning "…_Шпон.pdf" (fasad) va "…_Корпус.pdf" (korpus)
kesish kartalari olinadi (`is_list_pdf`).
Zaxira yo'l — admin/rahbar faylni botga SHAXSAN yuboradi (bot hali kanalga
admin qilinmagan bo'lsa ham ishlaydi).

Fayl nomida zakaz raqami bo'lmasa — kanalda jim o'tkaziladi (u yerda boshqa
Excel'lar ham bo'lishi mumkin). `.b3d`, rasm va h.k. umuman ushlanmaydi.
Shaxsiy chatdagi boshqa xabarlar `common_start_router` catch-all'iga o'tadi."""

import asyncio
import logging

from aiogram import Bot, F, Router
from aiogram.dispatcher.event.bases import SkipHandler
from aiogram.types import Message

from config import settings
from core.database import async_session
from db.repositories import EmployeeRepository
from services import packing_service
from utils import sections
from utils.enums import Role

logger = logging.getLogger(__name__)

router = Router(name="common_packing_list")

LIST_EXTENSIONS = (".xlsx", ".csv", ".xls")
UPLOADER_ROLES = (Role.ADMIN, Role.SUPERVISOR)
MAX_BYTES = 10 * 1024 * 1024


def _is_list_file(message: Message) -> bool:
    name = (message.document.file_name or "").lower() if message.document else ""
    return name.endswith(LIST_EXTENSIONS) or packing_service.is_list_pdf(name)


async def _is_uploader(message: Message) -> bool:
    if message.from_user is None:
        return False
    async with async_session() as session:
        employee = await EmployeeRepository(session).get_by_telegram_id(message.from_user.id)
    return employee is not None and employee.is_active and employee.role in UPLOADER_ROLES


def result_text(res: packing_service.SaveResult) -> str:
    what = f"{res.order_number}-zakaz ({packing_service.kind_label(res.kind).lower()})"
    if res.status == "packed":
        return f"ℹ️ {what} allaqachon qadoqlangan — yangi ro'yxat qabul qilinmadi."
    head = "✅ Detal ro'yxati qabul qilindi" if res.status == "created" else "🔄 Detal ro'yxati yangilandi"
    lines = [f"{head}: {what}", f"🧩 {res.kinds} xil detal, {res.pieces} dona"]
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
        # PDF/Excel o'qish sinxron va sekin — alohida oqimda, bot va Mini App to'xtab qolmasin
        parts, skipped = await asyncio.to_thread(packing_service.parse_file, document.file_name, data)
    except packing_service.UnsupportedFormat as exc:
        return f"⚠️ {number}: {exc}"
    except ValueError as exc:
        return f"⚠️ {number}: {exc}"
    if not parts:
        return f"⚠️ {number}: ro'yxatda detal topilmadi (kodi «07-05» yoki o'lchami bo'lishi kerak)."
    kind = packing_service.file_kind(document.file_name)
    res = await packing_service.save_list(bot, number, document.file_name, parts, skipped, kind=kind)
    logger.info("packing: ro'yxat %s %s (%s) — %s, %s dona", number, kind, document.file_name, res.status, res.pieces)
    return result_text(res)


def allowed_channels() -> set[int]:
    return {int(x) for x in settings.packing_channel_ids.replace(" ", "").split(",") if x}


async def _from_shared_chat(message: Message, bot: Bot) -> None:
    """Kanal posti yoki guruh xabari: faqat ruxsat berilgan chatdan, nomida raqami bor fayl.
    Bot u yerga HECH NARSA yozmaydi (foydalanuvchi, 2026-12-11: "kanalga xabar yuborma") — natija faqat logda."""
    if message.chat.id not in allowed_channels():
        # Haqiqiy chat bo'lsa — id shu logdan olinadi.
        logger.warning("packing: ruxsatsiz chat %s (%s) — fayl olinmadi; o'zimizniki bo'lsa PACKING_CHANNEL_IDS'ga qo'shing",
                       message.chat.id, message.chat.title)
        return
    try:
        text = await handle_list_file(message, bot, quiet_unknown=True)
    except Exception:
        logger.exception("packing: kanal fayli xatosi (%s)", message.document.file_name)
        return
    if text and text.startswith("⚠️"):
        logger.warning("packing: kanal fayli olinmadi (%s): %s", message.document.file_name, text)


@router.channel_post(F.document, _is_list_file)
async def on_channel_list(message: Message, bot: Bot) -> None:
    await _from_shared_chat(message, bot)


@router.message(F.chat.type.in_({"group", "supergroup"}), F.document, _is_list_file)
async def on_group_list(message: Message, bot: Bot) -> None:
    await _from_shared_chat(message, bot)


@router.message(F.chat.type == "private", F.document, _is_list_file, _is_uploader)
async def on_private_list(message: Message, bot: Bot) -> None:
    # Birlashgan bot (2026-12-11): nomida zakaz raqami yo'q fayl — ro'yxat emas, rahbar uni vazifa
    # sifatida yuborgan bo'lishi mumkin; Vazifa bo'limiga o'tadi ("Bundan vazifa yaratamizmi?").
    if sections.VAZIFA_ENABLED and packing_service.order_number(message.document.file_name) is None:
        raise SkipHandler()
    try:
        text = await handle_list_file(message, bot, quiet_unknown=False)
    except Exception:
        logger.exception("packing: shaxsiy fayl xatosi")
        text = "⚠️ Ro'yxatni o'qishda kutilmagan xato."
    # Nomida raqam bor, lekin ro'yxat emas ("Smeta 2026.xlsx") — vazifa fayli bo'lishi mumkin, Vazifaga o'tadi
    if sections.VAZIFA_ENABLED and text.startswith("⚠️") and "Fayl juda katta" not in text:
        raise SkipHandler()
    await message.answer(text)


@router.channel_post(F.document)
@router.message(F.document)
async def on_other_document(message: Message) -> None:
    """Olinmagan hujjat (2026-12-09): nomi/turi/file_id logga — Bazis kanaliga nima kelayotganini ko'rish
    uchun (bot eski kanal xabarlarini qayta ololmaydi). Hech kimga hech narsa yozmaydi; shaxsiy
    chatda xabar catch-all'ga o'tadi (`SkipHandler`)."""
    d = message.document
    logger.info("hujjat olinmadi: chat %s (%s) fayl %r %s %s bayt file_id=%s", message.chat.id, message.chat.title,
                d.file_name, d.mime_type, d.file_size, d.file_id)
    raise SkipHandler()
