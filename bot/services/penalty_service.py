"""KPI: minus/plus ball va jarima tizimi (8-band).

`timer_service.py` uslubiga mos: har funksiya o'z sessiyasini ochib-yopadi va
oxirida commit qiladi (Unit of Work). ORM obyektlari to'g'ridan-to'g'ri
qaytariladi (`core/database.py`dagi `expire_on_commit=False` tufayli xavfsiz).

Sozlanuvchan bo'lishi SHART bo'lgan qiymatlar (16-band):
- kechikish jadvali (8.2) — bazadagi `penalty_rules` jadvalida (har xil
  oraliqlar uchun turli qatorlar kerak bo'lgani sabab, alohida jadval);
- yagona skalyar qiymatlar (jarima ko'paytiruvchisi, brigadir ulushi,
  kun-siljish balli) — `services/settings_service.py` orqali (`app_settings`
  SINGLETON jadvali, keshlangan holda o'qiladi).
Hech biri kodga hardcode qilinmagan.
"""

import logging
import math
from decimal import ROUND_HALF_UP, Decimal
from fractions import Fraction
from datetime import date, datetime, timedelta, timezone

from core.database import async_session
from db.models.brigade import Brigade
from db.models.employee import Employee
from db.models.kpi_log import KpiLog
from db.repositories import (
    BrigadeRepository,
    DepartmentRepository,
    EmployeeRepository,
    KpiLogRepository,
    PenaltyRuleRepository,
    TaskAssignmentRepository,
    TaskRepository,
)
from services import notification_service, settings_service, timer_service
from utils.enums import Role
from utils.formatters import fmt_ball
from utils.modules import MEBEL, NAZORAT_TRELLO

logger = logging.getLogger(__name__)

# 8.5-band: bazaviy to'lov/avans kuni (har oyning shu sanasi). Bu qiymat
# 16-banddagi sozlanuvchan ro'yxatda (remind_time, default_penalty_multiplier,
# brigade_share_ratio, balls_per_day_shift) yo'q, shuning uchun hozircha
# konstanta bo'lib qoladi.
BASE_PAYMENT_DAY = 15


class TaskNotFoundError(Exception):
    """Berilgan task_id bo'yicha vazifa topilmadi."""


class EmployeeNotFoundError(Exception):
    """Berilgan employee_id bo'yicha xodim topilmadi."""


class InvalidTaskStateError(Exception):
    """So'ralgan amal vazifaning joriy holatiga mos kelmaydi."""


class PenaltyRuleNotConfiguredError(Exception):
    """Berilgan kechikish uchun penalty_rules'da mos qoida topilmadi (admin hali qo'shmagan)."""


def month_bounds(reference: date) -> tuple[datetime, datetime]:
    """[oy boshi 00:00, keyingi oy boshi 00:00) — yarim ochiq oraliq (UTC)."""
    start = datetime(reference.year, reference.month, 1, tzinfo=timezone.utc)
    if reference.month == 12:
        end = datetime(reference.year + 1, 1, 1, tzinfo=timezone.utc)
    else:
        end = datetime(reference.year, reference.month + 1, 1, tzinfo=timezone.utc)
    return start, end


def round_ball(value) -> float:
    """Kasr ballni 2 xonaga — yarmi yuqoriga (-2.125 -> -2.13, -0.495 -> -0.50).
    `round()` float'da "bankir" usulida va ikkilik xatolik bilan yaxlitlaydi
    (-2.125 -> -2.12, -0.495 -> -0.49)."""
    return float(Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def hourly_penalty(rules, hours: int) -> float | None:
    """Nazorat Trello (2026-11-04, foydalanuvchi talabi): `penalty_rules` har
    bir qatori "shu oraliqdagi HAR SUTKA uchun ball" — u soatlarga bo'linib
    jamlanadi. Jadval -1/-1/-3/-3/-5 bo'lsa: 36 soat -> -1.5, 48 -> -2,
    72 -> -5, 120 -> -13, keyin har sutkaga -5 (har soatga -5/24).

    Soat stavkasi = qator bali / oraliq kengligi (ochiq yuqori qator — 24).
    Bo'limga xos qator globaldan ustun (`find_applicable_rule` bilan bir xil).
    Biror soatni hech qaysi qator qamramasa — None."""
    total = Fraction(0)  # aniq kasr: 1/24 float'da yig'ilsa yaxlitlash adashadi
    for hour in range(hours):
        covering = [r for r in rules if r.min_hours_late <= hour and (r.max_hours_late is None or hour < r.max_hours_late)]
        if not covering:
            return None
        rule = min(covering, key=lambda r: r.department_id is None)
        width = (rule.max_hours_late - rule.min_hours_late) if rule.max_hours_late is not None else 24
        total += Fraction(rule.score, width)
    return round_ball(Decimal(total.numerator) / Decimal(total.denominator))


async def _is_nazorat_trello(session, department_id: int | None) -> bool:
    if department_id is None:
        return False
    department = await DepartmentRepository(session).get_by_id(department_id)
    return department is not None and department.module == NAZORAT_TRELLO


async def _penalize_all_for_task(session, task) -> bool:
    """SPEC.md §7 sozlamasi (`penalize_all_assignees`) QAYSI modulga
    tegishli ekanini hal qiladi.

    Mebel ("Fasad seh") MUZLATILGAN: u yerda ball har doim barcha
    javobgarga yoziladi, admin sozlamani o'chirib qo'ysa ham. Sozlama
    `app_settings`da yagona global qator bo'lgani uchun, guardsiz uni
    o'chirish mebelning KPI hisobini ham jimgina o'zgartirib yuborardi."""
    department_id = getattr(task, "current_department_id", None)
    if department_id is not None:
        department = await DepartmentRepository(session).get_by_id(department_id)
        if department is not None and department.module == MEBEL:
            return True
    return (await settings_service.get_settings()).penalize_all_assignees


async def _share_department_for_task(session, task) -> int | None:
    """Brigadir ulushi faqat SHU bo'lim brigadasiga yoziladimi (Nazorat Trello, 2026-12-13): upakovkaga
    boshqa bo'lim (mebel ham) ishchisi biriktiriladi — uning brigadiri bu ishga aloqasiz. Mebel — eskicha (None)."""
    department_id = getattr(task, "current_department_id", None)
    if department_id is None:
        return None
    department = await DepartmentRepository(session).get_by_id(department_id)
    return None if department is None or department.module == MEBEL else department_id


async def _write_scores_for_employees(
    session, *, employee_ids: list[int], score: float, reason: str, task_id: int, task_title: str,
    brigade_share_ratio: float, penalize_all: bool = True, fractional: bool = False,
    share_department_id: int | None = None,
) -> list[KpiLog]:
    """Minus (kechikish) va plus (muddatdan oldin) yo'llarining ikkalasi ham
    shu umumiy yadrodan foydalanadi: berilgan employee_id ro'yxatidagi
    javobgar xodim(lar)ning har biriga bir xil `score`ni yozadi.

    Javobgar KIM ekani ikki bosqichda aniqlanadi:
    1. Ro'yxatda ISHCHI (Role.WORKER) bo'lsa — odatdagi holat: ball
       ishchi(lar)ga yoziladi, har biri uchun 8.4-band bo'yicha brigadir
       ulushi ham qo'shiladi (ulush ikki yo'nalishda ham ishlaydi — `score`
       musbat bo'lsa bonus ulushi, manfiy bo'lsa jarima ulushi,
       `_apply_brigade_share_for_worker` sof arifmetika).
    2. Ishchi UMUMAN bo'lmasa — vazifa hali brigadirdan ishchiga
       topshirilmagan (mebel oqimida har bir yangi bosqich aynan shunday,
       brigadirga tayinlangan holda boshlanadi). Bunda ball TO'LIQ
       brigadirning o'ziga yoziladi: vazifa kimning qo'lida bo'lsa,
       javobgarlik ham o'shanda. Avval bunday vazifa uchun HECH KIMGA ball
       yozilmasdi, ya'ni brigadir topshirmaslik orqali butun jarima
       tizimidan chetda qolardi — bu KPI'dagi teskari rag'bat edi.

    Ikkala holatda ham WORKER/BRIGADIER'dan boshqa rol (admin, sotuvchi,
    nazoratchi) ballga umuman kirmaydi — ular kartada tasodifan a'zo bo'lib
    qolgan bo'lishi mumkin, bu ish tayinlash emas."""
    employee_repo = EmployeeRepository(session)
    brigade_repo = BrigadeRepository(session)
    kpi_repo = KpiLogRepository(session)

    employees = []
    for employee_id in employee_ids:
        employee = await employee_repo.get_by_id(employee_id)
        if employee is not None:
            employees.append(employee)

    workers = [e for e in employees if e.role == Role.WORKER]
    responsible = workers or [e for e in employees if e.role == Role.BRIGADIER]

    # SPEC.md §7: "bir bosqichda 2 kishi biriktirilgan bo'lsa — ikkalasiga ham
    # yoziladi (yoki konfig bo'yicha faqat asosiy mas'ulga)". `penalize_all`
    # False bo'lsa faqat BIRINCHISI ("asosiy mas'ul" — tayinlanish tartibi
    # bo'yicha birinchi) ball oladi. Brigadir ulushi o'z-o'zidan shu bitta
    # ishchidan hisoblanadi, alohida guard kerak emas.
    if not penalize_all:
        responsible = responsible[:1]

    created_logs: list[KpiLog] = []
    for employee in responsible:
        log = await kpi_repo.create(employee_id=employee.id, score=score, reason=reason)
        created_logs.append(log)

        # Brigadir ballni O'ZI olgan holatda ustiga yana ulush yozilmaydi
        # (`_apply_brigade_share_for_worker`da ham himoya bor, lekin bu yerda
        # aniq ko'rinib tursin — ikki marta jarimalash mumkin emas).
        if employee.role != Role.WORKER:
            continue

        brigadier_log = await _apply_brigade_share_for_worker(
            brigade_repo,
            employee_repo,
            kpi_repo,
            worker=employee,
            worker_score=score,
            ratio=brigade_share_ratio,
            task_id=task_id,
            task_title=task_title,
            fractional=fractional,
            only_department_id=share_department_id,
        )
        if brigadier_log is not None:
            created_logs.append(brigadier_log)

    return created_logs


async def apply_penalty_for_employees(
    *, task_id: int, department_id: int | None, employee_ids: list[int], hours_late: int, reason_label: str,
    hourly: bool = False,
) -> list[KpiLog]:
    """8.1/8.2-band jarima yozish mantig'ining umumiy yadrosi — muddatida
    yakunlangan vazifa (`calculate_and_apply_task_penalty`) va 8.3-band
    "brigadaga o'tkazish"da eski brigadaga DARHOL jarima
    (`task_service.reassign_task_brigade`) ikkalasi ham shundan foydalanadi.
    `penalty_rules`dan mos qoidani topib, javobgar xodim(lar)ga to'liq
    jarimani yozadi (kim javobgar ekani — `_write_scores_for_employees`
    docstring'ida: ishchi(lar), ular bo'lmasa brigadirning o'zi), ishchiga
    yozilganda 8.4-band bo'yicha brigadir ulushini ham qo'shadi."""
    async with async_session() as session:
        rule_repo = PenaltyRuleRepository(session)

        if hourly:
            raw_score = hourly_penalty(await rule_repo.list_for_department(department_id), hours_late)
        else:
            rule = await rule_repo.find_applicable_rule(hours_late, department_id)
            raw_score = rule.score if rule is not None else None
        if raw_score is None:
            raise PenaltyRuleNotConfiguredError(
                f"Task {task_id}: {hours_late} soat kechikish uchun penalty_rules'da mos qoida yo'q"
            )

        task = await TaskRepository(session).get_by_id(task_id)
        task_title = task.title if task is not None else f"vazifa #{task_id}"

        app_settings = await settings_service.get_settings()
        if hourly:
            final_score = round_ball(Decimal(str(raw_score)) * Decimal(str(app_settings.default_penalty_multiplier)))
        else:
            final_score = round(raw_score * app_settings.default_penalty_multiplier)

        created_logs = await _write_scores_for_employees(
            session,
            employee_ids=employee_ids,
            score=final_score,
            reason=f'{reason_label}: "{task_title}" vazifasi muddatidan {hours_late} soat kech tugatildi',
            task_id=task_id,
            task_title=task_title,
            brigade_share_ratio=app_settings.brigade_share_ratio,
            penalize_all=await _penalize_all_for_task(session, task),  # SPEC.md §7
            fractional=hourly,
            share_department_id=await _share_department_for_task(session, task),
        )
        await session.commit()
        result_employee_ids = [log.employee_id for log in created_logs]

    for employee_id in result_employee_ids:
        await update_payment_date_if_needed(employee_id)

    return created_logs


async def apply_plus_ball_for_employees(
    *, task_id: int, employee_ids: list[int], hours_early: int, fractional: bool = False,
) -> list[KpiLog]:
    """8.4-band: `calculate_and_apply_task_penalty()` muddatdan OLDIN tugagan
    vazifa uchun chaqiradi. `calculate_plus_ball()` 0 qaytarsa (masalan
    24 soatlik "grace period"dan kam bo'lsa) hech narsa yozmaydi."""
    plus_score = await calculate_plus_ball(hours_early)
    if plus_score == 0:
        return []

    async with async_session() as session:
        task = await TaskRepository(session).get_by_id(task_id)
        task_title = task.title if task is not None else f"vazifa #{task_id}"

        app_settings = await settings_service.get_settings()
        created_logs = await _write_scores_for_employees(
            session,
            employee_ids=employee_ids,
            score=plus_score,
            reason=f'"{task_title}" vazifasi muddatidan {hours_early} soat oldin tugatildi',
            task_id=task_id,
            task_title=task_title,
            brigade_share_ratio=app_settings.brigade_share_ratio,
            fractional=fractional,
            penalize_all=await _penalize_all_for_task(session, task),  # SPEC.md §7
            share_department_id=await _share_department_for_task(session, task),
        )
        await session.commit()
        result_employee_ids = [log.employee_id for log in created_logs]

    for employee_id in result_employee_ids:
        await update_payment_date_if_needed(employee_id)

    return created_logs


async def _is_inside_sla_block(session, task) -> bool:
    """SPEC.md §5.3: bosqich SLA blokining ICHIDA (chiqishi emas)mi?

    Blok — bir xil `departments.sla_block_id`ga ega ketma-ket bo'limlar
    (shkurka + kraska + malyarka). "Ichida erkin harakatlanish mumkin,
    ammo butun blokdan chiqish 15 kun ichida" — ya'ni blok ichidagi
    bosqichlarning o'z muddati yo'q, hammasi bitta umumiy muddatni
    ulashadi (`task_service.resolve_stage_deadline()` uni ko'chirib
    boradi). Shu sabab jarima/bonus faqat blokdan CHIQISHDA bir marta
    hisoblanadi — aks holda bitta kechikish uchun blokdagi har bosqich
    alohida jarima yozgan bo'lardi (3 barobar).

    Chiqish = `next_department_id` yo'q, YOKI keyingi bo'lim boshqa
    blokda (yoki umuman bloksiz).

    ponytail: blok chiziqli deb qabul qilinadi (`next_department_id`
    orqali). Blok ichida fork kerak bo'lsa — `department_fork_targets`ni
    ham tekshirish kerak bo'ladi; hozircha bunday zanjir yo'q."""
    if task.current_department_id is None:
        return False
    department_repo = DepartmentRepository(session)
    department = await department_repo.get_by_id(task.current_department_id)
    if department is None or department.sla_block_id is None:
        return False
    if department.next_department_id is None:
        return False  # zanjir tugadi — bu blokning chiqishi
    next_department = await department_repo.get_by_id(department.next_department_id)
    return next_department is not None and next_department.sla_block_id == department.sla_block_id


async def calculate_and_apply_task_penalty(task_id: int) -> list[KpiLog]:
    """8.1/8.2/8.4-band: vazifa yakunlanganda chaqiriladi.
    - Muddatidan KECH tugagan bo'lsa (bepul kun/"grace period" YO'Q — rasmiy
      qoida bo'yicha muddat o'tgan zahoti jarima boshlanadi): `penalty_rules`
      jadvali `[0,24)` bracketidan boshlab `apply_penalty_for_employees()`
      orqali jarima yozadi.
    - Aniq MUDDATIDA tugagan bo'lsa: bo'sh ro'yxat, hech narsa yozilmaydi.
    - Muddatidan OLDIN tugagan bo'lsa: `apply_plus_ball_for_employees()`
      orqali 8.4-band plus balli.

    8.3-band: agar buyurtma brigadaga o'tkazilgan bo'lsa (`task.reassigned_at`
    NOT NULL), kechikish shu paytdan hisoblanadi (`deadline`dan emas) — eski
    brigada allaqachon `reassign_task_brigade()`da jarimalangan davrni yangi
    brigadaga qayta hisoblamaslik uchun.

    SPEC.md §5.3: SLA blokining ICHIDAGI bosqich hech qanday ball yozmaydi —
    blok bo'ylab bitta umumiy muddat bor, jarima blokdan chiqishda bir marta
    hisoblanadi (`_is_inside_sla_block()`)."""
    async with async_session() as session:
        task_repo = TaskRepository(session)
        assignment_repo = TaskAssignmentRepository(session)

        task = await task_repo.get_by_id(task_id)
        if task is None:
            raise TaskNotFoundError(f"Task {task_id} topilmadi")
        if task.finished_at is None:
            raise InvalidTaskStateError(f"Task {task_id} hali yakunlanmagan")

        if await _is_inside_sla_block(session, task):
            return []

        reference_start = task.reassigned_at or task.deadline
        delta_seconds = (task.finished_at - reference_start).total_seconds()
        department_id = task.current_department_id
        employee_ids = [a.employee_id for a in await assignment_repo.list_by_task(task_id)]
        hourly = await _is_nazorat_trello(session, department_id)

    if delta_seconds == 0:
        return []

    if delta_seconds < 0:
        hours_early = int(-delta_seconds // 3600)
        return await apply_plus_ball_for_employees(
            task_id=task_id, employee_ids=employee_ids, hours_early=hours_early, fractional=hourly,
        )

    # Nazorat Trello: boshlangan har soat hisoblanadi (10 daqiqa ham — 1 soat).
    hours_late = math.ceil(delta_seconds / 3600) if hourly else int(delta_seconds // 3600)

    return await apply_penalty_for_employees(
        task_id=task_id,
        department_id=department_id,
        employee_ids=employee_ids,
        hours_late=hours_late,
        reason_label="Kechikish",
        hourly=hourly,
    )


async def notify_kpi_logs(bot, kpi_logs: list[KpiLog]) -> None:
    """Yozilgan HAR BIR KPI yozuvi (ishchining bali + brigadir ulushi) uchun
    egasiga bildirishnoma. Ball yozadigan har bir yo'l shu yagona yordamchidan
    foydalanadi — avval har bir chaqiruvchi o'z siklini yozardi va ikkitasi
    (claim tasdiqlash, brigadaga o'tkazish) buni umuman qilmagan edi, ya'ni
    ball yozilardi-yu xodim bilmay qolardi. Bildirishnoma — ikkilamchi ta'sir:
    xatosi hech qachon ball yozilishini bekor qilmaydi, faqat log qilinadi.

    `bot=None` (skript/seed kabi Telegram konteksti yo'q chaqiruvchilar) —
    jim o'tkazib yuboriladi, xato emas."""
    if bot is None:
        return
    for kpi_log in kpi_logs:
        try:
            await notification_service.notify_penalty_applied(bot, kpi_log.id)
        except Exception:
            logger.exception("notify_kpi_logs: notify_penalty_applied xatosi (kpi_log_id=%s)", kpi_log.id)


async def finalize_task_and_apply_penalty(
    bot, task_id: int, *, finished_at: datetime | None = None, employee_id: int | None = None
) -> list[KpiLog]:
    """Vazifani yakunlaydi (agar hali yakunlanmagan bo'lsa) va kechikish
    tekshiruvini ishga tushiradi, so'ng har bir KPI yozuvi uchun ishchiga
    bildirishnoma yuboradi. `jobs/daily_sync_job.py` (Trello-arxiv orqali
    avtomatik yopish, fasad_sex) va mebel moduli uchun yangi
    `jobs/trello_ingest_job.py` (karta arxivlanganda) ikkalasi ham shu umumiy
    yo'ldan foydalanadi — ikkalasida ham inson to'g'ridan-to'g'ri Trello'da
    arxivlagan (ishchi claim'i emas), shuning uchun `finished_at` odatda
    `None` (hozirgi vaqt) bilan chaqiriladi.

    `services/claim_service.approve_claim()` ham (mebel moduli, rahbar
    "Yakunlash" so'rovini tasdiqlaganda) shu yo'ldan foydalanadi — u yerda
    ikkala parametr ham beriladi: `finished_at=claim.claimed_at` (tasdiqlash
    kechikishi ballga ta'sir qilmasligi uchun) va `employee_id` (so'rov
    egasi — `timer_service.finish_task`ning zaxira tayinlov tekshiruvi
    saqlanib qolsin uchun)."""
    try:
        await timer_service.finish_task(task_id, employee_id=employee_id, finished_at=finished_at)
    except timer_service.InvalidTaskStateError:
        return []  # allaqachon boshqa yo'l bilan yopilgan (race condition)
    except timer_service.TaskNotFoundError:
        logger.warning("finalize_task_and_apply_penalty: task %s topilmadi", task_id)
        return []

    try:
        kpi_logs = await calculate_and_apply_task_penalty(task_id)
    except PenaltyRuleNotConfiguredError:
        logger.warning(
            "finalize_task_and_apply_penalty: task %s uchun kechikish qoidasi topilmadi (penalty_rules'ga qo'shish kerak)",
            task_id,
        )
        kpi_logs = []
    except Exception:
        logger.exception("finalize_task_and_apply_penalty: calculate_and_apply_task_penalty xatosi (task_id=%s)", task_id)
        kpi_logs = []

    await notify_kpi_logs(bot, kpi_logs)

    # TZ 7.2-jadval: "Bosqich yakunlandi -> Nazoratchi". Shu yagona joyga
    # qo'yilgan, chunki mebelning Trello-orqali avtomatik yopilishi ham,
    # claim tasdiqlash ham, `daily_sync_job`ning arxiv-yopishi ham shu
    # o'ramdan o'tadi. Ikkilamchi ta'sir: xatosi ballni bekor qilmaydi.
    try:
        await notification_service.notify_stage_completed(bot, task_id)
    except Exception:
        logger.exception("finalize_task_and_apply_penalty: notify_stage_completed xatosi (task_id=%s)", task_id)

    return kpi_logs


async def _apply_brigade_share_for_worker(
    brigade_repo: BrigadeRepository,
    employee_repo: EmployeeRepository,
    kpi_repo: KpiLogRepository,
    *,
    worker: Employee,
    worker_score: float,
    ratio: float,
    task_id: int,
    task_title: str,
    fractional: bool = False,
    only_department_id: int | None = None,
) -> KpiLog | None:
    """8.4-band: `worker` ball olganda (bonus/jarima), uning brigadiriga ulush
    yozadi. Brigadasi yo'q, brigadaning brigadiri tayinlanmagan, yoki ulush
    0'ga yaxlitlansa — jim `None` qaytaradi (xatolik emas). Oxirgi holat
    amalda faqat ishchi -1 ball olganda sodir bo'ladi (-1 * 0.33 = -0.33,
    yaxlitlansa 0) — bu qasddan shunday qoldirilgan: 0 ball uchun brigadirga
    bildirishnoma yuborishning ma'nosi yo'q."""
    if worker.brigade_id is None:
        return None

    brigade: Brigade | None = await brigade_repo.get_by_id(worker.brigade_id)
    if brigade is None or brigade.brigadier_id is None or brigade.brigadier_id == worker.id:
        return None
    if only_department_id is not None and brigade.department_id != only_department_id:
        return None

    brigadier = await employee_repo.get_by_id(brigade.brigadier_id)
    if brigadier is None:
        return None

    if brigadier.telegram_id is None:
        logger.warning(
            "Brigadir '%s' (id=%s) uchun telegram_id yo'q — ulush baribir kpi_logs'ga yoziladi, "
            "lekin bildirishnoma yetib bormaydi",
            brigadier.full_name,
            brigadier.id,
        )

    share = await apply_brigade_share(worker_score, ratio)
    # Nazorat Trello bali kasr (soatbay) — ulush ham 2 xonagacha; mebel butun son.
    share_score = round_ball(Decimal(str(worker_score)) * Decimal(str(ratio))) if fractional else round(share)
    if share_score == 0:
        return None

    return await kpi_repo.create(
        employee_id=brigadier.id,
        score=share_score,
        reason=(
            # Brigada nomi boshida — bitta brigadir bir nechta brigadaga
            # rahbarlik qilganda ulush qaysi brigadadan kelganini bilishi uchun.
            f'{brigade.name}: {worker.full_name} "{task_title}" vazifasi bo\'yicha '
            f"{fmt_ball(worker_score)} ball olgani uchun ulushingiz ({ratio:.0%})"
        ),
    )


async def add_manual_kpi(employee_id: int, score: int, reason: str) -> KpiLog:
    """Admin/nazoratchi tomonidan qo'lda bonus (musbat) yoki jarima (manfiy) yozish."""
    if not reason or not reason.strip():
        raise ValueError("Sabab (reason) bo'sh bo'lishi mumkin emas")
    if score == 0:
        raise ValueError("score 0 bo'lishi mumkin emas")

    async with async_session() as session:
        employee_repo = EmployeeRepository(session)
        kpi_repo = KpiLogRepository(session)

        employee = await employee_repo.get_by_id(employee_id)
        if employee is None:
            raise EmployeeNotFoundError(f"Employee {employee_id} topilmadi")

        kpi_log = await kpi_repo.create(employee_id=employee_id, score=score, reason=reason)
        await session.commit()

    if score < 0:
        await update_payment_date_if_needed(employee_id)

    return kpi_log


async def calculate_total_score(
    employee_id: int, *, since: datetime | None = None, until: datetime | None = None
) -> int:
    """Berilgan davr (default: joriy oy, [since, until)) uchun xodimning jami KPI
    balli. Faqat o'qiydi — yozuv yo'q, shuning uchun commit qilinmaydi."""
    if since is None or until is None:
        month_start, month_end = month_bounds(datetime.now(timezone.utc).date())
        since = since or month_start
        until = until or month_end

    async with async_session() as session:
        logs = await KpiLogRepository(session).list_by_employee_in_range(employee_id, since, until)

    return round(sum(log.score for log in logs), 2)


async def calculate_monthly_rollup(employee_id: int, *, month: str) -> tuple[int, int]:
    """Statistika uchun: `calculate_total_score()`dan farqli o'laroq, oylik
    minus va plus ballarni ALOHIDA qaytaradi (bitta "net" songa qo'shilmaydi —
    xodim qancha jarima va qancha bonus olganini alohida ko'rish kerak bo'lgan
    hisobotlar uchun, masalan 4-bosqich dashboard). `month`: "YYYY-MM" formatida.

    Qaytaradi: (monthly_minus, monthly_plus) — ikkalasi ham 0 yoki musbat son
    (monthly_minus manfiy ballarning yig'indisi ABSOLYUT qiymatda EMAS, balki
    o'z ishorasi bilan, ya'ni <= 0)."""
    year, mon = (int(part) for part in month.split("-"))
    since, until = month_bounds(date(year, mon, 1))

    async with async_session() as session:
        logs = await KpiLogRepository(session).list_by_employee_in_range(employee_id, since, until)

    monthly_minus = sum(log.score for log in logs if log.score < 0)
    monthly_plus = sum(log.score for log in logs if log.score > 0)
    return monthly_minus, monthly_plus


async def update_payment_date_if_needed(employee_id: int) -> Employee:
    """8.5-band: joriy oyda to'plangan minus ballarga qarab to'lov/avans kunini
    qayta hisoblaydi. Har chaqirilganda joriy oy ma'lumotlaridan NOLDAN qayta
    hisoblanadi (idempotent) — shu sababli alohida "oylik reset" job kerak emas:
    oy almashgach, `_month_bounds` avtomatik ravishda yangi oyni ko'radi."""
    month_start, month_end = month_bounds(datetime.now(timezone.utc).date())

    async with async_session() as session:
        employee_repo = EmployeeRepository(session)
        kpi_repo = KpiLogRepository(session)

        employee = await employee_repo.get_by_id(employee_id)
        if employee is None:
            raise EmployeeNotFoundError(f"Employee {employee_id} topilmadi")

        logs = await kpi_repo.list_by_employee_in_range(employee_id, month_start, month_end)
        # round: kasr ballar float'da 3.00 o'rniga 2.9999... bo'lib, bir kun kam surardi.
        total_minus = round(sum(-log.score for log in logs if log.score < 0), 2)
        balls_per_day_shift = (await settings_service.get_settings()).balls_per_day_shift
        # 0 — "surilmaydi" (Checklist/Vazifa'dagi nusxalar ham shunday), ZeroDivisionError emas
        shift_days = int(total_minus // balls_per_day_shift) if balls_per_day_shift > 0 else 0

        new_payment_date = date(month_start.year, month_start.month, BASE_PAYMENT_DAY) + timedelta(
            days=shift_days
        )

        if employee.next_payment_date != new_payment_date:
            await employee_repo.update(employee, next_payment_date=new_payment_date)
            await session.commit()

        return employee


async def calculate_plus_ball(hours_early: int) -> int:
    """8.4-band: muddatdan `hours_early` soat oldin tugatilgan bo'lsa, necha
    ball berilishini hisoblaydi. Yondashuv (foydalanuvchi tasdiqlagan): faqat
    muddatdan oldin tugatish mezon, sifat/nazoratchi tasdig'i shart emas.
    dayIndex = hours_early // 24 (necha TO'LIQ kun oldin) — har kuni
    `plus_ball_per_day` ball, `plus_ball_max_days`dan ortiq kun uchun
    qo'shimcha ball berilmaydi (cap, ikkalasi ham /settings orqali sozlanadi)."""
    if hours_early <= 0:
        return 0

    day_index = hours_early // 24
    app_settings = await settings_service.get_settings()
    capped_days = min(day_index, app_settings.plus_ball_max_days)
    return capped_days * app_settings.plus_ball_per_day


async def apply_brigade_share(worker_score: int, ratio: float | None = None) -> float:
    """8.4-band: ishchining minus balidan brigadirga o'tadigan ulushni hisoblaydi
    (faqat arifmetika — kimning brigadiri ekanini aniqlamaydi, chaqiruvchi
    aniqlaydi). `ratio` berilmasa, `settings_service`dagi joriy
    `brigade_share_ratio` ishlatiladi (admin `/settings` orqali o'zgartirgan)."""
    if ratio is None:
        ratio = (await settings_service.get_settings()).brigade_share_ratio
    return worker_score * ratio
