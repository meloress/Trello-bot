"""Ustanovka brigadiri upakovkani baholaydi (2026-12-12, Upakovka_modul_TZ.md §6).

Karta brigada listidan chiqqanda (ustanovka tugadi — Vazifa bo'limi `jobs.ask_ratings` buni topadi) o'sha
brigadirga shu xabar ham boradi: zakazning qadoqlangan har upakovkasi (fasad, korpus) — alohida qator, uch
tugma: Bonus / Norma / Sifatsiz. Bir zakazga bitta baho (keyin — faqat web panelda admin tuzatadi). Pul baho
qo'yilgan oyning balansiga (`packing_service.rate`). Bosilmasa — hech narsa yozilmaydi (= norma, TZ §12.3)."""

import logging
from html import escape

from aiogram import F, Router
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup

from core.database import async_session
from db.repositories import EmployeeRepository
from services import packing_service
from utils.enums import Role

logger = logging.getLogger(__name__)
router = Router(name="common_packing_rating")

LABELS = {"bonus": "👍 Bonus", "norm": "👌 Norma", "bad": "👎 Sifatsiz / chala"}
KIND = {"fasad": "Fasad", "korpus": "Korpus"}
RATERS = (Role.BRIGADIER, Role.ADMIN, Role.SUPERVISOR)


def keyboard(targets: list[dict]) -> InlineKeyboardMarkup:
    rows = []
    for t in targets:
        rows.append([InlineKeyboardButton(text=f"{KIND[t['kind']]} upakovkachini baholang:", callback_data="pk:rt:x")])
        rows.append([InlineKeyboardButton(text=LABELS[r], callback_data=f"pk:rt:{t['order_id']}:{r}",
                                          **({"style": "success"} if r == "bonus" else
                                             {"style": "danger"} if r == "bad" else {}))
                     for r in ("bonus", "norm", "bad")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


def question(number: str, targets: list[dict]) -> str:
    lines = [f"📦 <b>{escape(number)}-zakaz</b> — upakovka sifatini baholang."]
    for t in targets:
        lines.append(f"• {KIND[t['kind']]}: {escape(t['packers'] or '—')}")
    lines.append("\nBonus — umuman defekt yo'q. Norma — pul o'zgarmaydi. Sifatsiz / chala — jarima.")
    return "\n".join(lines)


async def ask(bot, number: str, telegram_id: int) -> bool:
    """Ustanovka tugadi: qadoqlangan, hali baholanmagan upakovkalar bo'lsa — brigadirga savol."""
    targets = await packing_service.rating_targets(number)
    if not targets:
        return False
    await bot.send_message(telegram_id, question(number, targets), reply_markup=keyboard(targets), parse_mode="HTML")
    return True


@router.callback_query(F.data.startswith("pk:rt:"))
async def on_rate(callback: CallbackQuery) -> None:
    parts = callback.data.split(":")
    if len(parts) != 4:
        await callback.answer("Pastdagi tugmalardan birini bosing.")
        return
    async with async_session() as session:
        employee = await EmployeeRepository(session).get_by_telegram_id(callback.from_user.id)
    if employee is None or not employee.is_active or employee.role not in RATERS:
        await callback.answer("Baholash — faqat brigadir.", show_alert=True)
        return
    try:
        order_id = int(parts[2])
    except ValueError:
        await callback.answer()
        return
    result, amount = await packing_service.rate(order_id, parts[3], employee.id)
    if result == "already":
        await callback.answer("Bu upakovkaga baho allaqachon qo'yilgan.", show_alert=True)
        return
    if result != "ok":
        await callback.answer("Baholab bo'lmadi.", show_alert=True)
        return
    money = f" ({amount:+,} so'm)".replace(",", " ") if amount else ""
    await callback.answer(f"Qabul qilindi: {LABELS[parts[3]]}{money}")
    # Baholangan qator xabardan olinadi; hammasi baholansa — tugmalar yo'qoladi.
    markup = callback.message.reply_markup if callback.message else None
    if markup is not None:
        rows = []
        for row in markup.inline_keyboard:
            if any(b.callback_data and b.callback_data.startswith(f"pk:rt:{order_id}:") for b in row):
                if rows:
                    rows.pop()  # sarlavha qatori
                continue
            rows.append(row)
        try:
            await callback.message.edit_reply_markup(reply_markup=InlineKeyboardMarkup(inline_keyboard=rows) if any(
                any(b.callback_data != "pk:rt:x" for b in r) for r in rows) else None)
        except Exception:  # xabar eski yoki o'zgarmagan — baho baribir yozildi
            logger.info("packing rating: tugmalarni yangilab bo'lmadi")
