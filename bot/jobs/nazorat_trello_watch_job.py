"""Nazorat Trello: zakaz va ball FAQAT Trello'dan (foydalanuvchi talabi:
"botdan unaqa ish qilinmasin, faqat trellodan"). Job "nazorat trello"
doskasining hodisalar jurnalini (`/boards/{id}/actions`) har daqiqada o'qiydi:

  - kartaga a'zo qo'shildi (`addMemberToCard`) — o'sha odamga muddati bilan
    xabar (`notify_trello_card_assigned`) va, ishchi/brigadir bo'lsa, uning
    shu kartadagi vaqti boshlanadi; eski odamning vaqti yopiladi;
  - a'zo olib tashlandi (`removeMemberFromCard`) — uning vaqti yopiladi;
  - karta arxivlandi (`updateCard:closed`) — hammaning vaqti yopiladi;
  - muddat o'zgardi (`updateCard:due`) — ochiq vaqtlarning muddati yangilanadi;
  - karta boshqa listga o'tdi (`updateCard:idList`) — vaqt yopiladi, pauzaga
    tushadi yoki o'zgarmaydi (`trello_hold_service.plan_list_move`);
  - kartaga bo'lim labeli qo'yildi/olindi (`addLabelToCard`/`removeLabelFromCard`,
    2026-11-12) — Trello'ga kirmaydigan bo'lim (raspil, `departments.trello_label`):
    zakaz bo'limning hamma ishchisiga beriladi / tugaydi va baholanadi. Bu holdlar
    a'zo, list va muddat hodisalaridan mustaqil (`open_holds(label=True)`).

Vaqt yopilganda ball ESKI tizim bo'yicha yoziladi — qoidalar
`services/trello_hold_service.py` boshida. Bot Trello'ga HECH NARSA yozmaydi.

Doska alohida sozlanmaydi — Nazorat Trello bo'limlari qaysi doskaning
listlariga ulangan bo'lsa (`departments.trello_list_id`), o'sha kuzatiladi.

Kursor bazada (`app_settings.nazorat_trello_cursor`): deploydan keyin job
qolgan joyidan davom etadi, "olib tashlandi" hodisasi yo'qolmaydi (aks holda
ball umuman yozilmay qolardi). Birinchi ishga tushishda doskadagi eski
hodisalar o'tkazib yuboriladi — orqaga qarab hech kimga ball yozilmaydi.

ponytail: bitta so'rovda 1000 tagacha hodisa; bot uzoq to'xtab qolib undan
ko'p yig'ilsa, eng eskilari o'tkazib yuboriladi — kerak bo'lsa `before` bilan
sahifalash qo'shiladi.
"""

import asyncio
import logging
from datetime import datetime, timedelta, timezone

import aiohttp

from aiogram import Bot
from sqlalchemy import select
from sqlalchemy.exc import DBAPIError, InterfaceError, OperationalError

from config import settings
from core.database import async_session
from db.models.department import Department
from db.repositories import DepartmentRepository, EmployeeRepository
from services import notification_service, packing_service, settings_service, task_service, trello_hold_service as holds
from services.order_template import card_created
from trello.client import TrelloAPIError, TrelloClient
from utils.modules import NAZORAT_TRELLO

logger = logging.getLogger(__name__)

_FILTER = ("addMemberToCard,removeMemberFromCard,updateCard:closed,updateCard:due,updateCard:idList,"
           "addLabelToCard,removeLabelFromCard,deleteCard,moveCardFromBoard")

# Vaqtinchalik xato (tarmoq, Trello 429/5xx, DB ulanishi) — hodisa tashlab ketilmaydi, keyingi daqiqada
# qayta urinadi (avval kursor baribir oldinga o'tib, hold ochilmay/yopilmay qolardi — 2026-12-12 audit).
# Bir hodisa MAX_RETRIES martadan ko'p yiqilsa — o'tkazib yuboriladi (navbat abadiy to'xtamasin).
MAX_RETRIES = 5
_retries: dict[str, int] = {}


def _transient(exc: Exception) -> bool:
    if isinstance(exc, TrelloAPIError):
        return exc.status == 429 or exc.status >= 500
    if isinstance(exc, DBAPIError):
        return bool(exc.connection_invalidated) or isinstance(exc, (OperationalError, InterfaceError))
    return isinstance(exc, (aiohttp.ClientError, asyncio.TimeoutError, ConnectionError))

_board_id: str | None = None

# Karta nusxalanganda (Copy card / Copy list) a'zolari ham ko'chadi va Trello har
# biriga addMemberToCard yozadi — nusxadan ~1 s ichida. Odam qo'lda qo'shsa 6+ s.
COPY_WINDOW = timedelta(seconds=10)


async def _resolve_board_id(trello) -> str | None:
    async with async_session() as session:
        list_id = (
            await session.execute(
                # faqat ko'rinadigan bo'limlar (real doskada tekshirilgan, 2026-10-06), tartib bilan —
                # aks holda Postgres yashirin, demo doskaga ulangan bo'limni qaytarishi mumkin edi
                select(Department.trello_list_id)
                .where(Department.module == NAZORAT_TRELLO, Department.trello_list_id.isnot(None),
                       Department.is_hidden.is_(False))
                .order_by(Department.id)
                .limit(1)
            )
        ).scalar()
    if not list_id:
        return None
    return (await trello._request("GET", f"/lists/{list_id}", params={"fields": "idBoard"}))["idBoard"]


def _parse_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


async def _member(trello_member_id: str):
    """(xodim, tur): tur — ball oladigan ishchi/brigadir, boshqa xodim yoki
    botga bog'lanmagan Trello a'zosi.

    Ball faqat Nazorat Trello bo'limidagi ishchi/brigadirga: Fasad seh yoki
    bo'limsiz xodimning holdi Nazorat Trello vazifasi bo'lmay qolardi (soatbay
    emas, eski usulda baholanardi, "muddat o'tdi" eslatmalari ishlamasdi)."""
    async with async_session() as session:
        employee = await EmployeeRepository(session).get_by_trello_member_id(trello_member_id)
        department = (
            await DepartmentRepository(session).get_by_id(employee.department_id)
            if employee is not None and employee.department_id is not None else None
        )
    if employee is None:
        return None, holds.UNKNOWN
    if department is not None and department.trello_start_list:
        # Upakovkachi kartaga a'zo qilinsa ham alohida hold yo'q: uning vaqti va bali
        # skaner bilan yopiladigan bo'lim holdida (bitta kechikishga bitta ball).
        return employee, holds.OTHER
    if (employee.is_active and employee.role in task_service.ASSIGNABLE_ROLES
            and department is not None and department.module == NAZORAT_TRELLO):
        return employee, holds.WORKER
    return employee, holds.OTHER


async def _due_changes(trello, card_id: str) -> list:
    """Kartaning muddat tarixi [(sana, eski_muddat)] — holdni odamga berilgan
    paytdagi muddat bilan baholash uchun (`trello_hold_service.closing_deadline`)."""
    actions = await trello._request(
        "GET", f"/cards/{card_id}/actions", params={"filter": "updateCard:due", "limit": 1000, "fields": "date,data"},
    )
    return sorted(
        (_parse_dt(a["date"]), _parse_dt((a.get("data", {}).get("old") or {}).get("due")))
        for a in actions or []
    )


async def _copied_with_card(trello, card_id: str, at: datetime) -> bool:
    """A'zo kartaga qo'shilmagan, nusxa bilan birga ko'chgan: hech kimga ish
    berilmagan (2026-11-06: list 3 marta nusxalandi -> ~230 ta "yangi zakaz" xabari)."""
    if at - card_created(card_id) > COPY_WINDOW:
        return False  # eski karta — Trello so'rovisiz
    copies = await trello._request("GET", f"/cards/{card_id}/actions",
                                   params={"filter": "copyCard", "limit": 1, "fields": "date"})
    return bool(copies) and at - _parse_dt(copies[0]["date"]) <= COPY_WINDOW


async def _close(bot, trello, card_id: str, task_ids, at: datetime, card) -> None:
    started = {task_id: started_at for task_id, _, started_at in await holds.open_holds(card_id)}
    task_ids = [t for t in task_ids if t in started]
    if not task_ids:
        return
    due = _parse_dt(card.get("due"))
    changes = await _due_changes(trello, card_id)
    for task_id in task_ids:
        await holds.close_hold(bot, task_id, at=at, due=due, started_at=started[task_id],
                               given_due=holds.due_at(started[task_id], changes, due))


async def _handle(bot, trello, action) -> None:
    kind = action["type"]
    data = action.get("data") or {}
    card_id = (data.get("card") or {}).get("id")
    if not card_id:
        return
    at = _parse_dt(action["date"])
    if kind in ("deleteCard", "moveCardFromBoard"):
        await holds.close_card_unscored(card_id, at=at)  # karta yo'q — Trello so'rovisiz
        return
    old = data.get("old") or {}
    if kind == "updateCard" and "idList" in old:
        after = (data.get("listAfter") or {}).get("name", "")
        start = holds.match_start_list(after, await holds.start_list_departments())
        if start is not None:
            # Korpus upakovka: "raspildan chiqdi" — bo'lim holdi + xabar (packing_service)
            await packing_service.card_arrived(bot, card_id=card_id, card_name=(data.get("card") or {}).get("name", ""),
                                               at=at, department=start)
        elif packing_service.is_drying_list(after):  # fasad quriyapti — faqat ogohlantirish, muddatsiz
            await packing_service.card_drying(bot, card_name=(data.get("card") or {}).get("name", ""))
        if not await holds.open_holds(card_id) and not await holds.start_list_hold_ids(card_id):
            return  # hisobi yo'q karta ko'chdi — Trello so'rovisiz o'tkazib yuboriladi
    if kind == "addMemberToCard" and await _copied_with_card(trello, card_id, at):
        return  # nusxa bilan ko'chgan a'zo: xabar ham, vaqt ham yo'q
    department = None
    if kind in ("addLabelToCard", "removeLabelFromCard"):
        department = holds.match_label((data.get("label") or {}).get("name"), await holds.label_departments())
        if department is None:
            return  # boshqa label ("SROK O'TGAN" va h.k.) — Trello so'rovisiz
        if kind == "removeLabelFromCard":
            await holds.close_label_holds(bot, card_id, at=at, department_id=department.id)
            return
    card = await trello._request(
        "GET", f"/cards/{card_id}",
        params={"fields": "name,due,closed,idMembers", "list": "true", "list_fields": "name"},
    )

    if kind == "addLabelToCard":
        task_id = await holds.open_label_hold(card_id=card_id, card_name=card["name"], department=department,
                                              started_at=at, card_due=_parse_dt(card.get("due")))
        if task_id is not None:
            await notification_service.notify_label_order(
                bot, task_id, list_name=(card.get("list") or {}).get("name"),
                card_member_ids=card.get("idMembers") or [],
            )
        return

    if kind == "updateCard":
        if "due" in (data.get("old") or {}):
            await holds.set_card_deadline(card_id, _parse_dt((data.get("card") or {}).get("due")),
                                          await _due_changes(trello, card_id))
        if (data.get("card") or {}).get("closed") and "closed" in (data.get("old") or {}):
            await _close(bot, trello, card_id, [task_id for task_id, _, _ in await holds.open_holds(card_id)], at, card)
            await holds.close_label_holds(bot, card_id, at=at)
        if "idList" in (data.get("old") or {}):
            await holds.card_moved(
                bot, card_id,
                before=(data.get("listBefore") or {}).get("name", ""),
                after=(data.get("listAfter") or {}).get("name", ""),
                at=at, due=_parse_dt(card.get("due")), due_changes=await _due_changes(trello, card_id),
            )
        return

    member_id = data.get("idMember")
    if not member_id:
        return
    employee, member_kind = await _member(member_id)

    if kind == "removeMemberFromCard":
        if employee is not None:
            mine = [task_id for task_id, emp, _ in await holds.open_holds(card_id) if emp == employee.id]
            await _close(bot, trello, card_id, mine, at, card)
        return

    # addMemberToCard
    current = await holds.open_holds(card_id)
    to_close, open_new = holds.plan_member_added(current, employee.id if employee else None, member_kind, at)
    await _close(bot, trello, card_id, to_close, at, card)
    list_name = (card.get("list") or {}).get("name")
    if open_new:
        task_id = await holds.open_hold(
            card_id=card_id, card_name=card["name"], employee=employee, started_at=at, deadline=_parse_dt(card.get("due")),
        )
        if holds.is_stop_list(list_name):
            await holds.pause_hold(task_id, at=at)  # karta stopda turibdi — soat yurmaydi
    await notification_service.notify_trello_card_assigned(
        bot,
        trello_member_id=member_id,
        member_name=(action.get("member") or {}).get("fullName"),
        card_name=card["name"],
        list_name=list_name,
        due=_parse_dt(card.get("due")),
        at=at,
        card_member_ids=card.get("idMembers") or [],
    )


async def run(bot: Bot, trello_factory=None) -> int:
    """Qayta ishlangan hodisalar soni. `trello_factory` — test uchun soxta Trello."""
    global _board_id
    factory = trello_factory or (lambda: TrelloClient(settings.trello_api_key, settings.trello_token))
    handled = 0
    async with factory() as trello:
        if _board_id is None:
            _board_id = await _resolve_board_id(trello)
            if _board_id is None:
                logger.debug("nazorat_trello_watch_job: Trello listiga ulangan bo'lim yo'q — o'tkazib yuborildi")
                return 0

        path = f"/boards/{_board_id}/actions"
        cursor = await settings_service.get_trello_cursor()
        if cursor is None:
            # Birinchi ishga tushish: eski hodisalar qayta ishlanmaydi.
            latest = await trello._request("GET", path, params={"filter": _FILTER, "limit": 1, "fields": "date"})
            await settings_service.set_trello_cursor(
                latest[0]["date"] if latest else datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
            )
            return 0

        actions = await trello._request(
            "GET", path,
            params={"filter": _FILTER, "since": cursor, "limit": 1000,
                    "fields": "type,date,data", "member": "true", "member_fields": "fullName"},
        )
        for action in sorted(actions or [], key=lambda a: a["date"]):
            if action["date"] <= cursor:
                continue
            action_id = action.get("id") or action["date"]
            try:
                await _handle(bot, trello, action)
                handled += 1
            except Exception as exc:
                if _transient(exc) and _retries.get(action_id, 0) < MAX_RETRIES:
                    _retries[action_id] = _retries.get(action_id, 0) + 1
                    logger.warning("nazorat_trello_watch_job: vaqtinchalik xato, hodisa %s keyinroq qayta (%s/%s): %s",
                                   action_id, _retries[action_id], MAX_RETRIES, exc)
                    break  # kursor shu hodisadan oldinda qoladi
                logger.exception("nazorat_trello_watch_job: hodisa xatosi (%s)", action_id)
            # Doimiy xato bo'lsa ham oldinga: bitta buzuq karta butun navbatni to'xtatmasin.
            _retries.pop(action_id, None)
            cursor = action["date"]
            await settings_service.set_trello_cursor(cursor)
    if handled:
        logger.info("nazorat_trello_watch_job: %s ta Trello hodisasi qayta ishlandi", handled)
    return handled
