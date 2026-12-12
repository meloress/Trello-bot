"""Chat: ▶️ Boshlash, ketma-ket savol-javob.

Qaysi savolga javob kutilayotgani bazada (`checklist_days.asking_question_id`),
xotirada emas — bot 19:00–21:00 oralig'ida qayta ishga tushsa (deploy) ham
xodim yozgan javob yo'qolmaydi.

Birlashgan bot (2026-12-11): /start, ro'yxatdan o'tish va /ball — Trello botniki
(`handlers/common/start.py`, `handlers/common/ball.py`); bu yerda faqat `on_started()` ilgagi.
Shaxsiy chatdagi matn hammaga (Trello, Vazifa) tegishli bo'lishi mumkin, shuning uchun
Checklist matnni FAQAT savoli ochiq odamdan oladi, qolganini `SkipHandler` bilan keyingi
routerga (Vazifa, so'ng Trello'ning "Mini App" javobi) o'tkazadi — `_owner()`."""

import logging
import re
from datetime import date
from html import escape

from aiogram import F, Router
from aiogram.dispatcher.event.bases import SkipHandler
from aiogram.filters import StateFilter
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, ForceReply, InlineKeyboardButton, InlineKeyboardMarkup, Message

from checklist.db import ChecklistQuestion, async_session
from checklist.jobs import START_KB, send
from checklist import logic
from checklist.logic import fmt_ball, is_past_deadline, is_real_answer, local_now, open_day
from checklist import service

router = Router()
logger = logging.getLogger(__name__)

NOT_REGISTERED = "Siz hali ro'yxatdan o'tmagansiz. /start bosing va telefon raqamingizni ulashing."
# Savol xabari "majburiy javob" bilan: Telegram yozish joyini shu savolga javob qilib ochadi —
# shunda javob vazifa yoki boshqa xabar bilan adashmaydi (birlashgan bot, 2026-12-11).
ANSWER_KB = ForceReply(input_field_placeholder="Javobingiz…")
CHOICE_KB = InlineKeyboardMarkup(inline_keyboard=[[
    InlineKeyboardButton(text="✅ Checklist javobi", callback_data="cl:ans", style="success"),
    InlineKeyboardButton(text="📋 Yangi vazifa", callback_data="cl:vz", style="primary")]])


async def _ask_next(message: Message, telegram_id: int, day: date | None = None) -> None:
    """Shu kunning keyingi javobsiz savolini beradi va uni "kutilmoqda" deb belgilaydi."""
    day = day or open_day()
    async with async_session() as session:
        emp = await service.employee_by_tg(session, telegram_id)
        if emp is None:
            await message.answer(NOT_REGISTERED)
            return
        if day is None:
            saturday = local_now().weekday() == logic.SATURDAY
            await message.answer(f"Shanba kungi savollar yakshanba soat {logic.START_TXT} da keladi." if saturday
                                 else f"Savollar bo'lsa, soat {logic.START_TXT} da keladi.")
            return
        questions, answers = await service.progress(session, emp.id, day)
        nxt = service.next_unanswered(questions, answers)
        if not questions:
            await message.answer("Bugun sizga savol yo'q.")
            return
        await service.mark_delivered(session, emp.id, day, nxt.id if nxt else None, set_asking=True)
        await session.commit()
    if nxt is None:
        await message.answer("✅ Rahmat! Barcha savollarga javob berdingiz.")
        return
    idx = questions.index(nxt) + 1
    ball = f" · javobsiz {fmt_ball(-nxt.points)} ball" if nxt.points else ""
    head = f"{logic.day_title(day)} · " if day.weekday() == logic.SATURDAY else ""
    await message.answer(f"{head}Savol {idx}/{len(questions)}{ball}:\n\n<b>{escape(nxt.text)}</b>", parse_mode="HTML",
                         reply_markup=ANSWER_KB)


async def on_started(bot, chat_id: int, employee_id: int) -> None:
    """Xodim botni ochdi (/start yoki ro'yxatdan o'tdi — Trello `start.py` chaqiradi): a'zo bo'ladi
    (21:00 da "hech ochmagan" emas, jarima qoidasi shunga qarab), bugungi savollari kutayotgan
    bo'lsa — ▶️ Boshlash tugmasi."""
    async with async_session() as session:
        await service.add_member(session, employee_id)
        day = open_day()
        if day and is_past_deadline(day):
            day = None  # 21:00 dan keyin kirgan: bugungi kun yopilgan — kechikkan "yetkazildi" jarimaga olib kelmasin
        pending = False
        if day:
            questions, answers = await service.progress(session, employee_id, day)
            pending = service.next_unanswered(questions, answers) is not None
            if pending:
                await service.mark_delivered(session, employee_id, day)
        await session.commit()
    if pending:
        await send(bot, chat_id, f"📝 {logic.day_title(day)}: javob kutilayotgan savollaringiz bor.",
                   reply_markup=START_KB)


@router.callback_query(F.data == "cl:start")
async def begin(callback: CallbackQuery) -> None:
    await callback.answer()
    await _ask_next(callback.message, callback.from_user.id)


async def _pending(session, employee_id: int) -> bool:
    """Ochiq kunda javobsiz savoli bormi (u holda yozgan matni savolga tegishli)."""
    day = open_day()
    if day is None:
        return False
    questions, answers = await service.progress(session, employee_id, day)
    return service.next_unanswered(questions, answers) is not None


async def _owner(message: Message) -> str | None:
    """Shaxsiy chatdagi bu xabar Checklist'nikimi:
    "answer" — javob (yoki navbatdagi savolni berish), "ask" — vazifa bera oladigan odam savolga
    javob qilmay yozdi (vazifami yoki javobmi — so'raymiz), None — Checklist'niki emas."""
    async with async_session() as session:
        emp = await service.employee_by_tg(session, message.from_user.id)
        if emp is None:
            return None
        row = await service.asking(session, emp.id)
        question = await session.get(ChecklistQuestion, row.asking_question_id) if row else None
        answering = question is not None and question.employee_id == emp.id
        if not answering and not await _pending(session, emp.id):
            return None
    reply = message.reply_to_message
    if reply is not None and reply.from_user is not None and reply.from_user.id == message.bot.id:
        return "answer"  # savolga (yoki botning boshqa xabariga) javob qilib yozdi
    if await _can_give_task(emp):
        return "ask"
    return "answer"


async def _can_give_task(emp) -> bool:
    """Vazifa botining "bu xabardan vazifa yaratamizmi?" taklifi shu odamga chiqadimi."""
    from utils import sections  # noqa: PLC0415 — Trello paketi; Checklist testlari busiz ham import bo'ladi
    if not sections.VAZIFA_ENABLED:
        return False
    from vazifa import service as vz  # noqa: PLC0415
    from vazifa.db import async_session as vz_session  # noqa: PLC0415
    async with vz_session() as session:
        vemp = await vz.employee_by_tg(session, emp.telegram_id)
        return vemp is not None and (await vz.is_creator(session, vemp) or await vz.is_installer(session, vemp))


async def _answer(message: Message) -> None:
    """Javobni saqlaydi (savol kutilayotgan bo'lsa) va keyingi savolni beradi."""
    async with async_session() as session:
        emp = await service.employee_by_tg(session, message.from_user.id)
        row = await service.asking(session, emp.id) if emp else None
        question = await session.get(ChecklistQuestion, row.asking_question_id) if row else None
        answering = question is not None and question.employee_id == emp.id
        if answering and not is_real_answer(message.text):
            await message.answer("Javob bo'sh — iltimos, so'z yoki raqam bilan yozing.", reply_markup=ANSWER_KB)
            return
        readers = []
        if answering:
            await service.save_answer(session, emp.id, question, row.day, message.text)
            await session.commit()
            readers = await service.reader_chats(session, question)
    for chat_id in readers:
        try:
            await send(message.bot, chat_id, f"📩 <b>{escape(emp.full_name)}</b> javob berdi\n\n"
                                             f"<b>{escape(question.text)}</b>\n— {escape(message.text[:3000])}")
        except Exception:
            logger.exception("checklist: javob o'quvchiga ketmadi (%s)", chat_id)
    # Hech qaysi savol so'ralmagan bo'lsa — joriy savol beriladi (javob sifatida
    # saqlanmaydi). Yarim tundan keyin kechagi savollarga yozilsa — o'sha kun davom etadi.
    await _ask_next(message, message.from_user.id, row.day if answering else None)


_QUESTION = re.compile(r"Savol \d+/\d+")


def _is_question_reply(message: Message) -> bool:
    reply = message.reply_to_message
    return (reply is not None and reply.from_user is not None and reply.from_user.id == message.bot.id
            and bool(_QUESTION.search(reply.text or "")))


# Savolga JAVOB QILIB yozilgan matn — Vazifa'ning yarim qolgan qadami (sabab, isbot, nom...) ochiq bo'lsa ham
# Checklist'niki: aks holda javob o'sha qadamga ketib (vazifa bekor/rad bo'lib qolardi) saqlanmasdi va
# 21:00 da jarima yozilardi (2026-12-12 audit). Eskirgan qadam yopiladi.
@router.message(F.chat.type == "private", ~StateFilter(None), F.text & ~F.text.startswith("/"))
async def on_question_reply_mid_step(message: Message, state: FSMContext) -> None:
    if not _is_question_reply(message):
        raise SkipHandler()
    await state.clear()
    await _answer(message)


# StateFilter(None): Vazifa'ning qadami (sabab, nom...) kutilayotgan bo'lsa matn o'shanga ketadi.
@router.message(F.chat.type == "private", StateFilter(None), F.text & ~F.text.startswith("/"))
async def on_text(message: Message) -> None:
    owner = await _owner(message)
    if owner is None:
        raise SkipHandler()
    if owner == "ask":
        await message.answer("Bu checklist savoliga javobmi yoki yangi vazifami?", reply_markup=CHOICE_KB,
                             reply_to_message_id=message.message_id)
        return
    await _answer(message)


@router.callback_query(F.data.in_({"cl:ans", "cl:vz"}))
async def on_choice(callback: CallbackQuery, state: FSMContext) -> None:
    """"Javobmi yoki vazifami?" tugmasi: asl matn — shu savol javob qilingan xabar."""
    original = callback.message.reply_to_message if callback.message else None
    await callback.answer()
    try:
        await callback.message.delete()
    except Exception:
        pass
    if original is None or not original.text:
        await callback.message.answer("Xabar topilmadi — qaytadan yozing.")
        return
    if callback.data == "cl:ans":
        await _answer(original)
        return
    from vazifa import handlers as vz_handlers  # noqa: PLC0415 — faqat VAZIFA_ENABLED bo'lsa shu tugma chiqadi
    await vz_handlers.other(original, state)


@router.message(F.chat.type == "private", StateFilter(None), ~F.text)
async def on_non_text(message: Message) -> None:
    """Savoli ochiq oddiy xodim rasm/ovoz yuborsa — javob faqat matn. Vazifa bera oladigan odamniki
    (rasm/video — vazifa) va savoli yo'qlarniki — keyingi routerga."""
    if message.contact is not None or await _owner(message) != "answer":
        raise SkipHandler()
    await message.answer("Iltimos, javobni matn bilan yozing.", reply_markup=ANSWER_KB)
