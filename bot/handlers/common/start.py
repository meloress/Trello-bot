"""Ro'yxatdan o'tish va Mini App'ga yo'naltirish (5.2-band).

Bot endi barcha rol uchun to'liq Mini App'ga bog'langan — chatda /buyruq
yoki tugmali menyu yo'q, faqat `/start` (ro'yxatdan o'tish + ilova tugmasi)
va `/mijoz` (`handlers/common/client_link.py`, mijozlar uchun — ular xodim
emas, Mini App'ga kira olmaydi). Boshqa istalgan xabar shu modul oxiridagi
"hammasiga javob" handleri orqali ilovani ochishga yo'naltiriladi.
"""

import logging

from aiogram import F, Router
from aiogram.filters import Command, StateFilter
from aiogram.fsm.context import FSMContext
from aiogram.types import InlineKeyboardMarkup, KeyboardButton, Message, ReplyKeyboardMarkup

from core.database import async_session
from db.repositories import EmployeeRepository
from keyboards.miniapp_kb import build_miniapp_button
from services import registration_service
from states.registration_states import RegistrationStates
from utils import sections

logger = logging.getLogger(__name__)

router = Router(name="common_start")
# "Mini App'ni oching" javobi alohida router: birlashgan botda (utils/sections.py) Checklist va
# Vazifa routerlaridan KEYIN, ENG OXIRIDA ulanadi (main.py) — aks holda ularning xabarini yutadi.
fallback_router = Router(name="common_fallback")

_OPEN_APP_TEXT = "📱 Barcha amallar Mini App ichida — pastdagi tugmani bosing."

_CONTACT_KEYBOARD = ReplyKeyboardMarkup(
    keyboard=[[KeyboardButton(text="📱 Telefon raqamni yuborish", request_contact=True)]],
    resize_keyboard=True,
    one_time_keyboard=True,
)


async def _section_hints(employee) -> str:
    """Birlashgan bo'limlar haqida bir-ikki qator (yoqilganlari)."""
    lines = []
    if sections.VAZIFA_ENABLED:
        from vazifa import service as vz  # noqa: PLC0415
        from vazifa.db import async_session as vz_session  # noqa: PLC0415
        async with vz_session() as session:
            vemp = await vz.employee_by_tg(session, employee.telegram_id)
            creator = vemp is not None and await vz.is_creator(session, vemp)
        if creator:
            lines.append("📋 Vazifa berish: rasm, video yoki matnni shu yerga yuboring (forward ham bo'ladi).")
        lines.append("📋 Sizga berilgan vazifalar shu chatga keladi: /vazifalar")
    if sections.CHECKLIST_ENABLED:
        from checklist import logic as cl_logic  # noqa: PLC0415
        lines.append(f"📝 Checklist savollari bo'lsa, soat {cl_logic.START_TXT} da keladi — "
                     f"{cl_logic.DEADLINE_TXT} gacha javob berasiz.")
    if sections.VAZIFA_ENABLED or sections.CHECKLIST_ENABLED:
        lines.append("📊 Oylik ball: /ball")
    return "\n".join(lines)


async def _after_start(message: Message, employee) -> None:
    """Birlashgan bo'limlarning "botni ochdi" ilgaklari: a'zolik (Checklist jarimasi va Vazifa
    yetkazilishi shunga qaraydi), ochmagan paytda yetmay qolgan vazifalar, kutilayotgan savollar.
    Xatosi /start'ni buzmasin — faqat logga. Ishdan bo'shagan xodim — hech biriga (eski botlar ham
    faqat faol xodimni tanirdi)."""
    if not employee.is_active:
        return
    if sections.CHECKLIST_ENABLED:
        try:
            from checklist import handlers as cl_handlers  # noqa: PLC0415
            await cl_handlers.on_started(message.bot, message.chat.id, employee.id)
        except Exception:
            logger.exception("checklist on_started xatosi (employee=%s)", employee.id)
    if sections.VAZIFA_ENABLED:
        try:
            from vazifa import handlers as vz_handlers  # noqa: PLC0415
            from vazifa import service as vz  # noqa: PLC0415
            from vazifa.db import async_session as vz_session  # noqa: PLC0415
            async with vz_session() as session:
                vemp = await vz.employee_by_tg(session, message.from_user.id)
            if vemp is not None:
                await vz_handlers.on_started(message.bot, vemp)
        except Exception:
            logger.exception("vazifa on_started xatosi (employee=%s)", employee.id)


async def _welcome(message: Message, employee, head: str) -> None:
    hints = await _section_hints(employee)
    await message.answer(
        f"{head}\n\n{_OPEN_APP_TEXT}" + (f"\n\n{hints}" if hints else ""),
        reply_markup=_miniapp_keyboard(),
    )
    await _after_start(message, employee)


def _miniapp_keyboard() -> InlineKeyboardMarkup | None:
    miniapp_button = build_miniapp_button()
    if miniapp_button is None:
        return None
    return InlineKeyboardMarkup(inline_keyboard=[[miniapp_button]])


@router.message(Command("start"), F.chat.type == "private")  # guruhda ro'yxatdan o'tish tugmasi chiqmasin
async def cmd_start(message: Message, state: FSMContext) -> None:
    try:
        async with async_session() as session:
            employee = await EmployeeRepository(session).get_by_telegram_id(message.from_user.id)

        if employee is not None and employee.is_active:  # bo'shagan — qaytadan ro'yxatdan o'tadi
            await _welcome(message, employee, f"Xush kelibsiz, {employee.full_name}!")
            return

        await state.set_state(RegistrationStates.waiting_for_contact)
        await message.answer(
            "Xush kelibsiz! Botdan foydalanish uchun avval ro'yxatdan o'tishingiz kerak.\n"
            "Iltimos, pastdagi tugma orqali telefon raqamingizni yuboring "
            "(rahbar sizni shu raqam bilan tizimga kiritgan bo'lishi kerak):",
            reply_markup=_CONTACT_KEYBOARD,
        )
    except Exception:
        logger.exception("cmd_start xatosi (telegram_id=%s)", message.from_user.id)
        await message.answer("Kutilmagan xatolik yuz berdi. Birozdan keyin qayta urinib ko'ring.")


@router.message(RegistrationStates.waiting_for_contact, F.contact)
async def on_contact_received(message: Message, state: FSMContext) -> None:
    if message.contact.user_id != message.from_user.id:
        await message.answer(
            "Iltimos, FAQAT o'zingizning telefon raqamingizni yuboring — pastdagi tugmani bosing:",
            reply_markup=_CONTACT_KEYBOARD,
        )
        return

    phone_number = message.contact.phone_number

    try:
        employee = await registration_service.link_employee_to_telegram(phone_number, message.from_user.id)
    except registration_service.EmployeeNotFoundError:
        await message.answer(
            f"'{phone_number}' raqami bilan xodim bazada topilmadi. "
            "Raqamni tekshiring yoki administratorga murojaat qiling."
        )
        return
    except registration_service.AlreadyLinkedError:
        await state.clear()
        await message.answer(
            "Bu xodim allaqachon boshqa Telegram akkauntga bog'langan. Administratorga murojaat qiling."
        )
        return
    except Exception:
        logger.exception("on_contact_received xatosi (phone=%s)", phone_number)
        await state.clear()
        await message.answer("Kutilmagan xatolik yuz berdi.")
        return

    await state.clear()
    logger.info("Xodim Telegramga bog'landi: %s (telegram_id=%s)", employee.full_name, employee.telegram_id)
    await _welcome(message, employee, f"✅ Muvaffaqiyatli bog'landingiz, {employee.full_name}!")


@router.message(F.chat.type == "private", F.contact, StateFilter(None))
async def on_contact_without_start(message: Message, state: FSMContext) -> None:
    """Kontakt /start'siz keldi (birlashgan bot, 2026-12-11): ro'yxatdan o'tmagan bo'lsa — xuddi
    /start'dagidek bog'laymiz; o'tgan bo'lsa — salomlashuv. Aks holda Vazifa/Checklist'ning eski
    kontakt handlerlari ro'yxatdan o'tkazib, bu yerdagi ilgaklarni chetlab o'tardi."""
    async with async_session() as session:
        employee = await EmployeeRepository(session).get_by_telegram_id(message.from_user.id)
    if employee is not None and employee.is_active:
        await _welcome(message, employee, f"Xush kelibsiz, {employee.full_name}!")
        return
    await on_contact_received(message, state)


@router.message(RegistrationStates.waiting_for_contact)
async def on_non_contact_message(message: Message) -> None:
    """Xavfsizlik uchun qo'lda yozilgan ism/raqam endi qabul qilinmaydi —
    faqat Telegram tomonidan tasdiqlangan kontakt orqali bog'lanish mumkin."""
    await message.answer(
        "Iltimos, pastdagi tugmani bosib telefon raqamingizni yuboring — qo'lda yozish qabul qilinmaydi:",
        reply_markup=_CONTACT_KEYBOARD,
    )


# Faqat shaxsiy chat (2026-12-09): bot guruh admini bo'lsa (upakovka, kroy, zakaz topiclari) guruhdagi
# har xabarga "Mini App'ni oching" deb javob yozardi.
@fallback_router.message(StateFilter(None), F.chat.type == "private")
async def on_any_other_message(message: Message) -> None:
    """Chat endi hech qanday /buyruq yoki tugmali menyuni qo'llab-quvvatlamaydi
    — faol FSM oqimi yo'q holatda kelgan HAR QANDAY xabar shu javobni oladi.
    (Faol FSM oqimi bo'lsa — masalan `/mijoz` yoki ro'yxatdan o'tish — bu
    handler `StateFilter(None)` tufayli ishga tushmaydi, oqim o'z holicha davom etadi.)"""
    async with async_session() as session:
        employee = await EmployeeRepository(session).get_by_telegram_id(message.from_user.id)
    if employee is None or not employee.is_active:
        return  # ro'yxatdan o'tmagan yoki bo'shagan — /start orqali yo'naltiriladi
    await message.answer(_OPEN_APP_TEXT, reply_markup=_miniapp_keyboard())
