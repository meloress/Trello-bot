"""/ball — joriy oyning bitta yig'masi (birlashgan bot, 2026-12-11).

Oldin Checklist bot (umumiy ball) va Vazifa bot (vazifa jarimalari) har biri o'z /ball'ini
yuborardi. Endi bitta: manbalar `kpi_logs.reason` prefiksi bo'yicha — web paneldagi `SOURCE_SQL`
bilan bir xil (Checklist:, Vazifa:, Qo'lda:, qolgani Trello). Oy chegarasi — Mini App'ning Ball
bo'limi bilan bir xil (`penalty_service.month_bounds`, UTC). `departments.silent_penalty`
(raspil) — xodimga ball ko'rsatilmaydi, Mini App'dagi kabi.
"""

from datetime import date, datetime, timezone
from html import escape

from aiogram import F, Router
from aiogram.filters import Command
from aiogram.types import Message
from sqlalchemy import select

from core.database import async_session
from db.models import Department, KpiLog
from db.repositories import EmployeeRepository
from services.penalty_service import month_bounds
from utils.formatters import fmt_ball

router = Router(name="common_ball")

MONTHS = ["", "Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentyabr", "Oktyabr",
          "Noyabr", "Dekabr"]
SOURCES = (("Checklist:", "Checklist"), ("Vazifa:", "Vazifa"), ("Qo'lda:", "Qo'lda"))


def source_of(reason: str | None) -> str:
    for prefix, name in SOURCES:
        if (reason or "").startswith(prefix):
            return name
    return "Trello"


VAZIFA_LINES = 10  # eski Vazifa botining /ball'idagidek — har vazifa jarimasi alohida qator


def ball_text(month: int, rows: list[tuple[float, str | None]], pay_day: date | None, vazifa_sum: int,
              vazifa_rows: list[tuple[float, str]] = ()) -> str:
    """Sof: (score, reason) qatorlaridan matn. Jarimalar manba bo'yicha, bonus alohida.
    `vazifa_rows` — qaysi vazifa uchun (yangisi oldin): eski Vazifa botining /ball'i ko'rsatardi."""
    minus: dict[str, float] = {}
    plus = 0.0
    for score, reason in rows:
        score = float(score)
        if score >= 0:
            plus += score
        else:
            name = source_of(reason)
            minus[name] = minus.get(name, 0.0) + score
    lines = [f"📊 <b>{MONTHS[month]}</b>"]
    for name in ("Trello", "Vazifa", "Checklist", "Qo'lda"):
        if name in minus:
            label = "Trello (muddat)" if name == "Trello" else name
            lines.append(f"{label}: {fmt_ball(minus[name])}")
            if name == "Vazifa":
                lines += [f"  • {fmt_ball(score)} — {escape((reason or '')[len('Vazifa:'):].strip())}"
                          for score, reason in vazifa_rows[:VAZIFA_LINES]]
                if len(vazifa_rows) > VAZIFA_LINES:
                    lines.append(f"  … va yana {len(vazifa_rows) - VAZIFA_LINES} ta")
    if plus:
        lines.append(f"Bonus: {fmt_ball(plus)}")
    total = plus + sum(minus.values())
    lines.append(f"<b>Jami: {fmt_ball(total)}</b>" if rows else "Bu oy ball yozilmagan. ✅")
    if vazifa_sum:
        lines.append(f"💰 Vazifa jarima summasi: {vazifa_sum:,} so'm".replace(",", " "))
    if pay_day:
        lines.append(f"Oylik kuni: {pay_day:%d.%m.%Y}")
    return "\n".join(lines)


@router.message(F.chat.type == "private", Command("ball"))
async def cmd_ball(message: Message) -> None:
    now = datetime.now(timezone.utc)
    start, end = month_bounds(now.date())
    async with async_session() as session:
        employee = await EmployeeRepository(session).get_by_telegram_id(message.from_user.id)
        if employee is None or not employee.is_active:
            await message.answer("Siz hali ro'yxatdan o'tmagansiz. /start bosing.")
            return
        if employee.department_id is not None:
            silent = await session.scalar(
                select(Department.silent_penalty).where(Department.id == employee.department_id))
            if silent:
                await message.answer("Bu bo'limda ball ko'rsatilmaydi.")
                return
        rows = [(float(score), reason) for score, reason in await session.execute(
            select(KpiLog.score, KpiLog.reason).where(
                KpiLog.employee_id == employee.id, KpiLog.created_at >= start, KpiLog.created_at < end))]
        pay_day = employee.next_payment_date
    vazifa_sum, vazifa_rows = 0, []
    from utils import sections  # noqa: PLC0415
    if sections.VAZIFA_ENABLED:
        from vazifa import service as vz  # noqa: PLC0415
        from vazifa.db import async_session as vz_session  # noqa: PLC0415
        async with vz_session() as session:
            vazifa_sum = await vz.month_amount(session, employee.id, now)
            penalties = await vz.month_task_penalties(session, employee.id, now)
        # Yashirin bo'limning (raspil) vazifasidagi jarima ko'rsatilmaydi — eski Vazifa /ball'i kabi
        for score, reason, _, silent in penalties:
            if silent and (score, reason) in rows:
                rows.remove((score, reason))
        vazifa_rows = [(score, reason) for score, reason, _, silent in penalties if not silent and score]
    await message.answer(ball_text(now.month, rows, pay_day, vazifa_sum, vazifa_rows), parse_mode="HTML")
