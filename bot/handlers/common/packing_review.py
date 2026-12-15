"""Paket videosini rahbar tekshiradi (2026-12-15, foydalanuvchi).

Video rahbar/kuzatuvchilarga «✅ Tasdiqlash / ❌ Rad etish» tugmalari bilan boradi
(`notification_service.notify_packing_done`). Kim birinchi bossa — o'sha hal qiladi: hamma xabarda tugmalar
o'rniga «✅ Tasdiqladi: Ism Familiya» chiqadi (ism bosilsa — uning Telegrami ochiladi). «Rad etish» bosilsa bot
sababni so'raydi — matn, ovozli xabar yoki videoxabar; sabab kelgach qaror yoziladi va sabab o'zi ishchiga
uzatiladi va zakaz qayta ochiladi (`packing_service.decide_video`): ishchi qayta o'rab «Tayyor» + yangi video bosadi,
Trello kartasi joyida qoladi, pul yangi video tasdiqlanganda yoziladi.
"""

import logging
from datetime import datetime, timedelta, timezone
from html import escape

from aiogram import Bot, F, Router
from aiogram.dispatcher.event.bases import SkipHandler
from aiogram.exceptions import TelegramAPIError
from aiogram.filters import StateFilter
from aiogram.types import CallbackQuery, ForceReply, InlineKeyboardMarkup, Message

from core.database import async_session
from db.models.employee import Employee
from db.repositories import EmployeeRepository
from keyboards.miniapp_kb import build_miniapp_button
from services import packing_service
from utils.formatters import format_dt

logger = logging.getLogger(__name__)
router = Router(name="common_packing_review")

REASON_WAIT = timedelta(hours=1)
ASK_REASON = ("❌ Nima sababdan rad etyapsiz?\nYozing yoki ovozli xabar / videoxabar yuboring — "
              "shu xabar ishchiga yetkaziladi.")
REOPENED = ("🔁 Zakaz qayta ochildi. Kamchilikni tuzatib qayta o'rang, keyin Mini App'da «Tayyor»ni bosing va "
            "yangi video yuboring.")
# ponytail: sabab kutilayotganlar jarayon xotirasida — deploy bo'lsa yo'qoladi, rahbar «Rad etish»ni qayta bosadi.
_reason_wait: dict[int, tuple[int, int, datetime]] = {}  # employee_id -> (zakaz, savol xabari id, vaqt)


def _link(employee: Employee) -> str:
    name = escape(employee.full_name, quote=False)
    return f'<a href="tg://user?id={employee.telegram_id}">{name}</a>' if employee.telegram_id else name


async def _employees(ids) -> list[Employee]:
    async with async_session() as session:
        found = [await session.get(Employee, i) for i in ids]
    return [e for e in found if e is not None]


async def _close_messages(bot: Bot, review: dict, line: str) -> None:
    """Hamma tugmali xabarda tugmalar o'rniga kim hal qilgani."""
    body = f"{review['text']}\n\n{line}"
    for chat_id, message_id, kind, _ in review.get("msgs", []):
        try:
            if kind == "caption":
                await bot.edit_message_caption(chat_id=chat_id, message_id=message_id, caption=body,
                                               parse_mode="HTML", reply_markup=None)
            else:
                await bot.edit_message_text(body, chat_id=chat_id, message_id=message_id,
                                            parse_mode="HTML", reply_markup=None)
        except TelegramAPIError:
            logger.warning("upakovka videosi xabari tahrirlanmadi (chat=%s, id=%s)", chat_id, message_id)


async def _decided_text(review: dict) -> str:
    who = await _employees([review["by"]]) if review.get("by") else []
    verb = "tasdiqlagan" if review.get("decision") == "ok" else "rad etgan"
    return f"Bu videoni {who[0].full_name} allaqachon {verb}." if who else "Bu video allaqachon ko'rib chiqilgan."


async def _employee(telegram_id: int) -> Employee | None:
    async with async_session() as session:
        employee = await EmployeeRepository(session).get_by_telegram_id(telegram_id)
    return employee if employee is not None and employee.is_active else None


@router.callback_query(F.data.startswith("pkv:"))
async def on_review(callback: CallbackQuery, bot: Bot) -> None:
    parts = callback.data.split(":")
    if len(parts) != 3 or parts[1] not in ("ok", "no") or not parts[2].isdigit():
        await callback.answer()
        return
    order_id = int(parts[2])
    employee = await _employee(callback.from_user.id)
    if employee is None:
        await callback.answer("Bu tugma siz uchun emas.", show_alert=True)
        return
    if parts[1] == "no":
        status, review = await packing_service.decide_video(order_id, employee.id)
    else:
        status, review = await packing_service.decide_video(order_id, employee.id, "ok")
    if status == "decided":
        await callback.answer(await _decided_text(review), show_alert=True)
        return
    if status != "ok":
        await callback.answer("Bu tugma siz uchun emas." if status == "not_allowed" else "Zakaz topilmadi.",
                              show_alert=True)
        return
    if parts[1] == "no":
        prompt = await bot.send_message(callback.from_user.id, ASK_REASON,
                                        reply_markup=ForceReply(input_field_placeholder="Rad etish sababi"))
        _reason_wait[employee.id] = (order_id, prompt.message_id, datetime.now(timezone.utc))
        await callback.answer()
        return
    when = format_dt(datetime.now(timezone.utc))
    await _close_messages(bot, review, f"✅ Tasdiqladi: {_link(employee)} · {when}")
    for worker in await _employees(review.get("workers", [])):
        if worker.telegram_id:
            try:
                await bot.send_message(worker.telegram_id, f"✅ «{review['title']}» — paket videosi tasdiqlandi.\n"
                                                           f"Tasdiqladi: {_link(employee)}", parse_mode="HTML")
            except TelegramAPIError:
                logger.warning("tasdiq xabari ketmadi (telegram_id=%s)", worker.telegram_id)
    await callback.answer("Tasdiqlandi")


# StateFilter(None): boshqa bo'limning qadami ochiq bo'lsa — xabar o'shaniki. Sabab kutilmasa — jim o'tadi.
@router.message(F.chat.type == "private", StateFilter(None))
async def on_reason(message: Message, bot: Bot) -> None:
    if not _reason_wait or (message.text or "").startswith("/"):
        raise SkipHandler
    employee = await _employee(message.from_user.id)
    wait = _reason_wait.get(employee.id) if employee is not None else None
    if wait is None:
        raise SkipHandler
    order_id, prompt_id, at = wait
    if datetime.now(timezone.utc) - at > REASON_WAIT:
        _reason_wait.pop(employee.id, None)
        raise SkipHandler
    reply = message.reply_to_message
    if reply is not None and reply.message_id != prompt_id:  # boshqa xabarga javob (Checklist) — o'shaniki
        raise SkipHandler
    if not (message.text or message.voice or message.video_note or message.video or message.audio):
        await message.answer("Sababni yozing yoki ovozli xabar / videoxabar yuboring.")
        return
    _reason_wait.pop(employee.id, None)
    status, review = await packing_service.decide_video(order_id, employee.id, "no")
    if status == "decided":
        await message.answer(await _decided_text(review))
        return
    if status != "ok":
        await message.answer("Zakaz topilmadi.")
        return
    when = format_dt(datetime.now(timezone.utc))
    await _close_messages(bot, review, f"❌ Rad etdi: {_link(employee)} · {when}")
    sent = 0
    for worker in await _employees(review.get("workers", [])):
        if not worker.telegram_id:
            continue
        try:
            await bot.send_message(worker.telegram_id, f"❌ «{review['title']}» — paket videosi rad etildi.\n"
                                                       f"Rad etdi: {_link(employee)}\nSababi:", parse_mode="HTML")
            await bot.copy_message(worker.telegram_id, message.chat.id, message.message_id)
            button = build_miniapp_button()
            await bot.send_message(worker.telegram_id, REOPENED,
                                   reply_markup=InlineKeyboardMarkup(inline_keyboard=[[button]]) if button else None)
            sent += 1
        except TelegramAPIError:
            logger.warning("rad etish sababi ketmadi (telegram_id=%s)", worker.telegram_id)
    await message.answer("Sabab ishchiga yuborildi." if sent else "Rad etildi, lekin ishchiga yuborib bo'lmadi.")
