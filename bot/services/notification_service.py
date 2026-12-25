"""Telegram bildirishnomalari (3-band: faqat kartaga BELGILANGAN odamlarga signal).

`timer_service`/`penalty_service` singari, DB o'qish o'z sessiyasini ochib-yopadi.
Bu servis yozuv qilmaydi (faqat o'qiydi + xabar yuboradi), shu sababli commit yo'q.
Har bir yuborish `_send()` orqali izolyatsiya qilingan: bitta xodimga xabar
yuborilmay qolishi (masalan, botni bloklagan) qolganlarga ta'sir qilmaydi va
tizimni qulatmaydi.
"""

import html
import logging
from datetime import datetime, timezone

from aiogram import Bot
from aiogram.exceptions import TelegramAPIError, TelegramBadRequest, TelegramForbiddenError
from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup
from sqlalchemy import func, select

from core.database import async_session
from keyboards.miniapp_kb import build_miniapp_button
from db.models.employee import Employee
from db.models.packing import PackingOrder, PackingPart, PackingRecord, PackingScan
from db.models.task import Task
from db.repositories import (
    BrigadeRepository,
    ClientRepository,
    DepartmentRepository,
    EmployeeRepository,
    KpiLogRepository,
    LeadRepository,
    StopLogRepository,
    TaskAssignmentRepository,
    TaskClaimRepository,
    TaskRepository,
    TaskSellerRepository,
)
from utils.enums import ClaimActionType, ReminderUrgency, Role, TaskType
from utils.formatters import fmt_ball, format_dt as _format_dt
from utils.modules import MEBEL

logger = logging.getLogger(__name__)

# Uchta claim xabari (yuborildi/tasdiqlandi/rad etildi) shu yagona jadvaldan
# o'qiydi — ilgari har biri o'z ternary'sini yozardi, ya'ni uchinchi amal
# (RESUME) qo'shilishi bilan hammasi "Yakunlash" deb ko'rsatar edi.
CLAIM_ACTION_LABELS = {
    ClaimActionType.PAUSE: "Pauza",
    ClaimActionType.FINISH: "Yakunlash",
    ClaimActionType.RESUME: "Davom ettirish",
}


async def _department_name(session, department_id: int | None) -> str | None:
    """Xabar matniga qo'shiladigan bo'lim nomi — bitta odam bir nechta
    brigadaga rahbarlik qilganda xabar qaysi bo'lim haqida ekani ko'rinishi
    uchun (masalan Kraska va Shkurka)."""
    if department_id is None:
        return None
    department = await DepartmentRepository(session).get_by_id(department_id)
    return department.name if department is not None else None


async def _is_mebel(session, department_id: int | None) -> bool:
    """Mebel moduli ("Fasad seh") MUZLATILGAN — SPEC.md kiritgan yangi
    xabarnoma kanallari (sex guruhi, rahbar zanjiri) unga umuman
    qo'llanmaydi. Ustunlarni bo'sh qoldirish yetarli emas: admin Mini
    App'dan mebel bo'limiga guruh ID yoki mebel xodimiga rahbar yozib
    qo'ysa, muzlatilgan modulning xabar oqimi jimgina o'zgarib ketardi.
    Shu sabab tekshiruv ma'lumotda emas, KODDA."""
    if department_id is None:
        return False
    department = await DepartmentRepository(session).get_by_id(department_id)
    return department is not None and department.module == MEBEL


async def _department_chat_id(session, department_id: int | None) -> str | None:
    """SPEC.md §8: "har sexning o'z Telegram guruhi bor" —
    `departments.telegram_chat_id`. NULL = guruh sozlanmagan, guruhga
    hech narsa yuborilmaydi (xato emas, standart holat). Mebel bo'limlari
    uchun har doim `None` (`_is_mebel` izohiga qarang)."""
    if department_id is None:
        return None
    department = await DepartmentRepository(session).get_by_id(department_id)
    if department is None or department.module == MEBEL:
        return None
    return department.telegram_chat_id


async def _add_supervisors(session, recipients: dict, department_id: int | None) -> None:
    """TZ 3-band/7.2-jadval: nazoratchi (sex nachalnigi) muddat signallarining
    doimiy qabul qiluvchisi — "rahbarga boradigan barcha signallar unga ham
    parallel boradi".

    Ilgari bu tsikl sakkizta xabar funksiyasida ayni holda takrorlanardi va
    faqat `list_by_department()` ni tekshirardi. Ya'ni BO'LIMSIZ nazoratchi
    hech qanday signal olmasdi — vaholanki tizimning qolgan qismida bo'limsiz
    SUPERVISOR "global" hisoblanadi (`miniapp/api/admin.py._department_scope_ok`
    bilan bir xil kelishuv). Amalda mavjud yagona nazoratchining bo'limi bo'sh
    edi, ya'ni TZ 7.2 jadvalidagi to'rt signalning HECH BIRI unga bormasdi:
    Mini App'da hammasi ko'rinardi, Telegramga esa jimlik.

    ponytail: bo'limsiz nazoratchi ikkala modulning signalini oladi. Bugun
    zarari yo'q (Nazorat Trelloda 0 vazifa). Modul bo'yicha ajratish kerak
    bo'lganda to'g'ri yo'l — nazoratchiga bo'lim biriktirish, `employees`ga
    modul ustuni qo'shish emas."""
    employee_repo = EmployeeRepository(session)
    for employee in await employee_repo.list_by_role(Role.SUPERVISOR):
        if employee.department_id is None or employee.department_id == department_id:
            recipients[employee.id] = employee.telegram_id

    # Kuzatuvchi (TZ 3-band, "faqat ko'rish") butun Nazorat Trello jarayonini
    # bo'limsiz nazoratchi kabi kuzatadi — bo'limidan qat'i nazar hammasini oladi.
    # Mebel ("Fasad seh") signallari unga bormaydi: u yerda bu rol umuman yo'q.
    observers = await employee_repo.list_by_role(Role.OBSERVER)
    if observers and not await _is_mebel(session, department_id):
        for employee in observers:
            recipients[employee.id] = employee.telegram_id


async def _supervisor_chat_ids(session, department_id: int | None, exclude: set[int]) -> list:
    """Nazoratchilarning chat id'lari, ASOSIY matnni allaqachon olganlarsiz.

    Nega alohida ro'yxat, `recipients`ga qo'shish emas: nazoratchiga ishchi
    matni ("Sizga yangi vazifa") mos kelmaydi — unga hodisa uchinchi shaxs
    ohangida kerak ("Mahmudov Abrorxon ishni oldi"). `exclude` bitta odam
    ikki xil matnli xabarni birato'la olib qolmasligi uchun (nazoratchi ayni
    paytda ijrochi yoki rahbar bo'lib qolgan holat)."""
    recipients: dict[int, int | None] = {}
    await _add_supervisors(session, recipients, department_id)
    return [
        telegram_id
        for employee_id, telegram_id in recipients.items()
        if employee_id not in exclude and telegram_id
    ]


def _deadline_window(deadline) -> str:
    """"(3 kun)" / "(14 soat)" — muddat qancha qolganini nazoratchi bir
    qarashda ko'rishi uchun. Muddat yo'q yoki o'tib ketgan bo'lsa bo'sh."""
    if deadline is None:
        return ""
    seconds = (deadline - datetime.now(timezone.utc)).total_seconds()
    if seconds <= 0:
        return ""
    days = int(seconds // 86400)
    return f" ({days} kun)" if days >= 1 else f" ({int(seconds // 3600)} soat)"


async def _add_managers(session, recipients: dict, department_id: int | None) -> None:
    """SPEC.md §7/§8: "rahbar (`user.manager_id`) ham xabarnomaga ulanadi".
    Mavjud qabul qiluvchilarning bevosita rahbarlarini qo'shadi. Mebel
    vazifasi bo'lsa hech narsa qilmaydi (`_is_mebel` izohiga qarang).

    ponytail: bitta pog'ona — rahbarning rahbari qo'shilmaydi. Butun
    ierarxiya kerak bo'lsa shu yerda tsiklga aylantiriladi (halqadan
    himoya bilan); hozircha tashkilotda ikki pog'ona bor."""
    if await _is_mebel(session, department_id):
        return
    employee_repo = EmployeeRepository(session)
    for employee_id in list(recipients):
        employee = await employee_repo.get_by_id(employee_id)
        if employee is None or employee.manager_id is None:
            continue
        manager = await employee_repo.get_by_id(employee.manager_id)
        if manager is not None:
            recipients.setdefault(manager.id, manager.telegram_id)


# TZ 5.6-band: bir xil xodim haqida adminlarga qayta-qayta signal
# yubormaslik uchun — jarayon ichidagi to'plam.
# ponytail: xotirada, bot qayta ishga tushsa tozalanadi (ya'ni signal bir
# marta takrorlanadi — bu zarar emas, aksincha eslatma). Doimiy hisob va
# "necha kundan beri bloklangan" kerak bo'lsa, `employees`ga
# `notifications_blocked_at` ustuni qo'shiladi.
_blocked_reported: set[int] = set()


async def _report_blocked(bot: Bot, telegram_id: int | str) -> None:
    """TZ 5.6-band: "xabarnomani foydalanuvchi o'chira olmasligi kerak".

    Telegram'da buni MAJBURLAB bo'lmaydi — har qanday foydalanuvchi chatni
    "mute" qilishi yoki botni bloklashi mumkin, va Bot API bu holatni
    so'rash imkonini bermaydi. Majburlab bo'lmaydigan narsani KO'RINADIGAN
    qilamiz: bloklash `TelegramForbiddenError` orqali BILINADI, shuning
    uchun bunday xodim aniqlanib, bevosita rahbariga va barcha ADMIN'larga
    signal yuboriladi. Ya'ni "jimgina o'chirib qo'yish" imkoni yo'qoladi —
    ilgari bu holat faqat log faylida qolib ketardi, hech kim ko'rmasdi.

    (Mute'ni — ovozsiz rejimni — bot umuman ko'ra olmaydi; unga qarshi
    yagona chora tashkiliy, texnik emas.)"""
    try:
        employee_telegram_id = int(telegram_id)
    except (TypeError, ValueError):
        return  # sex guruhi yoki noma'lum chat — xodim emas
    if employee_telegram_id in _blocked_reported:
        return

    async with async_session() as session:
        employee_repo = EmployeeRepository(session)
        employee = await employee_repo.get_by_telegram_id(employee_telegram_id)
        if employee is None:
            return
        # Mebel ("Fasad seh") MUZLATILGAN: TZ 5.6 — Nazorat Trello talabi, va
        # bu yangi xabar kanali. Mebel adminlariga ilgari bo'lmagan xabar
        # yuborish — o'sha modulning xatti-harakatini o'zgartirish demak.
        # Xodimning O'Z bo'limi tekshiriladi (`notify_penalty_applied` bilan
        # bir xil naqsh) — bu yerda vazifa/bo'lim konteksti yo'q.
        if await _is_mebel(session, employee.department_id):
            return
        recipients: dict[int, int | None] = {}
        if employee.manager_id is not None:
            manager = await employee_repo.get_by_id(employee.manager_id)
            if manager is not None:
                recipients[manager.id] = manager.telegram_id
        for admin in await employee_repo.list_by_role(Role.ADMIN):
            recipients[admin.id] = admin.telegram_id
        recipients.pop(employee.id, None)  # bloklagan odamning o'ziga yubormaymiz

    _blocked_reported.add(employee_telegram_id)
    text = (
        f"🔕 {employee.full_name} botni bloklagan yoki chatni o'chirgan — "
        "unga tizim xabarnomalari (vazifa, muddat, jarima) YETIB BORMAYAPTI.\n"
        "Iltimos, botni qayta ishga tushirishini so'rang."
    )
    for admin_telegram_id in recipients.values():
        # `report_block=False`: adminning o'zi ham bloklagan bo'lsa, cheksiz
        # rekursiya boshlanib ketmasligi uchun.
        await _send(bot, admin_telegram_id, text, report_block=False)


async def _send(
    bot: Bot,
    telegram_id: int | str | None,
    text: str,
    *,
    reply_markup: InlineKeyboardMarkup | None = None,
    report_block: bool = True,
    parse_mode: str | None = None,
) -> bool:
    """Bitta chatga (xodim yoki sex guruhi) xabar yuboradi. Xato tizimni
    qulatmaydi — faqat log qiladi.

    `report_block=False` — faqat `_report_blocked()` ichidan, rekursiyani
    to'xtatish uchun."""
    if telegram_id is None:
        return False
    try:
        await bot.send_message(telegram_id, text, reply_markup=reply_markup,
                               **({"parse_mode": parse_mode} if parse_mode else {}))
        return True
    except TelegramForbiddenError:
        logger.warning("Xodim botni bloklagan yoki chatni o'chirgan (telegram_id=%s)", telegram_id)
        if report_block:
            try:
                await _report_blocked(bot, telegram_id)
            except Exception:
                logger.exception("_report_blocked xatosi (telegram_id=%s)", telegram_id)
    except TelegramBadRequest as exc:
        logger.warning("Noto'g'ri so'rov, xabar yuborilmadi (telegram_id=%s): %s", telegram_id, exc)
    except TelegramAPIError as exc:
        logger.error("Telegram API xatosi (telegram_id=%s): %s", telegram_id, exc)
    return False


async def notify_trello_card_assigned(
    bot: Bot,
    *,
    trello_member_id: str,
    member_name: str | None,
    card_name: str,
    list_name: str | None,
    due,
    card_member_ids: list[str] = (),
    at: datetime | None = None,
) -> None:
    """Nazorat Trello: zakaz FAQAT Trello'da beriladi — kartaga a'zo
    qo'shilganda (`jobs/nazorat_trello_watch_job.py`):

    - qo'shilgan ISHCHIga — "Sizga yangi zakaz" (muddati bilan);
    - qo'shilgan SOTUVCHIga — "siz sotuvchi sifatida biriktirildingiz";
    - kartaning a'zosi bo'lgan SOTUVCHIlarga — ishchi qo'shilganda "Zakazingiz
      kroychiga berildi" (bosqich ishchining bo'limidan avtomatik);
    - bo'limsiz nazoratchi va kuzatuvchilarga — uchinchi shaxsda.

    Trello a'zosi xodimga bog'lanmagan bo'lsa ham nazoratchilar xabar oladi
    (Trello'dagi ismi bilan)."""
    async with async_session() as session:
        employee_repo = EmployeeRepository(session)
        employee = await employee_repo.get_by_trello_member_id(trello_member_id)
        department = await _department_name(session, employee.department_id if employee else None)
        sellers = []
        for member_id in card_member_ids:
            if member_id == trello_member_id:
                continue
            member = await employee_repo.get_by_trello_member_id(member_id)
            if member is not None and member.role == Role.SELLER and member.is_active:
                sellers.append(member)
        watchers: dict[int, int | None] = {}
        await _add_supervisors(session, watchers, None)  # bo'limsiz nazoratchi + kuzatuvchi

    due_text = f"{_format_dt(due)}{_deadline_window(due)}" if due else "belgilanmagan"
    # `at` — kartaga qo'shilgan payt: hold ham shu bilan baholanadi.
    if due and due <= (at or datetime.now(timezone.utc)):
        due_text += "\n⚠️ Kartaning muddati o'tib ketgan — yangi muddat qo'yilishi kerak"
    place = f"\n📋 {list_name}" if list_name else ""
    tail = f"{place}\n⏰ Muddat: {due_text}"
    who = employee.full_name if employee is not None else (member_name or "Noma'lum a'zo")
    added_is_seller = employee is not None and employee.role == Role.SELLER

    if employee is not None and employee.is_active:
        if added_is_seller:
            own = f"💼 Siz zakazga sotuvchi sifatida biriktirildingiz: «{card_name}»{tail}"
        else:
            own = f"🆕 Sizga yangi zakaz: «{card_name}»{tail}"
        await _send(bot, employee.telegram_id, own)

    if not added_is_seller:
        # "Kroychi" -> "kroychiga"; bo'lim noma'lum bo'lsa umumiy "ishga".
        stage = f"{department.lower()}ga" if department else "ishga"
        seller_text = f"📌 Zakazingiz {stage} berildi: «{card_name}»\n👷 Ijrochi: {who}{tail}"
        for seller in sellers:
            await _send(bot, seller.telegram_id, seller_text)

    if added_is_seller:
        text = f"💼 {who} — «{card_name}» zakaziga sotuvchi biriktirildi{tail}"
    else:
        text = f"📌 {who} — «{card_name}» zakazini oldi{tail}"
    skip = {employee.id} if employee is not None else set()
    skip |= {s.id for s in sellers}
    for employee_id, telegram_id in watchers.items():
        if employee_id not in skip:
            await _send(bot, telegram_id, text)


async def notify_label_order(bot: Bot, task_id: int, *, list_name: str | None,
                             card_member_ids: list[str] = ()) -> None:
    """Trello'ga kirmaydigan bo'lim (raspil, 2026-11-12): kartaga bo'lim labeli
    qo'yildi — bo'limning hamma ishchisiga "yangi zakaz" (muddati bilan, ball
    haqida hech narsa), kartadagi sotuvchilarga va nazoratchilarga — uchinchi shaxsda."""
    async with async_session() as session:
        task = await TaskRepository(session).get_by_id(task_id)
        if task is None:
            logger.warning("notify_label_order: task %s topilmadi", task_id)
            return
        department = await _department_name(session, task.current_department_id) or "bo'lim"
        staff = await _collect_assignees(session, task_id)
        employee_repo = EmployeeRepository(session)
        # bo'limda brigadir bo'lsa zakaz faqat unga keladi (`trello_hold_service.label_staff`)
        brigadiers = [e for e in [await employee_repo.get_by_id(i) for i in staff] if e and e.role == Role.BRIGADIER]
        sellers = {}
        for member_id in card_member_ids:
            member = await employee_repo.get_by_trello_member_id(member_id)
            if member is not None and member.role == Role.SELLER and member.is_active:
                sellers[member.id] = member.telegram_id
        watchers: dict[int, int | None] = {}
        await _add_supervisors(session, watchers, task.current_department_id)

    due_text = f"{_format_dt(task.deadline)}{_deadline_window(task.deadline)}" if task.deadline else "belgilanmagan"
    tail = (f"\n📋 {list_name}" if list_name else "") + f"\n⏰ Muddat: {due_text}"
    if brigadiers:
        button = build_miniapp_button()
        keyboard = InlineKeyboardMarkup(inline_keyboard=[[button]]) if button else None
        for telegram_id in staff.values():
            await _send(bot, telegram_id, f"🆕 Yangi zakaz: «{task.title}»{tail}\n"
                                          "👉 Mini App → «Yangi ish»: ishchilarni belgilab yuboring.",
                        reply_markup=keyboard)
    else:
        for telegram_id in staff.values():
            await _send(bot, telegram_id, f"🆕 Sizga yangi zakaz: «{task.title}»{tail}")
    for telegram_id in sellers.values():
        await _send(bot, telegram_id, f"📌 Zakazingiz «{department}» bo'limiga berildi: «{task.title}»{tail}")
    nobody = "" if staff else "\n⚠️ Bo'limda botga ulangan xodim yo'q — zakaz hech kimga bormadi"
    who = (f"brigadir {', '.join(e.full_name for e in brigadiers)} taqsimlaydi" if brigadiers
           else f"{len(staff)} kishi")
    text = f"📌 {department} — «{task.title}» zakazini oldi ({who}){tail}{nobody}"
    for employee_id, telegram_id in watchers.items():
        if employee_id not in staff and employee_id not in sellers:
            await _send(bot, telegram_id, text)


async def notify_packing_arrived(bot: Bot, task_id: int, *, has_list: bool, pieces: int) -> None:
    """Korpus upakovka (2026-12-02): karta "raspildan chiqdi" listiga o'tdi —
    upakovkachilarga (Mini App tugmasi bilan) va nazoratchilarga. Detal ro'yxati
    hali tashlanmagan bo'lsa — ikkalasiga ham ogohlantirish."""
    async with async_session() as session:
        task = await TaskRepository(session).get_by_id(task_id)
        if task is None:
            return
        staff = await _collect_assignees(session, task_id)
        watchers: dict[int, int | None] = {}
        await _add_supervisors(session, watchers, task.current_department_id)
        department = await _department_name(session, task.current_department_id)
    what = "Fasad upakovkaga" if "fasad" in (department or "").lower() else "Korpus upakovkaga"
    due_text = f"{_format_dt(task.deadline)}{_deadline_window(task.deadline)}" if task.deadline else "belgilanmagan"
    detail = (f"🧩 {pieces} dona detal" if has_list
              else "⚠️ Detal ro'yxati (Excel) hali tashlanmagan — belgilash ro'yxat kelgach ishlaydi")
    button = build_miniapp_button()
    keyboard = InlineKeyboardMarkup(inline_keyboard=[[button]]) if button else None
    for telegram_id in staff.values():
        await _send(bot, telegram_id, f"📦 {what} keldi: «{task.title}»\n{detail}\n⏰ Muddat: {due_text}\n"
                                      f"👉 Mini App → «{what[:-2]}»", reply_markup=keyboard)
    nobody = "" if staff else f"\n⚠️ «{department}» bo'limida botga ulangan xodim yo'q"
    for employee_id, telegram_id in watchers.items():
        if employee_id not in staff:
            await _send(bot, telegram_id, f"📦 {what} keldi: «{task.title}»\n{detail}\n⏰ Muddat: {due_text}{nobody}")


async def notify_packing_soon(bot: Bot, employee_ids: list[int], *, title: str, pieces: int) -> None:
    """Fasad «malyarka qurishda» listiga tushdi (2026-12-21) — upakovkachilarga oldindan xabar, muddatsiz."""
    async with async_session() as session:
        chats = [c for c in (await session.scalars(select(Employee.telegram_id).where(Employee.id.in_(employee_ids)))).all() if c]
    detail = f"\n🧩 {pieces} dona detal" if pieces else ""
    for chat_id in chats:
        await _send(bot, chat_id, f"🎨 Tez orada fasad upakovkaga keladi: «{title}»\nHozir bo'yoqda quriyapti.{detail}\n"
                                  "⏰ Muddat hali boshlanmadi — «Malyarka sklad»ga tushganda boshlanadi.")


async def notify_packing_assigned(bot: Bot, order_id: int, employee_ids: list[int]) -> None:
    """Web paneldan upakovka zakazi topshirildi (2026-12-12) — o'sha xodim(lar)ga, Mini App tugmasi bilan."""
    async with async_session() as session:
        order = await session.get(PackingOrder, order_id)
        if order is None:
            return
        task = await session.get(Task, order.task_id) if order.task_id else None
        pieces = int(await session.scalar(select(func.coalesce(func.sum(PackingPart.quantity), 0))
                                          .where(PackingPart.order_id == order_id)) or 0)
        chats = [c for c in (await session.scalars(select(Employee.telegram_id).where(Employee.id.in_(employee_ids)))).all() if c]
    title = order.card_name or f"{'Fasad' if order.kind == 'fasad' else 'Zakaz'} {order.order_number}"
    detail = f"🧩 {pieces} dona detal" if pieces else "⚠️ Detal ro'yxati hali kelmagan — kelgach belgilaysiz"
    due = f"\n⏰ Muddat: {_format_dt(task.deadline)}{_deadline_window(task.deadline)}" if task and task.deadline else ""
    button = build_miniapp_button()
    keyboard = InlineKeyboardMarkup(inline_keyboard=[[button]]) if button else None
    for chat_id in chats:
        await _send(bot, chat_id, f"📦 Sizga qadoqlash topshirildi: «{title}»\n{detail}{due}\n👉 Mini App → «{'Fasad' if order.kind == 'fasad' else 'Korpus'} upakovka»",
                    reply_markup=keyboard)


async def notify_packing_done(bot: Bot, order_id: int, *, scanner_ids: list[int], had_hold: bool,
                              video: tuple[str, str] | None = None, moved: bool = False,
                              finisher_id: int | None = None) -> None:
    """Zakaz qadoqlandi. Skaner qilganlarga — tasdiq; hold bo'lgan bo'lsa nazoratchi
    `notify_stage_completed`dan biladi (vaqti bilan), bo'lmasa — shu xabar unga ham.
    Qo'lda yopilgan zakazning paket videosi (`video` = (turi, file_id))
    nazoratchilarga har doim boradi;
    qo'lda belgilar soni va qancha vaqtda qo'yilgani ham yoziladi (juda tez bo'lsa ko'rinadi)."""
    async with async_session() as session:
        order = await session.get(PackingOrder, order_id)
        if order is None:
            return
        employee_repo = EmployeeRepository(session)
        workers = {}
        for employee_id in scanner_ids:
            employee = await employee_repo.get_by_id(employee_id)
            if employee is not None:
                workers[employee.id] = employee.telegram_id
        bosses = {}
        if not had_hold or video:
            await _add_supervisors(session, bosses, None)
        manual_n, first, last = (await session.execute(
            select(func.count(PackingScan.id), func.min(PackingScan.scanned_at), func.max(PackingScan.scanned_at))
            .join(PackingPart, PackingPart.id == PackingScan.part_id)
            .where(PackingPart.order_id == order_id, PackingScan.manual))).one()
        money = dict((await session.execute(select(PackingRecord.employee_id, PackingRecord.amount)
                                            .where(PackingRecord.order_id == order_id))).all())
    title = order.card_name or f"{'Fasad' if order.kind == 'fasad' else 'Zakaz'} {order.order_number}"
    text = f"✅ Qadoqlandi: «{title}»"
    if moved:
        text += "\n➡️ Trello'da karta keyingi listga o'tdi"
    if order.arrived_at is not None and order.packed_at is not None:
        minutes = int((order.packed_at - order.arrived_at).total_seconds() // 60)
        text += f"\n⏱ Upakovka vaqti: {minutes // 60} soat {minutes % 60} daqiqa"
    if manual_n:
        minutes = max(1, round((last - first).total_seconds() / 60))
        text += f"\n✍️ Qo'lda belgilangan: {manual_n} dona, {minutes} daqiqada"
    # ponytail: vaqtinchalik (2026-12-15) — sinov zakazlari 9901 (korpus), 9902 (fasad): video rahbarlarga emas,
    # sinovchining o'ziga qaytadi.
    # Sinov tugagach («tozala») shu ikki qator o'chiriladi.
    if order.order_number in ("9901", "9902"):
        bosses, workers = dict(workers), {}
    for employee_id, telegram_id in workers.items():
        if employee_id not in bosses:
            earned = f"\n💰 Sizga: {money[employee_id]:,} so'm".replace(",", " ") if employee_id in money else ""
            await _send(bot, telegram_id, text + earned)
    if video is None:
        for telegram_id in bosses.values():
            await _send(bot, telegram_id, text)
        return
    # Video — «Tasdiqlash / Rad etish» tugmalari bilan (2026-12-15, foydalanuvchi): birinchi bosgan hal qiladi,
    # hammasida tugma o'rniga kim hal qilgani yoziladi (`handlers/common/packing_review.py`). Shuning uchun har
    # tugmali xabar (chat, id, caption|text, kim) `packing_orders.video_review`ga yoziladi.
    body = html.escape(text, quote=False)
    shown = f"{body}\n\n👀 Videoni ko'ring: hammasi to'g'ri qadoqlanganmi?"
    keyboard = InlineKeyboardMarkup(inline_keyboard=[[
        InlineKeyboardButton(text="✅ Tasdiqlash", callback_data=f"pkv:ok:{order_id}", style="success"),
        InlineKeyboardButton(text="❌ Rad etish", callback_data=f"pkv:no:{order_id}", style="danger"),
    ]])
    msgs = []
    for employee_id, telegram_id in bosses.items():
        if not telegram_id:
            continue
        try:
            if video[0] == "video_note":  # dumaloq videoga izoh qo'shib bo'lmaydi — tugmalar matn bilan ketidan
                await bot.send_video_note(telegram_id, video[1])
                sent = await bot.send_message(telegram_id, shown, reply_markup=keyboard, parse_mode="HTML")
                msgs.append([telegram_id, sent.message_id, "text", employee_id])
            else:
                sent = await bot.send_video(telegram_id, video[1], caption=shown, reply_markup=keyboard, parse_mode="HTML")
                msgs.append([telegram_id, sent.message_id, "caption", employee_id])
        except TelegramAPIError:
            logger.warning("upakovka videosi ketmadi (telegram_id=%s)", telegram_id)
            await _send(bot, telegram_id, text)
    async with async_session() as session:
        order = await session.get(PackingOrder, order_id)
        if order is not None:  # oldingi rad etishlar soni saqlanadi — pul shunga qarab tasdiqda yoziladi
            order.video_review = {"title": html.escape(title, quote=False), "text": body, "msgs": msgs,
                                  "workers": list(scanner_ids), "finisher": finisher_id, "decision": None,
                                  "rejections": (order.video_review or {}).get("rejections", 0)}
            await session.commit()


async def notify_packing_video_needed(bot: Bot, telegram_id: int, title: str) -> None:
    """«Tayyor» bosildi — xodimdan qadoqlangan paket videosi so'raladi (chatda)."""
    await _send(bot, telegram_id,
                f"📹 «{title}» — Tayyor.\nQadoqlangan paketni videoga olib, shu yerga yuboring: "
                f"videoxabar (dumaloq video) yoki oddiy video. Rasm va boshqa narsa qabul qilinmaydi.\n"
                f"Video kelgach zakaz yopiladi.")


async def notify_task_started(bot: Bot, task_id: int) -> None:
    """7.1-band: vazifa boshlanganda unga biriktirilgan barcha xodimlarga xabar."""
    async with async_session() as session:
        task = await TaskRepository(session).get_by_id(task_id)
        if task is None:
            logger.warning("notify_task_started: task %s topilmadi", task_id)
            return

        assignments = await TaskAssignmentRepository(session).list_by_task(task_id)
        employee_repo = EmployeeRepository(session)
        employees = [
            e for e in [await employee_repo.get_by_id(a.employee_id) for a in assignments] if e is not None
        ]
        department_name = await _department_name(session, task.current_department_id)
        group_chat_id = await _department_chat_id(session, task.current_department_id)

        # TZ 5.2-band: "xodimning RAHBARIGA ham xabar dublikat qilinadi".
        # Ilgari bu kanal faqat "muddat o'tdi" va "jarima yozildi" hodisalarida
        # ulangan edi — TZ esa aynan yangi vazifa biriktirilishini nazarda
        # tutadi. Ijrochilarning o'zi `recipients`dan ayriladi (ular asosiy
        # matnni allaqachon oladi), rahbarga esa boshqa ohangdagi xabar ketadi.
        assignee_ids = {e.id for e in employees}
        with_managers = {e.id: e.telegram_id for e in employees}
        await _add_managers(session, with_managers, task.current_department_id)
        manager_chat_ids = [
            telegram_id
            for employee_id, telegram_id in with_managers.items()
            if employee_id not in assignee_ids
        ]
        supervisor_chat_ids = await _supervisor_chat_ids(
            session, task.current_department_id, set(with_managers)
        )

    department_line = f"\nBo'lim: {department_name}" if department_name else ""
    text = (
        f"🆕 Yangi vazifa: {task.title}{department_line}\n"
        f"Muddat: {_format_dt(task.deadline)}\nBatafsil: Mini App'da ko'ring."
    )
    assignee_names = ", ".join(e.full_name for e in employees) or "—"
    miniapp_button = build_miniapp_button()
    keyboard = InlineKeyboardMarkup(inline_keyboard=[[miniapp_button]]) if miniapp_button else None
    for employee in employees:
        await _send(bot, employee.telegram_id, text, reply_markup=keyboard)

    for telegram_id in manager_chat_ids:
        await _send(bot, telegram_id, f"👤 Bo'ysunuvchingiz {assignee_names}ga vazifa berildi.\n{text}")

    # Nazoratchi butun jarayonni kuzatadi (TZ 3-band: "muddatlarni kuzatish"),
    # shu sabab ishga kim va qancha muddatga o'tirganini ham biladi. Matn
    # ataylab uchinchi shaxsda — ijrochining "Sizga yangi vazifa" xabari
    # nazoratchi uchun ma'nosiz.
    supervisor_text = (
        f"👷 {assignee_names} — \"{task.title}\" ishini oldi{department_line}\n"
        f"Muddat: {_format_dt(task.deadline)}{_deadline_window(task.deadline)}"
    )
    for telegram_id in supervisor_chat_ids:
        await _send(bot, telegram_id, supervisor_text)

    # SPEC.md §8: "Yangi vazifa biriktirildi -> Mas'ul (shaxsiy) + sex guruhi".
    # Guruhga Mini App tugmasi qo'yilmaydi — `web_app` tugmasi faqat shaxsiy
    # chatda ochiladi, guruhda Telegram uni umuman ko'rsatmaydi.
    if group_chat_id:
        await _send(bot, group_chat_id, f"{text}\nMas'ul: {assignee_names}")


async def notify_task_delegated_via_trello(bot: Bot, task_id: int, brigadier_id: int) -> None:
    """Mebel moduli: brigadir ishchini Trello kartaga a'zo qilib qo'shganda
    (`jobs/trello_ingest_job.py`ning `_handle_open_task` a'zo-o'zgarishi
    aniqlashi orqali) — ishga endi biriktirilgan ishchiga `notify_task_started`
    alohida yuboriladi (chaqiruvchi tarafda), bu funksiya esa faqat
    BRIGADIRga o'z Trello amali qabul qilinganini tasdiqlaydi."""
    async with async_session() as session:
        task = await TaskRepository(session).get_by_id(task_id)
        brigadier = await EmployeeRepository(session).get_by_id(brigadier_id)
    if task is None or brigadier is None or brigadier.telegram_id is None:
        return

    assignee_name = "—"
    async with async_session() as session:
        assignments = await TaskAssignmentRepository(session).list_by_task(task_id)
        employee_repo = EmployeeRepository(session)
        for assignment in assignments:
            employee = await employee_repo.get_by_id(assignment.employee_id)
            if employee is not None:
                assignee_name = employee.full_name
                break
        department_name = await _department_name(session, task.current_department_id)

    department_prefix = f"{department_name}: " if department_name else ""
    text = f"✅ {department_prefix}\"{task.title}\" Trello orqali {assignee_name}ga topshirildi."
    await _send(bot, brigadier.telegram_id, text)


async def notify_task_stopped(bot: Bot, stop_log_id: int) -> None:
    """7.5-band: "Stop" bosilganda to'xtatgan xodimga, uning brigadiriga, shu
    yo'nalishdagi nazoratchi/adminlarga VA buyurtmaga biriktirilgan barcha
    sotuvchilarga (Fasad sex TZ Phase 5) xabar (`timer_service.stop_task()`
    qaytargan `StopLog.id` asosida)."""
    async with async_session() as session:
        stop_repo = StopLogRepository(session)
        task_repo = TaskRepository(session)
        employee_repo = EmployeeRepository(session)
        brigade_repo = BrigadeRepository(session)

        stop_log = await stop_repo.get_by_id(stop_log_id)
        if stop_log is None:
            logger.warning("notify_task_stopped: stop_log %s topilmadi", stop_log_id)
            return

        task = await task_repo.get_by_id(stop_log.task_id)
        if task is None:
            logger.warning("notify_task_stopped: task %s topilmadi", stop_log.task_id)
            return

        stopper = await employee_repo.get_by_id(stop_log.employee_id)

        recipients: dict[int, int | None] = {}  # employee_id -> telegram_id
        if stopper is not None:
            recipients[stopper.id] = stopper.telegram_id

            if stopper.brigade_id is not None:
                brigade = await brigade_repo.get_by_id(stopper.brigade_id)
                if brigade is not None and brigade.brigadier_id is not None:
                    brigadier = await employee_repo.get_by_id(brigade.brigadier_id)
                    if brigadier is not None:
                        recipients[brigadier.id] = brigadier.telegram_id

        await _add_supervisors(session, recipients, task.current_department_id)
        # ADMIN ataylab avvalgidek bo'lim bo'yicha qidiriladi — bu xabarning
        # admin qamrovini kengaytirish alohida qaror (TZ 7.2 "Stop -> Rahbar"
        # buni talab qiladi, lekin muzlatilgan modulda xabar oqimini
        # o'zgartiradi). Bu yerdagi tuzatish faqat nazoratchiga tegishli.
        for employee in await employee_repo.list_by_department(task.current_department_id):
            if employee.role == Role.ADMIN:
                recipients[employee.id] = employee.telegram_id

        # Fasad sex TZ Phase 5: buyurtmaga biriktirilgan sotuvchi(lar) ham
        # Stop haqida xabar olishi kerak. `recipients` employee_id bo'yicha
        # kalitlangani uchun bir kishi ham supervisor/admin, ham sotuvchi
        # bo'lsa avtomatik deduplikatsiya qilinadi (ikki marta yubormaydi).
        for task_seller in await TaskSellerRepository(session).list_by_task(task.id):
            seller = await employee_repo.get_by_id(task_seller.employee_id)
            if seller is not None:
                recipients[seller.id] = seller.telegram_id

        # TZ 5.4-band: "Stop" ham sex guruhiga chiqadi — ilgari guruh kanali
        # faqat "yangi vazifa" va "muddat o'tdi"da ishlatilardi, holbuki
        # to'xtash aynan butun sex ko'rishi kerak bo'lgan hodisa. Mebel uchun
        # `_department_chat_id()` har doim None qaytaradi (muzlatilgan modul).
        group_chat_id = await _department_chat_id(session, task.current_department_id)

    text = (
        f"🛑 Vazifa to'xtatildi: {task.title}\n"
        f"Kim to'xtatdi: {stopper.full_name if stopper else 'noma’lum'}\n"
        f"Sabab: {stop_log.reason}\n"
        f"Vaqt: {_format_dt(stop_log.stopped_at)}"
    )
    for telegram_id in recipients.values():
        await _send(bot, telegram_id, text)
    if group_chat_id:
        await _send(bot, group_chat_id, text)


async def notify_stage_pending_setup(bot: Bot, task_id: int) -> None:
    """6.1/7.4-band: buyurtma keyingi bo'limga o'tganda (`task_service.advance_task_stage()`)
    chaqiriladi — task hali `PENDING_SETUP` holatida, muddat/xodim yo'q.
    Yangi bo'limning `SUPERVISOR`lariga + BARCHA `ADMIN`larga (nazoratchi hali
    tayinlanmagan holatda ham signal yetib borishi uchun, zaxira sifatida)
    "Sozlash" so'rovi yuboriladi. `handlers/admin/advance_task.py`dagi FSM
    shu xabardagi task_id orqali davom etadi."""
    async with async_session() as session:
        task = await TaskRepository(session).get_by_id(task_id)
        if task is None:
            logger.warning("notify_stage_pending_setup: task %s topilmadi", task_id)
            return

        recipients: dict[int, int | None] = {}  # employee_id -> telegram_id
        await _add_supervisors(session, recipients, task.current_department_id)

        for admin in await EmployeeRepository(session).list_by_role(Role.ADMIN):
            recipients[admin.id] = admin.telegram_id

        department = (
            await DepartmentRepository(session).get_by_id(task.current_department_id)
            if task.current_department_id is not None
            else None
        )

    department_name = department.name if department is not None else "noma'lum bo'lim"
    text = (
        f"⏳ Buyurtma \"{task.title}\" {department_name} bo'limiga keldi.\n"
        f"Muddat va xodim(lar)ni belgilash uchun Mini App'ning \"⏳ Sozlash kutilmoqda\" bo'limini oching."
    )
    for telegram_id in recipients.values():
        await _send(bot, telegram_id, text)


async def notify_penalty_applied(bot: Bot, kpi_log_id: int) -> None:
    """8-band: ball (jarima/bonus) yozilganda xodimga aniq sabab va miqdor bilan xabar."""
    async with async_session() as session:
        kpi_log = await KpiLogRepository(session).get_by_id(kpi_log_id)
        if kpi_log is None:
            logger.warning("notify_penalty_applied: kpi_log %s topilmadi", kpi_log_id)
            return

        employee_repo = EmployeeRepository(session)
        employee = await employee_repo.get_by_id(kpi_log.employee_id)
        if employee is None:
            logger.warning("notify_penalty_applied: employee %s topilmadi", kpi_log.employee_id)
            return

        # SPEC.md §7: "rahbar ham xabarnomaga ulanishi mumkin". Faqat JARIMA
        # (manfiy ball) — bonus xodimning o'z ishi, rahbarni har musbat ball
        # bilan bezovta qilishning ma'nosi yo'q. Mebel xodimlari uchun bu
        # kanal umuman yo'q (`_is_mebel` izohiga qarang) — bu yerda xodimning
        # O'Z bo'limi tekshiriladi, chunki KPI yozuvida vazifa/bo'lim yo'q.
        manager = None
        if (
            kpi_log.score < 0
            and employee.manager_id is not None
            and not await _is_mebel(session, employee.department_id)
        ):
            manager = await employee_repo.get_by_id(employee.manager_id)

        # Nazoratchiga JARIMA ham, BONUS ham boradi (rahbar zanjiridan farqli
        # o'laroq — u faqat jarimani oladi). Sababi: nazoratchi uchun "kim
        # muddatidan oldin tugatdi" ham ish holati haqidagi ma'lumot, bezovta
        # qilish emas. Bo'lim KPI yozuvida yo'q, shuning uchun xodimning
        # O'Z bo'limi ishlatiladi.
        exclude = {employee.id} | ({manager.id} if manager is not None else set())
        supervisor_chat_ids = await _supervisor_chat_ids(session, employee.department_id, exclude)
        # Raspilchi (2026-11-12): ball yoziladi, lekin o'ziga aytilmaydi — faqat rahbar/nazoratchi.
        department = (await DepartmentRepository(session).get_by_id(employee.department_id)
                      if employee.department_id is not None else None)
        silent = department is not None and department.silent_penalty

    title = "🎁 Sizga bonus ball yozildi" if kpi_log.score > 0 else "⚠️ Sizga jarima ball yozildi"
    text = f"{title}: {fmt_ball(kpi_log.score)} ball\nSabab: {kpi_log.reason}"
    if not silent:
        await _send(bot, employee.telegram_id, text)
    if manager is not None:
        await _send(
            bot,
            manager.telegram_id,
            f"⚠️ Bo'ysunuvchingiz {employee.full_name}ga jarima ball yozildi: "
            f"{fmt_ball(kpi_log.score)}\nSabab: {kpi_log.reason}",
        )

    supervisor_text = (
        f"{'📈' if kpi_log.score > 0 else '📉'} {employee.full_name}: "
        f"{fmt_ball(kpi_log.score)} ball\nSabab: {kpi_log.reason}"
    )
    for telegram_id in supervisor_chat_ids:
        await _send(bot, telegram_id, supervisor_text)


_REMINDER_HEADERS = {
    ReminderUrgency.INFO: "⏰ Bugun muddati tugaydigan vazifalaringiz ({n} ta):",
    ReminderUrgency.WARNING: "⚠️ Diqqat, muddat yaqinlashmoqda! Bugungi vazifalaringiz ({n} ta):",
    ReminderUrgency.URGENT: "🚨 Bugun oxirgi muhlat! Vazifalaringiz ({n} ta):",
}


async def notify_daily_reminder(
    bot: Bot, employee_id: int, tasks: list[Task], urgency: ReminderUrgency
) -> bool:
    """7.3-band: kunlik eslatma — bitta xodimga bugun muddati tugaydigan
    vazifalari ro'yxatini yuboradi, kun davomidagi eslatma vaqtiga qarab
    (`urgency`) matn kuchayib boradi. `tasks` chaqiruvchi tomonidan
    tayyorlanadi (`jobs/reminder_job.py`) — bu funksiya faqat
    formatlash+yuborishga javobgar."""
    if not tasks:
        return False

    async with async_session() as session:
        employee = await EmployeeRepository(session).get_by_id(employee_id)
    if employee is None:
        logger.warning("notify_daily_reminder: employee %s topilmadi", employee_id)
        return False

    lines = [_REMINDER_HEADERS[urgency].format(n=len(tasks))]
    for task in tasks:
        lines.append(f"• {task.title} — {_format_dt(task.deadline)}")

    return await _send(bot, employee.telegram_id, "\n".join(lines))


async def _collect_assignees(session, task_id: int) -> dict[int, int | None]:
    """task_id'ga biriktirilgan barcha xodimlar -> telegram_id xaritasi."""
    recipients: dict[int, int | None] = {}
    employee_repo = EmployeeRepository(session)
    for assignment in await TaskAssignmentRepository(session).list_by_task(task_id):
        employee = await employee_repo.get_by_id(assignment.employee_id)
        if employee is not None:
            recipients[employee.id] = employee.telegram_id
    return recipients


def _left_text(deadline: datetime | None, now: datetime | None = None) -> str:
    """Muddatgacha qolgan vaqt so'z bilan: "3 soat 20 daqiqa", "45 daqiqa", "1 kun 2 soat"."""
    if deadline is None:
        return "oz"
    minutes = max(0, int((deadline - (now or datetime.now(timezone.utc))).total_seconds() // 60))
    days, hours, mins = minutes // 1440, minutes % 1440 // 60, minutes % 60
    parts = [f"{days} kun"] * bool(days) + [f"{hours} soat"] * bool(hours) + [f"{mins} daqiqa"] * (not days and bool(mins))
    return " ".join(parts) or "1 daqiqadan kam"


async def notify_deadline_approaching(bot: Bot, task_id: int) -> None:
    """7.2-band: "Muddatga 1 kun qoldi" — Xodim(lar), Brigadir, Nazoratchi.
    `overdue_watch_job` faqat bitta marta chaqiradi (`day_left_notified_at`
    orqali qayta yubormaslikni o'zi ta'minlaydi)."""
    async with async_session() as session:
        task = await TaskRepository(session).get_by_id(task_id)
        if task is None:
            logger.warning("notify_deadline_approaching: task %s topilmadi", task_id)
            return

        employee_repo = EmployeeRepository(session)
        brigade_repo = BrigadeRepository(session)
        recipients = await _collect_assignees(session, task_id)

        for assignee_id in list(recipients):
            assignee = await employee_repo.get_by_id(assignee_id)
            if assignee is not None and assignee.brigade_id is not None:
                brigade = await brigade_repo.get_by_id(assignee.brigade_id)
                if brigade is not None and brigade.brigadier_id is not None:
                    brigadier = await employee_repo.get_by_id(brigade.brigadier_id)
                    if brigadier is not None:
                        recipients[brigadier.id] = brigadier.telegram_id

        await _add_supervisors(session, recipients, task.current_department_id)
        mebel = await _is_mebel(session, task.current_department_id)

    # Mebel — har doim 24 soat oldin ("1 kun qoldi", o'zgarmaydi). Nazorat Trello'da oyna
    # `deadline_warning_hours` (4 soat) — "1 kun qoldi" deyish noto'g'ri edi (2026-12-12 audit).
    left = "1 kun" if mebel else _left_text(task.deadline)
    text = f"⏳ \"{task.title}\" vazifasiga muddatga {left} qoldi!\nMuddat: {_format_dt(task.deadline)}"
    for telegram_id in recipients.values():
        await _send(bot, telegram_id, text)


async def notify_deadline_changed(bot: Bot, task_id: int, *, old_deadline) -> None:
    """TZ 2.3-band: muddat QO'LDA o'zgartirilganda ijrochi(lar), brigadir va
    bo'lim nazoratchisiga xabar. Muddat KPI ballining bazasi — ishchi
    o'zgarishni bilmasa, u bilmagan muddat uchun jarima olishi mumkin edi."""
    async with async_session() as session:
        task = await TaskRepository(session).get_by_id(task_id)
        if task is None:
            logger.warning("notify_deadline_changed: task %s topilmadi", task_id)
            return

        employee_repo = EmployeeRepository(session)
        brigade_repo = BrigadeRepository(session)
        recipients = await _collect_assignees(session, task_id)

        for assignee_id in list(recipients):
            assignee = await employee_repo.get_by_id(assignee_id)
            if assignee is not None and assignee.brigade_id is not None:
                brigade = await brigade_repo.get_by_id(assignee.brigade_id)
                if brigade is not None and brigade.brigadier_id is not None:
                    brigadier = await employee_repo.get_by_id(brigade.brigadier_id)
                    if brigadier is not None:
                        recipients[brigadier.id] = brigadier.telegram_id

        await _add_supervisors(session, recipients, task.current_department_id)

    old_line = f"\nOldingi muddat: {_format_dt(old_deadline)}" if old_deadline else ""
    text = (
        f"📅 \"{task.title}\" vazifasining muddati o'zgartirildi.\n"
        f"Yangi muddat: {_format_dt(task.deadline)}{old_line}"
    )
    for telegram_id in recipients.values():
        await _send(bot, telegram_id, text)


async def notify_task_overdue(bot: Bot, task_id: int) -> None:
    """7.2-band: "Muddat o'tib ketdi" — Xodim(lar), Nazoratchi, Rahbar (ADMIN)."""
    async with async_session() as session:
        task = await TaskRepository(session).get_by_id(task_id)
        if task is None:
            logger.warning("notify_task_overdue: task %s topilmadi", task_id)
            return

        employee_repo = EmployeeRepository(session)
        recipients = await _collect_assignees(session, task_id)

        await _add_supervisors(session, recipients, task.current_department_id)

        for admin in await employee_repo.list_by_role(Role.ADMIN):
            recipients[admin.id] = admin.telegram_id

        # SPEC.md §8: "Muddat o'tdi -> Mas'ul + rahbar + sex guruhi".
        await _add_managers(session, recipients, task.current_department_id)
        group_chat_id = await _department_chat_id(session, task.current_department_id)

    text = f"🔴 \"{task.title}\" vazifasining muddati o'tib ketdi!\nMuddat: {_format_dt(task.deadline)}"
    for telegram_id in recipients.values():
        await _send(bot, telegram_id, text)
    if group_chat_id:
        await _send(bot, group_chat_id, text)


async def notify_stage_completed(bot: Bot, task_id: int) -> None:
    """TZ 7.2-jadval: "Bosqich yakunlandi -> Nazoratchi (keyingi bosqichga
    o'tgani)". Jadvaldagi to'rt signaldan yagona bajarilmagani edi.

    Qabul qiluvchi FAQAT nazoratchi — ijrochi ishini tugatganini o'zi biladi
    (mebelda kartani Trelloda o'zi ko'chirgan), ball haqida esa unga
    `notify_penalty_applied` alohida boradi. Bu xabar nazoratchi uchun:
    bosqich yopildi va zakas keyingisiga o'tdi.

    Faqat ORDER uchun — MISC vazifada bo'lim ham, zanjir ham yo'q, "bosqich"
    tushunchasi ma'nosiz."""
    async with async_session() as session:
        task = await TaskRepository(session).get_by_id(task_id)
        if task is None or task.task_type != TaskType.ORDER:
            return

        recipients: dict[int, int | None] = {}
        await _add_supervisors(session, recipients, task.current_department_id)
        if not recipients:
            return  # nazoratchi yo'q — yuboradigan odam ham yo'q

        department = await _department_name(session, task.current_department_id)
        employee_repo = EmployeeRepository(session)
        names = []
        for assignment in await TaskAssignmentRepository(session).list_by_task(task_id):
            employee = await employee_repo.get_by_id(assignment.employee_id)
            if employee is not None:
                names.append(employee.full_name)

    timing = ""
    if task.deadline is not None and task.finished_at is not None:
        delta = (task.finished_at - task.deadline).total_seconds()
        hours = int(abs(delta) // 3600)
        if delta > 0:
            timing = f"\n⚠️ {hours} soat kechikdi"
        elif hours > 0:
            timing = f"\n✅ Muddatidan {hours} soat oldin"
        else:
            timing = "\n✅ Muddatida"

    text = (
        f"🏁 Bosqich yakunlandi: \"{task.title}\"\n"
        f"Bo'lim: {department or '—'}\n"
        f"Ijrochi: {', '.join(names) or '—'}{timing}"
    )
    for telegram_id in recipients.values():
        await _send(bot, telegram_id, text)


async def _notify_supervisors_about_task(bot: Bot, task_id: int, template: str, employee_id: int | None) -> None:
    """`notify_stage_paused`/`notify_stage_resumed` uchun umumiy qism:
    vazifani o'qiydi, nazoratchilarni yig'adi va uchinchi shaxsdagi matnni
    yuboradi. `template` ichida {who}, {title}, {department} o'rinlari."""
    async with async_session() as session:
        task = await TaskRepository(session).get_by_id(task_id)
        if task is None:
            return
        recipients: dict[int, int | None] = {}
        await _add_supervisors(session, recipients, task.current_department_id)
        # Amalni o'zi bajargan nazoratchi ikkinchi xabarni olmaydi.
        recipients.pop(employee_id, None)
        if not recipients:
            return
        department = await _department_name(session, task.current_department_id)
        employee = (
            await EmployeeRepository(session).get_by_id(employee_id) if employee_id is not None else None
        )

    text = template.format(
        who=employee.full_name if employee is not None else "Tizim",
        title=task.title,
        department=department or "—",
    )
    for telegram_id in recipients.values():
        await _send(bot, telegram_id, text)


async def notify_stage_paused(bot: Bot, task_id: int, employee_id: int | None, reason: str | None) -> None:
    """Vazifa HAQIQATAN to'xtatilganda nazoratchiga xabar.

    Nega alohida: mebelda "Stop" ikki bosqichli — brigadir so'rov yuboradi
    (`notify_claim_submitted`), rahbar tasdiqlaydi va faqat SHUNDA
    `timer_service.stop_task()` ishlaydi. Tasdiqlash yo'li
    (`claim_service.approve_claim`) esa hech qanday "to'xtatildi" xabarini
    yubormasdi — ya'ni ish to'xtaganini so'rov yuborgan odamdan boshqa
    HECH KIM bilmasdi. `notify_task_stopped` bu yerda ishlatilmaydi: u
    ishchi/sotuvchi/guruhga ham yozadi, ya'ni muzlatilgan modulning xabar
    oqimini kengaytirardi — bu yerda faqat nazoratchi qamrovi tuzatiladi."""
    suffix = f"\nSabab: {reason}" if reason else ""
    await _notify_supervisors_about_task(
        bot, task_id, "⏸ {who} — \"{title}\" ishini to'xtatdi\nBo'lim: {department}" + suffix, employee_id
    )


async def notify_stage_resumed(bot: Bot, task_id: int, employee_id: int | None) -> None:
    """To'xtatilgan vazifa qayta ishga tushganda nazoratchiga xabar."""
    await _notify_supervisors_about_task(
        bot, task_id, "▶️ {who} — \"{title}\" ishini davom ettirdi\nBo'lim: {department}", employee_id
    )


async def notify_reassignment_candidate(bot: Bot, task_id: int) -> None:
    """8.3-band: 48 soatdan ortiq kechikkan buyurtma uchun avtomatik-
    aniqlangan brigadaga-o'tkazish signali — bo'lim NAZORATCHI(lari) + barcha
    ADMIN'larga "Ko'rib chiqish" tugmasi bilan (yakuniy tasdiq qo'lda,
    `handlers/admin/reassign_task.py`)."""
    async with async_session() as session:
        task = await TaskRepository(session).get_by_id(task_id)
        if task is None:
            logger.warning("notify_reassignment_candidate: task %s topilmadi", task_id)
            return

        employee_repo = EmployeeRepository(session)
        recipients: dict[int, int | None] = {}

        await _add_supervisors(session, recipients, task.current_department_id)

        for admin in await employee_repo.list_by_role(Role.ADMIN):
            recipients[admin.id] = admin.telegram_id

    text = (
        f"🔁 \"{task.title}\" 48 soatdan ortiq kechikmoqda.\n"
        "Boshqa brigadaga o'tkazishni Mini App'ning \"🔁 Ko'rib chiqish kutilmoqda\" bo'limida ko'rib chiqing."
    )
    for telegram_id in recipients.values():
        await _send(bot, telegram_id, text)


async def notify_admins_report(bot: Bot, text: str, parse_mode: str = "Markdown") -> None:
    """10.2-band: `jobs/report_job.py`ning kunlik/haftalik/oylik hisobotlari
    barcha ADMIN+SUPERVISOR+OBSERVER'larga shu orqali yuboriladi (Markdown kod-blok
    matni — `stats_service.format_stats_table()` chiqarishi)."""
    async with async_session() as session:
        employee_repo = EmployeeRepository(session)
        recipients: dict[int, int | None] = {}
        for role in (Role.ADMIN, Role.SUPERVISOR, Role.OBSERVER):
            for employee in await employee_repo.list_by_role(role):
                recipients[employee.id] = employee.telegram_id

    for telegram_id in recipients.values():
        if telegram_id is None:
            continue
        try:
            await bot.send_message(telegram_id, text, parse_mode=parse_mode)
        except (TelegramForbiddenError, TelegramBadRequest, TelegramAPIError):
            logger.warning("notify_admins_report: xabar yetmadi (telegram_id=%s)", telegram_id)


async def notify_client_stage_advanced(bot: Bot, task_id: int) -> None:
    """12-band: "Mahsulot qaysidir bo'limdan CHIQQANDA mijozga xabar boradi."
    `task_id` — endigina yakunlangan bosqich-qator (`task_service.
    advance_task_stage()` chaqiruvchisi tomonidan, karta hali arxivlanmagan
    holatda). Mijoz bog'lanmagan (`client_id IS NULL`) yoki Telegram'ga hali
    ulanmagan (`telegram_id IS NULL`) bo'lsa — jim o'tkazib yuboriladi."""
    async with async_session() as session:
        task = await TaskRepository(session).get_by_id(task_id)
        if task is None or task.client_id is None:
            return

        client = await ClientRepository(session).get_by_id(task.client_id)
        if client is None or client.telegram_id is None:
            return

        department = (
            await DepartmentRepository(session).get_by_id(task.current_department_id)
            if task.current_department_id is not None
            else None
        )

    department_name = department.name if department is not None else "joriy bosqich"
    text = f"📦 Buyurtmangiz \"{task.title}\" {department_name} bosqichidan o'tdi."
    await _send(bot, client.telegram_id, text)


async def notify_client_task_stopped(bot: Bot, stop_log_id: int) -> None:
    """12-band: "'Stop' bosilganda ham mijozga avtomatik xabarnoma yuboriladi."
    `notify_task_stopped` bilan bir xil `stop_log_id`dan chaqiriladi."""
    async with async_session() as session:
        stop_log = await StopLogRepository(session).get_by_id(stop_log_id)
        if stop_log is None:
            return

        task = await TaskRepository(session).get_by_id(stop_log.task_id)
        if task is None or task.client_id is None:
            return

        client = await ClientRepository(session).get_by_id(task.client_id)
        if client is None or client.telegram_id is None:
            return

    text = f"⏸ Buyurtmangiz \"{task.title}\" vaqtincha to'xtatildi.\nSabab: {stop_log.reason}"
    await _send(bot, client.telegram_id, text)


async def notify_task_reassigned(
    bot: Bot, task_id: int, *, old_employee_ids: list[int], new_employee_ids: list[int]
) -> None:
    """8.3-band: brigadaga o'tkazish yakunlangach — eski brigadaga va yangi
    brigadaga ALOHIDA xabar (`task_service.reassign_task_brigade()` chaqiruvchisi
    tomonidan uzatilgan xodim ID ro'yxatlari asosida, chunki o'tkazishdan keyin
    `task_assignments` allaqachon yangi brigadaga almashtirilgan bo'ladi)."""
    async with async_session() as session:
        task = await TaskRepository(session).get_by_id(task_id)
        if task is None:
            logger.warning("notify_task_reassigned: task %s topilmadi", task_id)
            return

        employee_repo = EmployeeRepository(session)
        old_recipients = {
            e.id: e.telegram_id for e in [await employee_repo.get_by_id(i) for i in old_employee_ids] if e is not None
        }
        new_recipients = {
            e.id: e.telegram_id for e in [await employee_repo.get_by_id(i) for i in new_employee_ids] if e is not None
        }
        old_names = ", ".join(
            e.full_name for e in [await employee_repo.get_by_id(i) for i in old_employee_ids] if e is not None
        ) or "—"
        new_names = ", ".join(
            e.full_name for e in [await employee_repo.get_by_id(i) for i in new_employee_ids] if e is not None
        ) or "—"
        supervisor_chat_ids = await _supervisor_chat_ids(
            session, task.current_department_id, set(old_recipients) | set(new_recipients)
        )

    old_text = f"🔁 \"{task.title}\" boshqa brigadaga o'tkazildi. Sizning brigadangiz ushbu buyurtma bo'yicha jarimalandi."
    new_text = f"🔁 Sizning brigadangizga yangi buyurtma o'tkazildi: \"{task.title}\"\nMuddat: {_format_dt(task.deadline)}"

    for telegram_id in old_recipients.values():
        await _send(bot, telegram_id, old_text)
    for telegram_id in new_recipients.values():
        await _send(bot, telegram_id, new_text)

    supervisor_text = (
        f"🔁 \"{task.title}\" brigadasi almashtirildi\n"
        f"{old_names} → {new_names}\nMuddat: {_format_dt(task.deadline)}"
    )
    for telegram_id in supervisor_chat_ids:
        await _send(bot, telegram_id, supervisor_text)


async def notify_lead_follow_up(bot: Bot, lead_id: int) -> None:
    """13.3-band: mas'ul sotuvchiga "uzoq aloqasiz lid" eslatmasi
    (`jobs/lead_follow_up_job.py`, kunlik — chegaradan ortiq turgan har
    kuni qayta yuboriladi, TZ "avtomatik eslatma bo'lib boradi" iborasi
    bir martalik emas, davomiy signalni nazarda tutadi)."""
    async with async_session() as session:
        lead = await LeadRepository(session).get_by_id(lead_id)
        if lead is None:
            logger.warning("notify_lead_follow_up: lead %s topilmadi", lead_id)
            return

        client = await ClientRepository(session).get_by_id(lead.client_id)
        seller = await EmployeeRepository(session).get_by_id(lead.assigned_seller_id)
        if seller is None:
            return

    client_name = client.full_name if client else "noma'lum mijoz"
    days_idle = (datetime.now(timezone.utc) - lead.last_contacted_at).days
    text = f"📞 \"{client_name}\" bilan {days_idle} kundan beri aloqa yo'q. Qo'ng'iroq qiling."
    await _send(bot, seller.telegram_id, text)


async def notify_claim_submitted(bot: Bot, claim_id: int) -> None:
    """Mebel moduli: ishchi Mini App'da Pauza/Yakunlash bosganda — uning
    brigadiriga (faqat ma'lumot uchun, tasdiqlash tugmasisiz) va bo'lim
    rahbari (SUPERVISOR) + barcha ADMIN'larga (tasdiqlash chaqirig'i bilan)
    xabar boradi. Faqat rahbar/admin tasdiqlay oladi — brigadir shu xabarni
    ko'radi, lekin `miniapp/api/brigadier.py`da tasdiqlash endpoint'i yo'q."""
    async with async_session() as session:
        claim = await TaskClaimRepository(session).get_by_id(claim_id)
        if claim is None:
            logger.warning("notify_claim_submitted: claim %s topilmadi", claim_id)
            return

        task = await TaskRepository(session).get_by_id(claim.task_id)
        if task is None:
            logger.warning("notify_claim_submitted: task %s topilmadi", claim.task_id)
            return

        employee_repo = EmployeeRepository(session)
        claimant = await employee_repo.get_by_id(claim.employee_id)

        recipients: dict[int, int | None] = {}
        if claimant is not None and claimant.brigade_id is not None:
            brigade = await BrigadeRepository(session).get_by_id(claimant.brigade_id)
            if brigade is not None and brigade.brigadier_id is not None:
                brigadier = await employee_repo.get_by_id(brigade.brigadier_id)
                if brigadier is not None:
                    recipients[brigadier.id] = brigadier.telegram_id

        await _add_supervisors(session, recipients, task.current_department_id)
        for admin in await employee_repo.list_by_role(Role.ADMIN):
            recipients[admin.id] = admin.telegram_id

        department_name = await _department_name(session, task.current_department_id)

    action_label = CLAIM_ACTION_LABELS[claim.action_type]
    claimant_name = claimant.full_name if claimant is not None else "noma'lum xodim"
    reason_line = f"\nSabab: {claim.reason}" if claim.reason else ""
    department_prefix = f"{department_name}: " if department_name else ""
    text = (
        f"📋 {department_prefix}{claimant_name} \"{task.title}\" bo'yicha {action_label} so'rovini yubordi.\n"
        f"Vaqt: {_format_dt(claim.claimed_at)}{reason_line}\n"
        "Tasdiqlash: Mini App → \"Tasdiqlash kutilmoqda\"."
    )
    for telegram_id in recipients.values():
        await _send(bot, telegram_id, text)


async def _claimant_brigadier_telegram_id(session, claimant) -> int | None:
    """Mebel moduli: Pauza/Yakunlash mebel'da brigadir tomonidan a'zo nomidan
    yuboriladi (`miniapp/api/brigadier.py`), shu sabab tasdiqlash/rad etish
    natijasi ham brigadirga qaytishi kerak — u ish holatini bilib, kerak
    bo'lsa davom ettirish tugmasini bosadi."""
    if claimant is None or claimant.brigade_id is None:
        return None
    brigade = await BrigadeRepository(session).get_by_id(claimant.brigade_id)
    if brigade is None or brigade.brigadier_id is None:
        return None
    brigadier = await EmployeeRepository(session).get_by_id(brigade.brigadier_id)
    return brigadier.telegram_id if brigadier is not None else None


async def notify_claim_approved(bot: Bot, claim_id: int) -> None:
    """Mebel moduli: rahbar so'rovni tasdiqlagach — so'rov egasi (ishchi) va
    uning brigadiriga (brigadir bu amalni ishchi nomidan yuborgan, natijani
    bilishi shart)."""
    async with async_session() as session:
        claim = await TaskClaimRepository(session).get_by_id(claim_id)
        if claim is None:
            logger.warning("notify_claim_approved: claim %s topilmadi", claim_id)
            return
        task = await TaskRepository(session).get_by_id(claim.task_id)
        employee = await EmployeeRepository(session).get_by_id(claim.employee_id)
        if task is None or employee is None:
            return
        brigadier_telegram_id = await _claimant_brigadier_telegram_id(session, employee)
        department_name = await _department_name(session, task.current_department_id)

    action_label = CLAIM_ACTION_LABELS[claim.action_type]
    department_prefix = f"{department_name}: " if department_name else ""
    text = f"✅ \"{task.title}\" bo'yicha {action_label} so'rovingiz tasdiqlandi."
    await _send(bot, employee.telegram_id, text)
    if brigadier_telegram_id is not None and brigadier_telegram_id != employee.telegram_id:
        await _send(
            bot,
            brigadier_telegram_id,
            f"✅ {department_prefix}{employee.full_name}: \"{task.title}\" bo'yicha {action_label} so'rovi tasdiqlandi.",
        )


async def notify_claim_rejected(bot: Bot, claim_id: int) -> None:
    """Mebel moduli: rahbar so'rovni rad etgach — so'rov egasi (ishchi) va
    uning brigadiriga, vazifa avvalgidek davom etayotganini bildirib (hech
    qanday holat o'zgarmagan, `claim_service.reject_claim()`ga qarang)."""
    async with async_session() as session:
        claim = await TaskClaimRepository(session).get_by_id(claim_id)
        if claim is None:
            logger.warning("notify_claim_rejected: claim %s topilmadi", claim_id)
            return
        task = await TaskRepository(session).get_by_id(claim.task_id)
        employee = await EmployeeRepository(session).get_by_id(claim.employee_id)
        if task is None or employee is None:
            return
        brigadier_telegram_id = await _claimant_brigadier_telegram_id(session, employee)
        department_name = await _department_name(session, task.current_department_id)

    action_label = CLAIM_ACTION_LABELS[claim.action_type]
    department_prefix = f"{department_name}: " if department_name else ""
    note_line = f"\nSabab: {claim.rejection_note}" if claim.rejection_note else ""
    text = (
        f"❌ \"{task.title}\" bo'yicha {action_label} so'rovingiz rad etildi.{note_line}\n"
        "Vazifa avvalgidek davom etmoqda."
    )
    await _send(bot, employee.telegram_id, text)
    if brigadier_telegram_id is not None and brigadier_telegram_id != employee.telegram_id:
        await _send(
            bot,
            brigadier_telegram_id,
            f"❌ {department_prefix}{employee.full_name}: \"{task.title}\" bo'yicha {action_label} so'rovi rad etildi.{note_line}\n"
            "Vazifa avvalgidek davom etmoqda.",
        )




_CLAIM_REMINDER_TEXTS = {
    1: "⏰ Eslatma: \"{title}\" bo'yicha so'rov hali ko'rib chiqilmagan.",
    2: "⚠️ DIQQAT: \"{title}\" bo'yicha so'rov {hours} soatdan beri kutmoqda — iltimos hoziroq ko'rib chiqing.",
    3: "🔴 QAT'IY OGOHLANTIRISH: \"{title}\" bo'yicha so'rov {hours} soatdan beri tasdiqlanmagan — zudlik bilan hal qiling.",
}


async def notify_claim_reminder(bot: Bot, claim_id: int, stage: int) -> None:
    """Mebel moduli: `jobs/overdue_watch_job.py`ning eskalatsiya bosqichi
    (+2/+6/+24 soat, keyingi vazifada qo'shiladi) — bo'lim rahbari
    (SUPERVISOR) + barcha ADMIN + claiming xodimning brigadiriga, `stage`ga
    qarab kuchayib boruvchi ohangda. Noma'lum `stage` qiymati uchun jim
    o'tkazib yuboriladi (chaqiruvchi xato qilgan bo'lishi mumkin, lekin bu
    funksiya o'zi yiqilmasligi kerak)."""
    async with async_session() as session:
        claim = await TaskClaimRepository(session).get_by_id(claim_id)
        if claim is None:
            logger.warning("notify_claim_reminder: claim %s topilmadi", claim_id)
            return
        task = await TaskRepository(session).get_by_id(claim.task_id)
        if task is None:
            logger.warning("notify_claim_reminder: task %s topilmadi", claim.task_id)
            return

        employee_repo = EmployeeRepository(session)
        claimant = await employee_repo.get_by_id(claim.employee_id)

        recipients: dict[int, int | None] = {}
        if claimant is not None and claimant.brigade_id is not None:
            brigade = await BrigadeRepository(session).get_by_id(claimant.brigade_id)
            if brigade is not None and brigade.brigadier_id is not None:
                brigadier = await employee_repo.get_by_id(brigade.brigadier_id)
                if brigadier is not None:
                    recipients[brigadier.id] = brigadier.telegram_id

        await _add_supervisors(session, recipients, task.current_department_id)
        for admin in await employee_repo.list_by_role(Role.ADMIN):
            recipients[admin.id] = admin.telegram_id

    template = _CLAIM_REMINDER_TEXTS.get(stage)
    if template is None:
        logger.warning("notify_claim_reminder: noma'lum bosqich %s (claim_id=%s)", stage, claim_id)
        return

    hours = int((datetime.now(timezone.utc) - claim.claimed_at).total_seconds() // 3600)
    text = template.format(title=task.title, hours=hours)
    for telegram_id in recipients.values():
        await _send(bot, telegram_id, text)


async def notify_reconciliation_needed(bot: Bot, task_id: int) -> None:
    """Mebel moduli: `jobs/trello_ingest_job.py` kartani keyingi bo'limga
    ko'chirilganini aniqlaganda, lekin eski bosqich hali COMPLETED
    bo'lmasa (masalan ishchi hali "Yakunlash" tugmasini bosmagan yoki
    bosgan-u lekin rahbar hali tasdiqlamagan) — bir martalik xabar
    (`tasks.advanced_without_finish_claim_at` shu chaqiruv bilan bir vaqtda
    birinchi marta belgilanganda, chaqiruvchida)."""
    async with async_session() as session:
        task = await TaskRepository(session).get_by_id(task_id)
        if task is None:
            logger.warning("notify_reconciliation_needed: task %s topilmadi", task_id)
            return

        employee_repo = EmployeeRepository(session)
        recipients = await _collect_assignees(session, task_id)

        for assignee_id in list(recipients):
            assignee = await employee_repo.get_by_id(assignee_id)
            if assignee is not None and assignee.brigade_id is not None:
                brigade = await BrigadeRepository(session).get_by_id(assignee.brigade_id)
                if brigade is not None and brigade.brigadier_id is not None:
                    brigadier = await employee_repo.get_by_id(brigade.brigadier_id)
                    if brigadier is not None:
                        recipients[brigadier.id] = brigadier.telegram_id

        await _add_supervisors(session, recipients, task.current_department_id)
        for admin in await employee_repo.list_by_role(Role.ADMIN):
            recipients[admin.id] = admin.telegram_id

    text = (
        f"⚠️ \"{task.title}\" kartasi keyingi bo'limga ko'chirildi, lekin oldingi bosqich "
        "hali \"Yakunlash\" tasdig'idan o'tmagan. Iltimos qo'lda tekshiring."
    )
    for telegram_id in recipients.values():
        await _send(bot, telegram_id, text)
