"""Birlashgan botga o'tish (utils/sections.py bayroqlarini yoqishdan OLDIN, prod'da bir marta).

Nega kerak: Checklist "botni ochgan" xodimga (checklist_members) xabar yetmasa — "ochib, keyin
bloklagan" deb JARIMA yozadi. Eski a'zolar ESKI Checklist/Vazifa botini ochgan; Trello botni ochmagan
bo'lsa, unga Trello bot yoza olmaydi ("can't initiate conversation") — jarima nohaq bo'lardi. Shu
sabab a'zolik Trello bot bo'yicha QAYTA quriladi:

  ochgan (yozsa bo'ladi)      -> checklist_members + vazifa_members (blocked_at NULL)
  ochgan, keyin bloklagan     -> checklist_members + vazifa_members (blocked_at = hozir) — eski qoida: jarima
  hech ochmagan / o'chirilgan -> ikkala jadvaldan o'chiriladi (jarima yo'q, /start bosganda qaytadi)
  tushunarsiz xato            -> tegilmaydi, ro'yxatda ko'rsatiladi

Tekshiruv — `send_chat_action(typing)`: xodimga xabar bormaydi, bir soniya "yozmoqda" ko'rinadi xolos.
Vazifa guruhlari: Trello bot har birida bormi/adminmi.

    .venv/Scripts/python _cutover_sections.py              # faqat hisobot, bazaga yozmaydi
    .venv/Scripts/python _cutover_sections.py --write      # a'zolikni yozadi
    .venv/Scripts/python _cutover_sections.py --write --announce   # + ochganlarga bir martalik xabar
"""

import asyncio
import sys

from aiogram import Bot
from aiogram.exceptions import TelegramBadRequest, TelegramForbiddenError, TelegramRetryAfter
from sqlalchemy import text

from config import settings
from core.database import async_session

ANNOUNCE = ("📣 Endi hammasi shu botda: Checklist savollari, sizga berilgan vazifalar va oylik ball.\n"
            "Eski Checklist va Vazifa botlariga yozish shart emas.\n\n"
            "Vazifalaringiz: /vazifalar · Ball: /ball")

OK, BLOCKED, NEVER, UNKNOWN = "ochgan", "bloklagan", "ochmagan", "noma'lum"


def classify(exc: Exception | None) -> str:
    if exc is None:
        return OK
    msg = str(exc).lower()
    if isinstance(exc, TelegramForbiddenError):
        if "blocked by the user" in msg:
            return BLOCKED
        if "can't initiate" in msg or "deactivated" in msg:
            return NEVER
    if isinstance(exc, TelegramBadRequest) and "chat not found" in msg:
        return NEVER
    return UNKNOWN


async def probe(bot: Bot, chat_id: int) -> tuple[str, str]:
    for _ in range(2):
        try:
            await bot.send_chat_action(chat_id, "typing")
            return OK, ""
        except TelegramRetryAfter as exc:
            await asyncio.sleep(exc.retry_after + 1)
        except Exception as exc:  # noqa: BLE001 — tasniflanadi
            return classify(exc), str(exc)
        finally:
            await asyncio.sleep(0.05)
    return UNKNOWN, "retry"


async def main(write: bool, announce: bool) -> None:
    bot = Bot(settings.bot_token)
    try:
        me = await bot.get_me()
        print(f"Bot: @{me.username}")
        async with async_session() as session:
            emps = (await session.execute(text(
                "SELECT id, full_name, telegram_id FROM employees "
                "WHERE is_active AND telegram_id IS NOT NULL ORDER BY full_name"))).all()
            old_cl = set((await session.execute(text("SELECT employee_id FROM checklist_members"))).scalars())
            old_vz = set((await session.execute(text("SELECT employee_id FROM vazifa_members"))).scalars())
            groups = (await session.execute(text(
                "SELECT chat_id, title FROM vazifa_groups ORDER BY title"))).all()

        result: dict[int, str] = {}
        for emp_id, name, tg in emps:
            status, detail = await probe(bot, tg)
            result[emp_id] = status
            mark = f"  <- {detail}" if status == UNKNOWN else ""
            old = ("C" if emp_id in old_cl else "-") + ("V" if emp_id in old_vz else "-")
            print(f"  {status:10} [{old}] {name}{mark}")
        counts = {s: sum(1 for v in result.values() if v == s) for s in (OK, BLOCKED, NEVER, UNKNOWN)}
        print("Jami:", ", ".join(f"{k} {v}" for k, v in counts.items()),
              f"| eski a'zolar: checklist {len(old_cl)}, vazifa {len(old_vz)}")

        print(f"\nVazifa guruhlari ({len(groups)}):")
        for chat_id, title in groups:
            try:
                member = await bot.get_chat_member(chat_id, me.id)
                state = member.status
            except Exception as exc:  # noqa: BLE001
                state = f"guruhda yo'q ({exc})"
            print(f"  {title} ({chat_id}): {state}")

        if not write:
            print("\n--write berilmadi — bazaga hech narsa yozilmadi.")
            return
        members = [i for i, s in result.items() if s in (OK, BLOCKED)]
        never = [i for i, s in result.items() if s == NEVER]
        blocked = [i for i, s in result.items() if s == BLOCKED]
        # Telegram'i yo'q / faol bo'lmagan xodimlarning eski a'zoligi ham o'chadi — ularga bot yoza olmaydi.
        stale = (old_cl | old_vz) - set(result)
        async with async_session() as session:
            gone = never + list(stale)
            if gone:
                await session.execute(text("DELETE FROM checklist_members WHERE employee_id = ANY(:ids)"), {"ids": gone})
                await session.execute(text("DELETE FROM vazifa_members WHERE employee_id = ANY(:ids)"), {"ids": gone})
            for emp_id in members:
                await session.execute(text(
                    "INSERT INTO checklist_members (employee_id, started_at) VALUES (:i, now()) "
                    "ON CONFLICT (employee_id) DO NOTHING"), {"i": emp_id})
                await session.execute(text(
                    "INSERT INTO vazifa_members (employee_id, started_at, blocked_at) "
                    "VALUES (:i, now(), CASE WHEN :b THEN now() END) "
                    "ON CONFLICT (employee_id) DO UPDATE SET blocked_at = EXCLUDED.blocked_at"),
                    {"i": emp_id, "b": emp_id in blocked})
            await session.commit()
        print(f"\nYozildi: a'zo {len(members)} (bloklagan {len(blocked)}), o'chirildi {len(gone)}.")

        if announce:
            sent = 0
            for emp_id, _name, tg in emps:
                if result[emp_id] != OK:
                    continue
                try:
                    await bot.send_message(tg, ANNOUNCE)
                    sent += 1
                except Exception as exc:  # noqa: BLE001
                    print(f"  xabar ketmadi: {emp_id} ({exc})")
                await asyncio.sleep(0.05)
            print(f"E'lon yuborildi: {sent} ta.")
    finally:
        await bot.session.close()


if __name__ == "__main__":
    asyncio.run(main("--write" in sys.argv, "--announce" in sys.argv))
