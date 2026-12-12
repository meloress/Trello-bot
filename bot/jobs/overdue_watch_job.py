"""Soatlik muddat-kuzatuv job'i (7.2-band: "1 kun qoldi" / "muddat o'tdi"
hodisalari; 8.3-band: uzoq kechikkan buyurtmani boshqa brigadaga o'tkazish
signali). `core/scheduler.py` orqali har soat boshida (`minute=0`) ishga
tushiriladi (`main.py`da ro'yxatdan o'tkaziladi).

Har uch qism ham mustaqil — bittasidagi xatolik qolganlarini to'xtatmaydi.
Har biri "signal faqat bir marta" ustunini (`day_left_notified_at`,
`status=OVERDUE` o'zi, `reassignment_signaled_at`) yozgach qayta ishga
tushganda takrorlanmaydi.
"""

import logging
from datetime import datetime, timedelta, timezone

from aiogram import Bot

from sqlalchemy import update

from core.database import async_session
from db.models.task import Task
from db.repositories import DepartmentRepository, StopLogRepository, TaskClaimRepository, TaskRepository
from services import notification_service, settings_service, timer_service
from utils.enums import TaskStatus
from utils.modules import MEBEL, MEBEL_ENABLED

logger = logging.getLogger(__name__)

# Mebel moduli: PENDING so'rov necha soat kutgandan keyin qaysi bosqich
# eslatmasi yuboriladi (§7-TZ, foydalanuvchi tasdiqlagan qadam).
_CLAIM_REMINDER_THRESHOLDS = {1: 2, 2: 6, 3: 24}


async def _process_deadline_approaching(bot: Bot, now: datetime) -> int:
    """SPEC.md §5.4: ogohlantirish oynasi endi kodga tikilgan 24 soat emas,
    `app_settings.deadline_warning_hours` (standart 4)."""
    within_hours = (await settings_service.get_settings()).deadline_warning_hours
    async with async_session() as session:
        task_repo = TaskRepository(session)
        tasks = await task_repo.list_deadline_approaching(now=now, within_hours=within_hours)
        task_ids = []
        for task in tasks:
            await task_repo.update(task, day_left_notified_at=now)
            task_ids.append(task.id)
        await session.commit()

    for task_id in task_ids:
        try:
            await notification_service.notify_deadline_approaching(bot, task_id)
        except Exception:
            logger.exception("overdue_watch_job: notify_deadline_approaching xatosi (task_id=%s)", task_id)

    return len(task_ids)


async def _process_newly_overdue(bot: Bot, now: datetime) -> int:
    async with async_session() as session:
        task_repo = TaskRepository(session)
        tasks = await task_repo.list_newly_overdue(now=now)
        task_ids = []
        for task in tasks:
            # Shartli: o'qish va yozish orasida Trello jobi holdni yopgan bo'lsa (COMPLETED), uni OVERDUE qilib
            # "tiriltirmaydi" — aks holda keyingi hodisada qayta yopilib, ikkinchi jarima yozilardi (2026-12-12 audit)
            result = await session.execute(
                update(Task).where(Task.id == task.id, Task.status == task.status)
                .values(status=TaskStatus.OVERDUE).execution_options(synchronize_session=False))
            if result.rowcount:
                task_ids.append(task.id)
        await session.commit()

    for task_id in task_ids:
        try:
            await notification_service.notify_task_overdue(bot, task_id)
        except Exception:
            logger.exception("overdue_watch_job: notify_task_overdue xatosi (task_id=%s)", task_id)

    return len(task_ids)


async def _process_overdue_repeat_reminders(bot: Bot, now: datetime) -> int:
    """SPEC.md §5.4: "kechikish davom etsa, har M soatda takroriy eslatma"
    (`app_settings.overdue_repeat_hours`, standart 12; 0 = o'chirilgan).

    Birinchi "muddat o'tdi" xabari `_process_newly_overdue()`da bir marta
    ketadi — bu faza faqat KEYINGI takrorlarni yuboradi, shu sabab hisob
    `last_overdue_reminder_at`dan, u bo'lmasa `deadline`ning o'zidan
    boshlanadi (ya'ni birinchi takror muddatdan M soat keyin)."""
    repeat_hours = (await settings_service.get_settings()).overdue_repeat_hours
    if repeat_hours <= 0:
        return 0

    async with async_session() as session:
        task_repo = TaskRepository(session)
        tasks = await task_repo.list_overdue_for_repeat_reminder(now=now, repeat_hours=repeat_hours)
        task_ids = []
        for task in tasks:
            await task_repo.update(task, last_overdue_reminder_at=now)
            task_ids.append(task.id)
        await session.commit()

    for task_id in task_ids:
        try:
            await notification_service.notify_task_overdue(bot, task_id)
        except Exception:
            logger.exception("overdue_watch_job: takroriy notify_task_overdue xatosi (task_id=%s)", task_id)

    return len(task_ids)


async def _process_reassignment_signals(bot: Bot, now: datetime) -> int:
    """8.3-band: faqat AVTOMATIK aniqlash+signal — brigadani o'zi tanlab
    almashtirish qo'lda (`handlers/admin/reassign_task.py`)."""
    async with async_session() as session:
        task_repo = TaskRepository(session)
        tasks = await task_repo.list_overdue_for_reassignment_check(now=now)
        task_ids = []
        for task in tasks:
            await task_repo.update(task, reassignment_signaled_at=now)
            task_ids.append(task.id)
        await session.commit()

    for task_id in task_ids:
        try:
            await notification_service.notify_reassignment_candidate(bot, task_id)
        except Exception:
            logger.exception(
                "overdue_watch_job: notify_reassignment_candidate xatosi (task_id=%s)", task_id
            )

    return len(task_ids)


async def _process_stopped_auto_resume(now: datetime) -> int:
    """Fasad sex TZ (Sklad): bo'limida `stopped_auto_resume_after_hours`
    sozlangan STOPPED bosqichlar — faol Stop shu necha soatdan ortiq
    davom etsa, muammo signali kelmagan deb hisoblanib avtomatik davom
    ettiriladi (`timer_service.resume_task`, xodim tekshiruvisiz —
    `employee_id=None`, avtomatik job chaqiruvi)."""
    async with async_session() as session:
        candidates = await TaskRepository(session).list_stopped_for_auto_resume()
        department_repo = DepartmentRepository(session)
        stop_repo = StopLogRepository(session)

        resume_task_ids = []
        for task in candidates:
            department = await department_repo.get_by_id(task.current_department_id)
            if department is None or department.stopped_auto_resume_after_hours is None:
                continue
            active_stop = await stop_repo.get_active_stop(task.id)
            if active_stop is None:
                continue
            threshold = active_stop.stopped_at + timedelta(hours=department.stopped_auto_resume_after_hours)
            if now >= threshold:
                resume_task_ids.append(task.id)

    for task_id in resume_task_ids:
        try:
            await timer_service.resume_task(task_id, employee_id=None)
        except Exception:
            logger.exception("overdue_watch_job: stopped-auto-resume xatosi (task_id=%s)", task_id)

    return len(resume_task_ids)


async def _process_stale_claims(bot: Bot, now: datetime) -> int:
    """Mebel moduli: PENDING `TaskClaim`lar `claimed_at`dan necha soat
    o'tganiga qarab bosqichma-bosqich (+2/+6/+24 soat, `_CLAIM_REMINDER_
    THRESHOLDS`) eslatma oladi — rahbar va brigadirga (`notification_
    service.notify_claim_reminder`). Bir xil bosqich uchun qayta
    yubormaslik `TaskClaim.last_reminder_stage` orqali ta'minlanadi (har
    safar faqat YUQORIROQ bosqichga o'tganda qayta yuboriladi). Faqat
    mebel bo'limlariga tegishli claim'lar ko'rib chiqiladi — boshqa
    modullarda claim tushunchasi umuman yo'q."""
    if not MEBEL_ENABLED:
        return 0
    async with async_session() as session:
        claim_repo = TaskClaimRepository(session)
        task_repo = TaskRepository(session)
        department_repo = DepartmentRepository(session)

        due_reminders: list[tuple[int, int]] = []  # (claim_id, stage)
        for claim in await claim_repo.list_pending():
            task = await task_repo.get_by_id(claim.task_id)
            if task is None or task.current_department_id is None or task.status == TaskStatus.COMPLETED:
                continue
            department = await department_repo.get_by_id(task.current_department_id)
            if department is None or department.module != MEBEL:
                continue

            hours_pending = (now - claim.claimed_at).total_seconds() / 3600
            target_stage = 0
            for stage, threshold_hours in sorted(_CLAIM_REMINDER_THRESHOLDS.items()):
                if hours_pending >= threshold_hours:
                    target_stage = stage

            if target_stage > claim.last_reminder_stage:
                await claim_repo.update(claim, last_reminder_stage=target_stage, last_reminder_sent_at=now)
                due_reminders.append((claim.id, target_stage))

        await session.commit()

    for claim_id, stage in due_reminders:
        try:
            await notification_service.notify_claim_reminder(bot, claim_id, stage)
        except Exception:
            logger.exception("overdue_watch_job: notify_claim_reminder xatosi (claim_id=%s)", claim_id)

    return len(due_reminders)


async def run(bot: Bot) -> None:
    now = datetime.now(timezone.utc)

    try:
        approaching = await _process_deadline_approaching(bot, now)
    except Exception:
        logger.exception("overdue_watch_job: deadline-approaching bosqichida xatolik")
        approaching = 0

    try:
        overdue = await _process_newly_overdue(bot, now)
    except Exception:
        logger.exception("overdue_watch_job: newly-overdue bosqichida xatolik")
        overdue = 0

    try:
        repeats = await _process_overdue_repeat_reminders(bot, now)
    except Exception:
        logger.exception("overdue_watch_job: takroriy kechikish eslatmasi bosqichida xatolik")
        repeats = 0

    try:
        reassignment = await _process_reassignment_signals(bot, now)
    except Exception:
        logger.exception("overdue_watch_job: reassignment-signal bosqichida xatolik")
        reassignment = 0

    try:
        auto_resumed = await _process_stopped_auto_resume(now)
    except Exception:
        logger.exception("overdue_watch_job: stopped-auto-resume bosqichida xatolik")
        auto_resumed = 0

    try:
        stale_claims = await _process_stale_claims(bot, now)
    except Exception:
        logger.exception("overdue_watch_job: stale-claim eslatma bosqichida xatolik")
        stale_claims = 0

    logger.info(
        "overdue_watch_job yakunlandi: %s ta 'muddat yaqin', %s ta yangi OVERDUE, "
        "%s ta takroriy kechikish eslatmasi, %s ta reassignment signali, "
        "%s ta avto-resume, %s ta claim eslatmasi",
        approaching, overdue, repeats, reassignment, auto_resumed, stale_claims,
    )
