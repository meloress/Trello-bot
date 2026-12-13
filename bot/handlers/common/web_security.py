"""Web panel «Bu men emasman» tugmasi (2026-12-13, user: ochiq qolgan kompyuterda begona odam parolni almashtirib
ketmasin). Tasdiqlash kodi va "parolingiz almashtirildi" xabarlarida turadi (`miniapp/internal.security_code` /
`security_notify`). Ikki bosqich: «Bu men emasman» -> «Ha, yopilsin». Yopish = login o'chiriladi (`is_active=false`) va
`token_version+1` — hamma qurilmadagi sessiya, «ishonchli brauzer» cookie'si va kutilayotgan kod shu zahoti ishlamaydi.
Qayta yoqishni admin/rahbar «Panelga kirish» sahifasida qiladi.

web_users — web panelning jadvali (botda modeli yo'q), shuning uchun to'g'ridan SQL. Tugmani faqat loginga bog'langan
xodimning o'zi bosa oladi: UPDATE shartida `employees.telegram_id = bosgan odam`."""

import json
import logging

from aiogram import Bot, F, Router
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup
from sqlalchemy import text

from core.database import async_session
from db.repositories import EmployeeRepository
from services import notification_service
from utils.enums import Role

logger = logging.getLogger(__name__)

router = Router(name="common_web_security")

_LOCK_SQL = text("""
    UPDATE web_users w SET is_active = false, token_version = w.token_version + 1, updated_at = now()
    FROM employees e
    WHERE w.id = :id AND e.id = w.employee_id AND e.telegram_id = :tg
    RETURNING w.id, w.login, w.full_name
""")
_AUDIT_SQL = text("""
    INSERT INTO web_audit_log (user_id, login, action, target, details)
    VALUES (:id, :login, 'security.lock', :target, CAST(:details AS jsonb))
""")


def not_me_keyboard(login_id: int) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[[
        InlineKeyboardButton(text="🚫 Bu men emasman", callback_data=f"wsec:ask:{login_id}", style="danger"),
    ]])


def _confirm_keyboard(login_id: int) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[[
        InlineKeyboardButton(text="🔒 Ha, loginni yopish", callback_data=f"wsec:lock:{login_id}", style="danger"),
        InlineKeyboardButton(text="Bekor", callback_data=f"wsec:no:{login_id}"),
    ]])


def parse(data: str) -> tuple[str, int] | None:
    parts = (data or "").split(":")
    if len(parts) != 3 or parts[0] != "wsec" or parts[1] not in ("ask", "lock", "no") or not parts[2].isdigit():
        return None
    return parts[1], int(parts[2])


async def lock_login(login_id: int, telegram_id: int):
    """-> yopilgan login qatori (id, login, full_name) yoki None (tugma bu odamniki emas / login yo'q)."""
    async with async_session() as session:
        row = (await session.execute(_LOCK_SQL, {"id": login_id, "tg": telegram_id})).first()
        if row is None:
            return None
        await session.execute(_AUDIT_SQL, {
            "id": row.id, "login": row.login[:32], "target": f"{row.login} ({row.full_name})",
            "details": json.dumps({"user_id": row.id, "via": "telegram"}),
        })
        await session.commit()
    return row


@router.callback_query(F.data.startswith("wsec:"))
async def on_web_security(callback: CallbackQuery, bot: Bot) -> None:
    parsed = parse(callback.data)
    if parsed is None:
        await callback.answer()
        return
    kind, login_id = parsed
    if kind == "ask":
        await callback.answer()
        await callback.message.edit_reply_markup(reply_markup=_confirm_keyboard(login_id))
        return
    if kind == "no":
        await callback.answer("Bekor qilindi")
        await callback.message.edit_reply_markup(reply_markup=not_me_keyboard(login_id))
        return

    row = await lock_login(login_id, callback.from_user.id)
    if row is None:
        await callback.answer("Bu tugma sizniki emas yoki login topilmadi", show_alert=True)
        return
    logger.warning("web_security: %s (%s) «Bu men emasman» — login yopildi", row.login, row.id)
    await callback.answer("Login yopildi", show_alert=True)
    note = ("\n\n🔒 Login yopildi: hamma qurilmadan chiqarildi, endi u bilan kirib bo'lmaydi. Adminga xabar ketdi — "
            "u tekshirib, loginni qayta yoqadi.")
    try:
        await callback.message.edit_text(f"{callback.message.text}{note}", reply_markup=None)
    except Exception:
        logger.exception("web_security: xabar yangilanmadi")
    alert = (f"🚨 Web panel: {row.full_name} ({row.login}) Telegram'da «Bu men emasman» bosdi — kimdir uning loginida "
             "kirish/parol/loginlar bilan ish qilmoqchi bo'lgan. Login yopildi va hamma qurilmadan chiqarildi.\n"
             "Egasi bilan gaplashing, «Panelga kirish» sahifasida unga yangi parol bering va loginni yoqing.")
    async with async_session() as session:
        admins = await EmployeeRepository(session).list_by_role(Role.ADMIN)
    for admin in admins:
        if admin.is_active and admin.telegram_id and admin.telegram_id != callback.from_user.id:
            await notification_service._send(bot, admin.telegram_id, alert, report_block=False)
