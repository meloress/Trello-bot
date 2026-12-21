"""Korpus upakovka (`services/packing_service.py`).

1-qism — sof funksiyalar (bazasiz): QR, Bazis kodi, zakaz raqami, Excel/CSV o'qish.
2-qism — uchidan-uchigacha oqim LOKAL Postgres'da (faqat `TEST_DATABASE_URL`
berilsa; bazani tozalab to'ldiradi, shuning uchun faqat localhost'dagi `vz_test*`):

    set TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:PORT/vz_test_packing
    (oldin: alembic upgrade head shu bazada)
    .venv/Scripts/python tests/test_packing.py
"""

import asyncio
import io
import os
import sys
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

TEST_DB = os.environ.get("TEST_DATABASE_URL")
if TEST_DB:
    parsed = urlparse(TEST_DB)
    assert parsed.hostname in ("127.0.0.1", "localhost") and parsed.path.lstrip("/").startswith("vz_test"), \
        "test_packing faqat localhost'dagi vz_test* bazani tozalaydi"
    os.environ["DATABASE_URL"] = TEST_DB  # config importidan OLDIN

from services import packing_service as ps  # noqa: E402
from utils.enums import Role  # noqa: E402


def _xlsx(rows) -> bytes:
    """Minimal xlsx (sharedStrings bilan) — Bazis eksportining o'rniga."""
    strings, xml_rows = [], []
    for r, row in enumerate(rows, start=1):
        cells = []
        for c, value in enumerate(row):
            ref = f"{chr(65 + c)}{r}"
            if isinstance(value, (int, float)):
                cells.append(f'<c r="{ref}"><v>{value}</v></c>')
            elif value is not None:
                strings.append(value)
                cells.append(f'<c r="{ref}" t="s"><v>{len(strings) - 1}</v></c>')
        xml_rows.append(f'<row r="{r}">{"".join(cells)}</row>')
    ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("xl/worksheets/sheet1.xml", f'<worksheet {ns}><sheetData>{"".join(xml_rows)}</sheetData></worksheet>')
        z.writestr("xl/sharedStrings.xml",
                   f'<sst {ns}>{"".join(f"<si><t>{s}</t></si>" for s in strings)}</sst>')
    return buf.getvalue()


BAZIS_ROWS = [
    ["AA2239 Бахриддин ака Юнусобод Кухня"],
    [],
    ["Обозначение", "Наименование", "Длина", "Ширина", "Толщина", "Кол-во", "Материал"],
    ["07-05", "Дно яшик", "560", "450", "16", 2, "ЛДСП Белый 16 мм"],
    ["07-06", "Бака яшик", "500", "120", "16", 2, "ЛДСП Белый 16 мм"],
    ["07-06", "Бака яшик", "500", "120", "16", 2, "ЛДСП Белый 16 мм"],  # takror -> soni qo'shiladi
    ["01-01", "Профиль", "594,5", "120", "19", 1, "МДФ 19мм"],
    ["", "Петля Blum", "", "", "", 8, ""],  # furnitura — kodsiz, o'tkaziladi
    ["Итого", "", "", "", "", 7, ""],
]


def pure_checks():
    assert ps.parse_label("AA2239_07.005") == ("2239", 7, 5)
    assert ps.parse_label(" AA2239_07.005\n") == ("2239", 7, 5)
    assert ps.parse_label("AA02239_7-5") == ("2239", 7, 5)
    assert ps.parse_label("salom") is None and ps.parse_label(None) is None and ps.parse_label("AA2239") is None
    assert ps.parse_code("07-05") == (7, 5) and ps.parse_code("7.5") == (7, 5) and ps.parse_code("07.005") == (7, 5)
    assert ps.parse_code("Профиль") is None and ps.parse_code(None) is None and ps.parse_code("") is None
    assert ps.order_number("AA2239_Бахриддин_ака_Юнусобод_Летный_Кухня.xlsx") == "2239"
    assert ps.order_number("2239 Бахриддин ака (Юнусобод) 12.11-20.12") == "2239"
    assert ps.order_number("fayl.xlsx") is None
    assert ps.code_text(7, 5) == "07-05"
    # Kim ko'radi (2026-12-12): topshirilmagan — o'sha turdagi bo'lim; topshirilgan — faqat topshirilganlar
    assert ps.can_see([], "fasad", 5, {"fasad"}) and not ps.can_see([], "fasad", 5, {"korpus"})
    assert ps.can_see([], "korpus", 5, {"fasad", "korpus"})  # ikkala turga biriktirilgan
    assert not ps.can_see([], "fasad", 5, set()) and not ps.can_see([], "fasad", 5, None)  # upakovkachi emas
    assert ps.can_see([5], "fasad", 5, None) and ps.can_see([5, 6], "korpus", 5, {"fasad"})
    assert not ps.can_see([6], "fasad", 5, {"fasad"})  # bo'limdagi boshqasi boshqaga topshirilganini ko'rmaydi
    # FASAD kartasi korpus listiga (yoki teskarisi) tushsa — olinmaydi
    assert ps.card_kind_ok("fasad", "FASAD 2661 Ali aka") and not ps.card_kind_ok("korpus", "FASAD 2661 Ali aka")
    assert ps.card_kind_ok("korpus", "2661 Ali aka Chilonzor") and not ps.card_kind_ok("fasad", "2661 Ali aka")
    # «Tayyor» -> karta keyingi listga (real doska nomlari, 2026-12-12)
    board = [{"id": "a", "name": "Korpus sehga keldi upakovka bo'lmadi"}, {"id": "b", "name": "korpus sklad 24"},
             {"id": "c", "name": "Malyarka sklad oralgan fasadlar 24 soat"}, {"id": "d", "name": "Dostavka qilinishi kerak 24"}]
    assert ps.pick_done_list(board, "a", ["sehga keldi"], "korpus sklad") == ("moved", board[1])
    assert ps.pick_done_list(board, "c", ["malyarka sklad"], "dostavka qilinishi") == ("moved", board[3])
    assert ps.pick_done_list(board, "b", ["sehga keldi"], "korpus sklad") == ("not_in_start", None)  # odam ko'chirgan
    assert ps.pick_done_list(board, "a", ["sehga keldi"], "yo'q list") == ("no_target", None)
    assert ps.pick_done_list(board, "a", ["sehga keldi"], None) == ("no_target", None)

    parts, skipped = ps.parse_rows(BAZIS_ROWS)
    assert [(p["block"], p["position"], p["quantity"]) for p in parts] == [(1, 1, 1), (7, 5, 2), (7, 6, 4)], parts
    assert skipped == 2, skipped  # furnitura + "Итого"
    first = parts[0]
    assert first["name"] == "Профиль" and first["length"] == 594.5 and first["thickness"] == 19.0
    assert first["material"] == "МДФ 19мм"
    try:
        ps.parse_rows([["Наименование", "Длина"], ["Полка", "500"]])
        raise AssertionError("sarlavhasiz jadval qabul qilindi")
    except ValueError:
        pass

    # xlsx (stdlib) va csv — bir xil natija
    assert ps.parse_rows(ps.read_table("AA2239.xlsx", _xlsx(BAZIS_ROWS)))[0] == parts
    csv_text = "\n".join(";".join(str(c) for c in row) for row in BAZIS_ROWS)
    assert ps.parse_rows(ps.read_table("AA2239.csv", csv_text.encode("utf-8-sig")))[0] == parts
    for bad in ("AA2239.xls", "AA2239.pdf"):
        try:
            ps.read_table(bad, b"x")
            raise AssertionError(f"{bad} qabul qilindi")
        except ps.UnsupportedFormat:
            pass
    try:
        ps.read_table("buzuq.xlsx", b"zip emas")
        raise AssertionError("buzuq xlsx qabul qilindi")
    except ps.UnsupportedFormat:
        pass

    # 2026-12-09: korpus/fasad turi va kodsiz (o'lcham bo'yicha) ro'yxat
    assert ps.file_kind("FASAD_2644_Ali_aka.xlsx") == "fasad" and ps.file_kind("2644 фасад.xlsx") == "fasad"
    assert ps.file_kind("AA2239_Бахриддин.xlsx") == "korpus" and ps.file_kind(None) == "korpus"
    # Bazis PDF: "…_Шпон.pdf" — fasad, "…_Корпус.pdf" — korpus; "…_Размер.pdf"/umumiy chizma olinmaydi
    shpon, korpus = "AA2661_Ali_aka_Kuxnya_Шпон.pdf", "AA2661 Ali aka Kuxnya Корпус.pdf"
    assert ps.is_list_pdf(shpon) and ps.file_kind(shpon) == "fasad" and ps.order_number(shpon) == "2661"
    assert ps.is_list_pdf(korpus) and ps.file_kind(korpus) == "korpus" and ps.order_number(korpus) == "2661"
    assert not ps.is_list_pdf("AA2661_Kuxnya.pdf") and not ps.is_list_pdf("AA2661_Kuxnya_Размер.pdf")
    assert not ps.is_list_pdf("AA2661_shpon.xlsx")
    # pdf_text() natijasi (haqiqiy AA2661 shakli, nomlar o'zgartirilgan): nom ikki qatorga bo'linishi,
    # nomida son ("Бока 16 мм"), bir xil detal ikki marta, kesish kartasi qatorlari (Поз:'siz)
    pdf = """4. (CS)  Листовой раскрой: (Tapoichn ok) ОК шагрин 1 tomonli
1. Детали (Размер заготовки)
Наименование Д-на Ш-на Кол Ткт ОВ ОН ОЛ ОП Описание
Поз: 1  Деталь: Бока 16 мм 2700 598 1 Да
Поз: 2  Деталь: ВМ Бокавина 1350 300 1 Да
Поз: 2  Деталь: ВМ Бокавина 1350 300 1 Да
Поз: 31  Деталь:
Горизонтальная 2681 400 1 Да
Поз: 35  Деталь:
Фронтальная 2700 96 3 Да
Проект: AA2661 Test Страница 13
Karta:1/2     List razmeri:2800/2070     Detallar soni:7/14
№ Дл Шр Кл Мт
1 2720 618 1 T%
5. (CS)  Листовой раскрой: 19мм 1 tomonlama (голый)
Наименование Д-на Ш-на Кол Ткт ОВ ОН ОЛ ОП Описание
Поз: 1  Деталь: Фасад 898 398 1 Да
Поз: 1  Деталь: Фасад 898 398 1 Нет
Поз: 1  Деталь: Фасад 2700 601 1 Да
"""
    pp, skipped = ps.parse_pdf_text(pdf)
    got = [(p["position"], p["name"], p["length"], p["width"], p["quantity"], p["material"]) for p in pp]
    assert got == [
        (1, "Бока 16 мм", 2700, 598, 1, "(Tapoichn ok) ОК шагрин 1 tomonli"),
        (2, "ВМ Бокавина", 1350, 300, 2, "(Tapoichn ok) ОК шагрин 1 tomonli"),
        (3, "Горизонтальная", 2681, 400, 1, "(Tapoichn ok) ОК шагрин 1 tomonli"),
        (4, "Фронтальная", 2700, 96, 3, "(Tapoichn ok) ОК шагрин 1 tomonli"),
        (5, "Фасад", 898, 398, 2, "19мм 1 tomonlama (голый)"),
        (6, "Фасад", 2700, 601, 1, "19мм 1 tomonlama (голый)"),
    ], got
    assert skipped == 0 and all(p["block"] == 0 for p in pp)
    # korpus PDF (haqiqiy AA2436 shakli): "Ткт" ustuni "Не т" bo'lib, ba'zan qatorga bo'linib chiqadi,
    # orqasidan kromka harflari; nomida son ("Планка 80")
    korpus_pdf = """2. (CS)  Листовой раскрой: ЛМДФ Белый 16мм
Наименование Д-на Ш-на Кол Ткт ОВ ОН ОЛ ОП Описание
Поз: 1  Деталь: Низ тумба 800 510 1 Не т A A A A
Поз: 10  Деталь: Планка 80 868 96 1 Не т A
Поз: 2  Деталь: ВМ Бокавина 510 330 1 Не
т
A
Поз: 2  Деталь: ВМ Бокавина 510 330 1 Не т A
Поз: 33  Деталь: Дно 628 1628 1 Не т
3. (CS)  Листовой раскрой: (HDF 0058) ХДФ белий
Поз: 36  Деталь: ХДФ 1136 568 1 Не т
"""
    kp, _ = ps.parse_pdf_text(korpus_pdf)
    got = [(p["name"], p["length"], p["width"], p["quantity"], p["material"]) for p in kp]
    assert got == [
        ("Низ тумба", 800, 510, 1, "ЛМДФ Белый 16мм"),
        ("Планка 80", 868, 96, 1, "ЛМДФ Белый 16мм"),
        ("ВМ Бокавина", 510, 330, 2, "ЛМДФ Белый 16мм"),
        ("Дно", 628, 1628, 1, "ЛМДФ Белый 16мм"),
        ("ХДФ", 1136, 568, 1, "(HDF 0058) ХДФ белий"),
    ], got
    try:
        ps.pdf_text(b"%PDF-1.4 buzuq")
        raise AssertionError("buzuq PDF qabul qilindi")
    except ps.UnsupportedFormat:
        pass
    assert ps.department_kind(SimpleNamespace(name="Fasad seh")) == "fasad"
    assert ps.department_kind(SimpleNamespace(name="Korpus upakovka")) == "korpus"
    assert ps.code_text(0, 5) == "№5"
    fasad_rows = [
        ["FASAD 2644 Ali aka"],
        ["Наименование", "Длина", "Ширина", "Толщина", "Кол-во", "Материал"],
        ["Фасад", "716", "396", "19", 2, "МДФ эмаль"],
        ["Фасад", "716", "396", "19", 1, "МДФ эмаль"],  # bir xil -> soni qo'shiladi
        ["Фасад", "356", "596,5", "19", 1, "МДФ эмаль"],
        ["Ручка", "", "", "", 3, ""],  # o'lchamsiz — o'tkaziladi
        ["Итого", "1788", "1388", "", 4, ""],  # jami — o'tkaziladi
    ]
    fparts, fskipped = ps.parse_rows(fasad_rows)
    assert [(p["block"], p["position"], p["quantity"], p["width"]) for p in fparts] == [(0, 1, 3, 396.0), (0, 2, 1, 596.5)], fparts
    assert fskipped == 2, fskipped
    assert ps.parse_rows(ps.read_table("FASAD_2644.xlsx", _xlsx(fasad_rows)))[0] == fparts
    # Kodli korpus fayli avvalgidek kod bo'yicha (o'lcham yo'li ishlamaydi)
    assert all(p["block"] > 0 for p in parts)
    try:
        ps.parse_rows([["Наименование", "Длина", "Кол-во"], ["Полка", "500", 1]])  # eni yo'q
        raise AssertionError("eni yo'q kodsiz jadval qabul qilindi")
    except ValueError:
        pass
    # Start-list bir nechta bo'lishi mumkin (vergul bilan): fasad seh tugagan uchala list (2026-12-11, foydalanuvchi)
    from services import trello_hold_service as holds
    fasad = SimpleNamespace(trello_start_list="malyarka sklad, laminox 100%,,eman 100%")
    korpus = SimpleNamespace(trello_start_list="raspilda tayyor")
    deps = [korpus, fasad]
    assert holds.match_start_list("Malyarka sklad", deps) is fasad
    assert holds.match_start_list("LAMINOX 100% TAYYOR", deps) is fasad
    assert holds.match_start_list("eman 100% tayyor", deps) is fasad
    assert holds.match_start_list("korpus raspilda tayyor 100% tayyor", deps) is korpus
    assert holds.match_start_list("Shpon va shkurka sehta", deps) is None
    assert holds.match_start_list("Malyarka sklad stop", deps) is None
    assert holds.match_start_list("", [SimpleNamespace(trello_start_list=",")]) is None  # bo'sh bo'lak hammaga mos kelmasin

    print("test_packing (sof): OK")


async def dispatch_checks():
    """Chat: ro'yxat fayli faqat kanal postida va admin/rahbarning shaxsiy chatida
    ushlanadi; ishchining fayli, oddiy matn va .b3d — avvalgidek catch-all'ga ketadi."""
    from aiogram import Bot, Dispatcher
    from aiogram.types import Update

    from handlers.common import packing_list, start

    roles = {1: Role.ADMIN, 2: Role.WORKER}
    handled = []

    class Repo:
        def __init__(self, _s):
            pass

        async def get_by_telegram_id(self, tg_id):
            role = roles.get(tg_id)
            return SimpleNamespace(id=tg_id, role=role, is_active=True) if role else None

    class Session:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

    async def fake_handle(message, bot, *, quiet_unknown):
        handled.append((message.chat.type, message.document.file_name, quiet_unknown))
        return "ok"

    class RecBot(Bot):
        async def __call__(self, method, request_timeout=None):
            handled.append(("api", type(method).__name__))
            return True

    saved = (packing_list.async_session, packing_list.EmployeeRepository, packing_list.handle_list_file,
             start.async_session, start.EmployeeRepository)
    packing_list.async_session = start.async_session = lambda: Session()
    packing_list.EmployeeRepository = start.EmployeeRepository = Repo
    packing_list.handle_list_file = fake_handle
    saved_channels = packing_list.settings.packing_channel_ids
    packing_list.settings.packing_channel_ids = "-100"
    try:
        dp = Dispatcher()
        dp.include_router(packing_list.router)
        dp.include_router(start.router)
        dp.include_router(start.fallback_router)
        bot = RecBot("42:TEST")

        def update(uid, kind, chat_type, chat_id=-100, **message):
            body = {"message_id": uid, "date": 0, "chat": {"id": chat_id if chat_type in ("channel", "supergroup") else uid,
                                                          "type": chat_type}, **message}
            if chat_type != "channel":
                body["from"] = {"id": uid, "is_bot": False, "first_name": "x"}
            return Update.model_validate({"update_id": uid, kind: body})

        doc = lambda name: {"document": {"file_id": "f", "file_unique_id": "u", "file_name": name}}
        await dp.feed_update(bot, update(1, "message", "private", **doc("AA2239.xlsx")))     # admin -> ro'yxat
        await dp.feed_update(bot, update(2, "message", "private", **doc("AA2239.xlsx")))     # ishchi -> catch-all
        await dp.feed_update(bot, update(3, "channel_post", "channel", **doc("AA2239.xlsx")))  # kanal -> ro'yxat
        await dp.feed_update(bot, update(4, "channel_post", "channel", **doc("AA2239.b3d")))   # .b3d -> hech narsa
        await dp.feed_update(bot, update(5, "channel_post", "channel", chat_id=-200, **doc("AA2239.xlsx")))  # begona kanal -> jim
        await dp.feed_update(bot, update(1, "message", "private", text="salom"))             # matn -> catch-all
        await dp.feed_update(bot, update(6, "message", "supergroup", chat_id=-100, **doc("FASAD_2644.xlsx")))  # guruh -> ro'yxat
        await dp.feed_update(bot, update(7, "message", "supergroup", chat_id=-300, **doc("FASAD_2644.xlsx")))  # begona guruh -> jim
        lists = [h for h in handled if h[0] != "api"]
        assert lists == [("private", "AA2239.xlsx", False), ("channel", "AA2239.xlsx", True),
                         ("supergroup", "FASAD_2644.xlsx", True)], handled
        # Kanal/guruhga bot hech narsa yozmaydi (foydalanuvchi, 2026-12-11) — faqat shaxsiy javob + 2 catch-all
        assert sum(1 for h in handled if h == ("api", "SendMessage")) == 3, handled
    finally:
        (packing_list.async_session, packing_list.EmployeeRepository, packing_list.handle_list_file,
         start.async_session, start.EmployeeRepository) = saved
        packing_list.settings.packing_channel_ids = saved_channels
    print("test_packing (chat): OK")


class FakeBot:
    def __init__(self):
        self.sent = []
        self.edited = []  # (chat, message_id, matn, tugma qoldimi)
        self.copied = []

    def _msg(self):
        from types import SimpleNamespace
        return SimpleNamespace(message_id=len(self.sent) + 500)

    async def send_message(self, chat_id, text, reply_markup=None, **kw):
        self.sent.append((chat_id, text))
        return self._msg()

    async def send_video_note(self, chat_id, video_note, **kw):
        self.sent.append((chat_id, "VIDEOXABAR " + video_note))
        return self._msg()

    async def send_video(self, chat_id, video, caption=None, **kw):
        self.sent.append((chat_id, "VIDEO " + video + " " + (caption or "")))
        return self._msg()

    async def edit_message_caption(self, *, chat_id, message_id, caption, reply_markup=None, **kw):
        self.edited.append((chat_id, message_id, caption, reply_markup is not None))

    async def edit_message_text(self, text, *, chat_id, message_id, reply_markup=None, **kw):
        self.edited.append((chat_id, message_id, text, reply_markup is not None))

    async def copy_message(self, chat_id, from_chat_id, message_id, **kw):
        self.copied.append((chat_id, from_chat_id, message_id))




async def flow_checks():
    from sqlalchemy import select, text

    from core.database import async_session
    from db.models import (AppSetting, Department, Employee, KpiLog, PackingOrder, PackingScan, PenaltyRule, Task,
                           TaskAssignment)
    from services import settings_service
    from utils.enums import Role, TaskStatus

    async with async_session() as s:
        await s.execute(text(
            "TRUNCATE packing_scans, packing_parts, packing_orders, kpi_logs, task_assignments, stop_logs, tasks, "
            "brigades, employees, departments, penalty_rules, app_settings RESTART IDENTITY CASCADE"))
        s.add(AppSetting(reminder_schedule=[], default_penalty_multiplier=1.0, brigade_share_ratio=0.3,
                         balls_per_day_shift=5, plus_ball_per_day=1, plus_ball_max_days=3, report_time="20:00",
                         lead_follow_up_threshold_days=3, sales_board_lists={}, daily_quota_points_per_worker=0,
                         deadline_warning_hours=4, overdue_repeat_hours=12, penalize_all_assignees=True))
        for lo, hi, score in [(0, 24, -1), (24, 48, -1), (48, 72, -3), (72, 96, -3), (96, None, -5)]:
            s.add(PenaltyRule(min_hours_late=lo, max_hours_late=hi, score=score))
        dept = Department(name="Korpus upakovka", module="fasad_sex", default_sla_hours=24,
                          trello_start_list="raspilda tayyor")
        s.add(dept)
        await s.flush()
        rinat = Employee(full_name="Ruziev Rinat", phone_number="+998900000001", role=Role.WORKER,
                         department_id=dept.id, telegram_id=1001, is_active=True)
        adham = Employee(full_name="Adham", phone_number="+998900000002", role=Role.WORKER,
                         department_id=dept.id, telegram_id=1002, is_active=True)
        boss = Employee(full_name="Rahbar", phone_number="+998900000003", role=Role.SUPERVISOR,
                        department_id=None, telegram_id=1003, is_active=True)
        s.add_all([rinat, adham, boss])
        await s.commit()
    bot = FakeBot()
    moved = []  # haqiqiy Trello'ga bormasin: kartani ko'chirish — soxta, chaqirilganini tekshiramiz

    async def fake_move(order):
        moved.append(order.id)
        return "moved"
    ps._move_card_done = fake_move

    # 1) Ro'yxat tashlandi
    parts, skipped = ps.parse_rows(BAZIS_ROWS)
    res = await ps.save_list(bot, "2239", "AA2239.xlsx", parts, skipped)
    assert (res.status, res.kinds, res.pieces, res.skipped) == ("created", 3, 7, 2), res

    # 2) Karta "raspildan chiqdi" — 30 soat oldin (muddat 24 soat -> hozir ~6 soat kech)
    arrived = datetime.now(timezone.utc) - timedelta(hours=30)
    task_id = await ps.card_arrived(bot, card_id="card1", card_name="2239 Бахриддин ака", at=arrived, department=dept)
    assert task_id is not None
    async with async_session() as s:
        task = await s.get(Task, task_id)
        assert task.deadline == arrived + timedelta(hours=24) and task.status == TaskStatus.ACTIVE
        assigned = set(await s.scalars(select(TaskAssignment.employee_id).where(TaskAssignment.task_id == task_id)))
        assert assigned == {rinat.id, adham.id}, assigned
    chats = {c for c, _ in bot.sent}
    assert {1001, 1002, 1003} <= chats and any("7 dona" in t for _, t in bot.sent), bot.sent
    # takror o'tish — ikkinchi hold yo'q
    assert await ps.card_arrived(bot, card_id="card1", card_name="2239 Бахриддин ака", at=arrived,
                                 department=dept) is None

    async with async_session() as s:
        order = (await s.execute(select(PackingOrder))).scalar_one()
    oid = order.id
    assert order.task_id == task_id and order.arrived_at == arrived and order.trello_card_id == "card1"

    # 3) Skaner: noto'g'ri holatlar hech narsani belgilamaydi
    assert (await ps.scan(bot, oid, rinat.id, "salom")).result == "unknown_code"
    other = await ps.scan(bot, oid, rinat.id, "AA2240_07.005")
    assert other.result == "other_order" and other.order == "2240"
    assert (await ps.scan(bot, oid, rinat.id, "AA2239_09.001")).result == "not_in_list"
    ok = await ps.scan(bot, oid, rinat.id, "AA2239_07.005")
    assert ok.result == "ok" and ok.part["code"] == "07-05" and ok.progress == {"total": 7, "done": 1}, ok
    assert (await ps.scan(bot, oid, rinat.id, "AA2239_07.005")).result == "ok"
    full = await ps.scan(bot, oid, rinat.id, "AA2239_07.005")
    assert full.result == "all_scanned" and full.progress["done"] == 2, full

    # 4) Ro'yxat qayta tashlandi: 07-05 soni 1 ga kamaydi (oxirgi skaner o'chadi), 01-01 chiqdi, 02-01 qo'shildi
    new_rows = [r for r in BAZIS_ROWS if not (r and r[0] == "01-01")]
    new_rows = [(["07-05", "Дно яшик", "560", "450", "16", 1, "ЛДСП"] if r and r[0] == "07-05" else r) for r in new_rows]
    new_rows.append(["02-01", "Полка", "500", "300", "16", 1, "ЛДСП"])
    parts2, _ = ps.parse_rows(new_rows)
    res2 = await ps.save_list(bot, "2239", "AA2239_v2.xlsx", parts2)
    assert (res2.status, res2.pieces, res2.removed, res2.packed_now) == ("updated", 6, 1, False), res2
    detail = await ps.order_detail(oid)
    by_code = {p["code"]: p for p in detail["parts"]}
    assert by_code["07-05"]["scanned"] == 1 and "01-01" not in by_code and by_code["02-01"]["quantity"] == 1
    assert detail["done"] == 1 and len(detail["scans"]) == 1

    # 5) Qo'lda belgilash + bekor qilish huquqi
    marked = await ps.mark(bot, oid, by_code["02-01"]["id"], adham.id)
    assert marked.result == "ok"
    detail = await ps.order_detail(oid)
    adham_scan = next(x for x in detail["scans"] if x["employee_id"] == adham.id)
    assert adham_scan["manual"] and detail["manual_count"] == 1
    assert await ps.undo_scan(adham_scan["id"], SimpleNamespace(id=rinat.id, role=Role.WORKER)) == "forbidden"
    assert await ps.undo_scan(adham_scan["id"], SimpleNamespace(id=boss.id, role=Role.SUPERVISOR)) == "ok"
    assert (await ps.order_detail(oid))["done"] == 1

    # 6) Qolganini Rinat skanerlaydi -> qadoqlandi, hold yopildi, ball faqat Rinatga (Adham skanerlamadi)
    bot.sent.clear()
    for code in ["AA2239_07.006"] * 3:
        assert (await ps.scan(bot, oid, rinat.id, code)).result == "ok"
    assert (await ps.mark(bot, oid, by_code["07-06"]["id"], rinat.id)).result == "ok"  # bittasi qo'lda
    # «Tayyor» (TZ 2026-12-12): belgilanmagan dona bor — qabul qilinmaydi
    assert await ps.finish(bot, oid, rinat.id) == "incomplete"
    last = await ps.scan(bot, oid, rinat.id, "AA2239_02.001")
    assert last.result == "ok" and last.progress == {"total": 6, "done": 6} and last.scan_id is not None, last
    assert (await ps.order_detail(oid))["packed_at"] is None and not bot.sent  # o'zi yopilmaydi
    assert await ps.finish(bot, oid, rinat.id) == "no_mode"  # korpus: avval blokli/razmerli
    assert await ps.set_mode(oid, "nimadir") == "bad_mode" and await ps.set_mode(oid, "block_qr") == "ok"
    # Qo'lda belgisi bor zakaz — faqat paket videosi bilan, hech narsa yozilmaydi
    assert await ps.finish(bot, oid, rinat.id) == "video_needed" and not bot.sent
    # Boshqa odam (Adham) ham shu zakazga video kutayotgan edi — zakaz yopilgach kutish o'chadi
    ps._video_wait[adham.id] = (oid, datetime.now(timezone.utc))
    # Karta 2 soatdan beri stop listida — pauzada yopilgan upakovka holdi stop vaqti uchun jarima olmasin (2026-12-12 audit)
    from services import trello_hold_service as holds
    await holds.pause_hold(task_id, at=datetime.now(timezone.utc) - timedelta(hours=2))
    assert await ps.finish(bot, oid, rinat.id, video=("video", "V0")) == "ok"
    # Paket videosi rahbarga tugmalar bilan (2026-12-15): birinchi bosgan hal qiladi, hamma xabarda kim hal qilgani
    from handlers.common import packing_review as review_h
    async with async_session() as s:
        review = (await s.get(PackingOrder, oid)).video_review
    assert review["decision"] is None and [m[0] for m in review["msgs"]] == [1003] and review["msgs"][0][2] == "caption", review
    assert rinat.id in review["workers"], review
    answers = []

    async def answer(text=None, **kw):
        answers.append(text)
    cb = lambda data, tg: SimpleNamespace(data=data, from_user=SimpleNamespace(id=tg), answer=answer)
    await review_h.on_review(cb(f"pkv:ok:{oid}", 1001), bot)  # ishchi — video unga yuborilmagan
    assert answers[-1] == "Bu tugma siz uchun emas.", answers
    await review_h.on_review(cb(f"pkv:ok:{oid}", 1003), bot)
    assert answers[-1] == "Tasdiqlandi", answers
    assert bot.edited and bot.edited[-1][0] == 1003 and "✅ Tasdiqladi:" in bot.edited[-1][2], bot.edited
    assert 'tg://user?id=1003' in bot.edited[-1][2] and not bot.edited[-1][3], bot.edited  # ism — havola, tugma yo'q
    assert any(c == 1001 and "tasdiqlandi" in t for c, t in bot.sent), bot.sent
    await review_h.on_review(cb(f"pkv:no:{oid}", 1003), bot)  # qayta bosish — allaqachon hal qilingan
    assert "allaqachon tasdiqlagan" in answers[-1], answers
    assert ps.pending_video(adham.id) is None
    assert await ps.finish(bot, oid, rinat.id) == "packed"
    assert moved == [oid], moved  # bir marta, «packed» qayta ko'chirmaydi
    # Brigadir bahosi: bitta, ikkinchisi «already»; web tuzatadi (replace); oylik hisobot JSON'ga sig'adi
    import json
    from services import packing_money as pm
    assert await ps.rate(oid, "zo'r", boss.id) == ("bad_rating", 0)
    assert await ps.rate(oid, "bonus", boss.id) == ("ok", 500)
    assert await ps.rate(oid, "bad", boss.id) == ("already", 500)
    assert await ps.rate(oid, "bad", None, replace=True) == ("ok", -500)
    assert await ps.rating_targets("2239") == []  # baholangan — qayta so'ralmaydi
    rep = await ps.report(pm.balance_month(datetime.now(timezone.utc)))
    json.dumps(rep)
    me = next(p for p in rep["people"] if p["employee_id"] == rinat.id)
    assert me["rating"] == -500 and me["packing"] == rep["records"][0]["amount"] and me["total"] == me["packing"] - 500, rep
    json.dumps(await ps.order_detail(oid))
    assert any(c == 1003 and "keyingi listga" in t for c, t in bot.sent), bot.sent
    async with async_session() as s:  # pul — faqat belgilagan Rinatga (Adhamning belgisi bekor qilingan)
        from db.models import PackingRecord
        recs = (await s.scalars(select(PackingRecord).where(PackingRecord.order_id == oid))).all()
        assert [(r.employee_id, r.pieces, r.corpus_mode) for r in recs] == [(rinat.id, 6, "block_qr")], recs
    async with async_session() as s:
        task = await s.get(Task, task_id)
        assert task.status == TaskStatus.COMPLETED, task.status
        assert task.stopped_seconds_total >= 7190, task.stopped_seconds_total  # pauza muddatga qo'shildi
        assigned = set(await s.scalars(select(TaskAssignment.employee_id).where(TaskAssignment.task_id == task_id)))
        assert assigned == {rinat.id}, assigned
        logs = (await s.scalars(select(KpiLog))).all()
        assert [log.employee_id for log in logs] == [rinat.id] and logs[0].score < 0, [(l.employee_id, l.score) for l in logs]
        assert (await s.get(PackingOrder, oid)).packed_at is not None
    assert any(c == 1001 and "Qadoqlandi" in t for c, t in bot.sent), bot.sent
    assert any(c == 1003 and "Bosqich yakunlandi" in t for c, t in bot.sent), bot.sent
    # Paket videosi rahbarga (hold bo'lsa ham), izohida qo'lda belgilar soni; ishchiga — faqat matn
    assert any(c == 1003 and t.startswith("VIDEO V0 ✅ Qadoqlandi") and "Qo'lda belgilangan: 1 dona" in t
               for c, t in bot.sent), bot.sent
    assert not any(c == 1001 and t.startswith("VIDEO") for c, t in bot.sent), bot.sent

    # 7) Qadoqlangandan keyin: skaner, ro'yxat, kartaning qaytishi — hech narsa o'zgarmaydi
    assert (await ps.scan(bot, oid, rinat.id, "AA2239_07.006")).result == "packed"
    assert (await ps.save_list(bot, "2239", "AA2239_v3.xlsx", parts2)).status == "packed"
    assert await ps.card_arrived(bot, card_id="card1", card_name="2239 Бахриддин ака", at=arrived,
                                 department=dept) is None
    fresh = await ps.order_detail(oid)
    assert fresh["done"] == fresh["total"] == 6 and fresh["packed_at"] is not None
    assert await ps.undo_scan(fresh["scans"][0]["id"], SimpleNamespace(id=rinat.id, role=Role.WORKER)) == "packed"
    assert await ps.list_orders("open") == [] and [o["order_number"] for o in await ps.list_orders("packed")] == ["2239"]

    # 8) Karta ro'yxatsiz keldi -> ogohlantirish; ro'yxat kelgach hamma skanerlansa — ballsiz emas, hold bilan
    bot.sent.clear()
    t2 = await ps.card_arrived(bot, card_id="card2", card_name="2300 Test", at=datetime.now(timezone.utc), department=dept)
    assert t2 is not None and any("hali tashlanmagan" in t for _, t in bot.sent), bot.sent
    # 9) Ikki upakovkachi oxirgi donalarni BIR VAQTDA skanerlaydi -> zakaz bir marta yopiladi.
    #    10 daqiqadan tez qadoqlandi -> hold ballsiz yopiladi (HOLD_GRACE).
    await ps.save_list(bot, "2300", "AA2300.xlsx", [{"block": 1, "position": 1, "name": "Полка", "length": None,
                                                    "width": None, "thickness": None, "material": None,
                                                    "quantity": 2}])
    async with async_session() as s:
        oid2 = (await s.execute(select(PackingOrder.id).where(PackingOrder.order_number == "2300"))).scalar_one()
    both = await asyncio.gather(ps.scan(bot, oid2, rinat.id, "AA2300_01.001"),
                                ps.scan(bot, oid2, adham.id, "AA2300_01.001"))
    assert [r.result for r in both] == ["ok", "ok"], both
    assert await ps.set_mode(oid2, "sized") == "ok"
    # Faqat QR bilan skanerlangan zakaz ham video so'raydi (2026-12-15, foydalanuvchi: "bunda ham video so'ralsin")
    assert await ps.finish(bot, oid2, rinat.id) == "video_needed"
    # Ikkalasi bir vaqtda «Tayyor» (video bilan) -> bir marta yopiladi; pul ikkiga bo'linadi
    finished = await asyncio.gather(ps.finish(bot, oid2, rinat.id, video=("video", "V1")),
                                    ps.finish(bot, oid2, adham.id, video=("video_note", "V2")))
    assert sorted(finished) == ["ok", "packed"], finished
    # Rad etish: sabab so'raladi, sabab (ovozli xabar) kelgach — qaror + hamma xabarda «Rad etdi», sabab ishchilarga
    await review_h.on_review(cb(f"pkv:no:{oid2}", 1003), bot)
    assert boss.id in review_h._reason_wait and "Nima sababdan" in bot.sent[-1][1], bot.sent[-1]
    async with async_session() as s:
        assert (await s.get(PackingOrder, oid2)).video_review["decision"] is None  # sababsiz qaror yozilmaydi
    replies = []

    async def reply_answer(text, **kw):
        replies.append(text)
    voice = SimpleNamespace(text=None, voice=object(), video_note=None, video=None, audio=None,
                            from_user=SimpleNamespace(id=1003), chat=SimpleNamespace(id=1003), message_id=77,
                            reply_to_message=None, answer=reply_answer)
    await review_h.on_reason(voice, bot)
    assert replies == ["Sabab ishchiga yuborildi."], replies
    assert sorted(c for c, _, _ in bot.copied) == [1001, 1002] and all(m == 77 for _, _, m in bot.copied), bot.copied
    assert "❌ Rad etdi:" in bot.edited[-1][2] and boss.id not in review_h._reason_wait, bot.edited
    from db.models import PackingRecord
    async with async_session() as s:
        o2 = await s.get(PackingOrder, oid2)
        r2 = o2.video_review
        assert o2.packed_at is None, "rad etilgan zakaz qayta ochilmadi"
        assert not (await s.scalars(select(PackingRecord).where(PackingRecord.order_id == oid2))).all(), "pul o'chmadi"
    assert r2["decision"] == "no" and r2["by"] == boss.id and r2["rejections"] == 1, r2
    assert any(c in (1001, 1002) and "qayta ochildi" in t for c, t in bot.sent), bot.sent
    # Qayta o'raldi: «Tayyor» yana video so'raydi, yangi video — pul yozilmaydi (tasdiq kutadi)
    assert await ps.finish(bot, oid2, rinat.id) == "video_needed"
    assert await ps.finish(bot, oid2, rinat.id, video=("video", "V3")) == "ok"
    async with async_session() as s:
        o2 = await s.get(PackingOrder, oid2)
        assert o2.packed_at is not None and o2.video_review["decision"] is None and o2.video_review["rejections"] == 1
        assert not (await s.scalars(select(PackingRecord).where(PackingRecord.order_id == oid2))).all()
    await review_h.on_review(cb(f"pkv:ok:{oid2}", 1003), bot)
    async with async_session() as s:
        recs2 = (await s.scalars(select(PackingRecord).where(PackingRecord.order_id == oid2))).all()
    assert sorted(r.employee_id for r in recs2) == sorted([rinat.id, adham.id]), recs2  # tasdiq bilan pul yozildi
    async with async_session() as s:
        task2 = await s.get(Task, t2)
        assert task2.status == TaskStatus.COMPLETED
        assert (await s.scalar(select(PackingScan.id).limit(1))) is not None
        logs = (await s.scalars(select(KpiLog))).all()
        assert len(logs) == 1, "tez qadoqlangan zakazga ball yozildi"

    # 10) Korpus va fasad bitta raqamda alohida (2026-12-09): fasad ro'yxati korpusni almashtirmaydi,
    #     kodsiz fasad detaliga QR yo'q (00 bloki ham), qo'lda belgilanadi; fasad bo'limiga kelgan karta — fasad zakazi.
    fasad_dept = Department(name="Fasad seh", module="fasad_sex", default_sla_hours=24, trello_start_list="malyarka")
    async with async_session() as s:
        s.add(fasad_dept)
        await s.commit()
    fp = [{"block": 0, "position": 1, "name": "Фасад", "length": 716.0, "width": 396.0, "thickness": 19.0,
           "material": "МДФ", "quantity": 2}]
    fres = await ps.save_list(bot, "2300", "FASAD_2300.xlsx", fp, kind="fasad")
    assert (fres.status, fres.kind, fres.pieces) == ("created", "fasad", 2), fres
    async with async_session() as s:
        rows = (await s.execute(select(PackingOrder.kind, PackingOrder.packed_at.isnot(None))
                                .where(PackingOrder.order_number == "2300").order_by(PackingOrder.kind))).all()
    assert rows == [("fasad", False), ("korpus", True)], rows
    fid = next(o["id"] for o in await ps.list_orders("open", "fasad"))
    assert await ps.list_orders("open", "korpus") == []
    assert await ps.order_kind(fid) == "fasad"
    fdetail = await ps.order_detail(fid)
    assert fdetail["kind"] == "fasad" and fdetail["parts"][0]["code"] == "№1" and not fdetail["parts"][0]["qr"]
    assert (await ps.scan(bot, fid, rinat.id, "AA2300_00.001")).result == "not_in_list"
    # «malyarka qurishda» (2026-12-21): faqat ogohlantirish — fasad upakovkachisiga, muddat/hold ochilmaydi
    assert ps.is_drying_list("malyarka qurishda turgan zakazlar") and not ps.is_drying_list("Malyarka sklad oralgan fasadlar 24 soat")
    async with async_session() as s:
        fpacker = Employee(full_name="Fasad Packer", phone_number="+998900000009", role=Role.WORKER,
                           department_id=fasad_dept.id, telegram_id=1009, is_active=True)
        s.add(fpacker)
        await s.commit()
    bot.sent.clear()
    assert await ps.card_drying(bot, card_name="FASAD 2300 Test") == [fpacker.id]
    assert [(c, t.split("\n")[0]) for c, t in bot.sent] == [(1009, "🎨 Tez orada fasad upakovkaga keladi: «FASAD 2300 Test»")], bot.sent
    assert "2 dona" in bot.sent[0][1]
    assert await ps.card_drying(bot, card_name="2300 Test korpus") == []  # korpus kartasi — yo'q
    async with async_session() as s:
        o = await s.get(PackingOrder, fid)
        assert o.task_id is None and o.arrived_at is None  # muddat boshlanmadi
        o.assignee_ids = [rinat.id]
        await s.commit()
    bot.sent.clear()
    assert await ps.card_drying(bot, card_name="FASAD 2300 Test") == [rinat.id]  # topshirilgan — faqat o'ziga
    assert [c for c, _ in bot.sent] == [1001], bot.sent
    async with async_session() as s:
        (await s.get(PackingOrder, fid)).assignee_ids = []
        await s.commit()
    t3 = await ps.card_arrived(bot, card_id="card3", card_name="FASAD 2300 Test", at=datetime.now(timezone.utc),
                               department=fasad_dept)
    assert t3 is not None
    async with async_session() as s:
        assert (await s.get(PackingOrder, fid)).task_id == t3
    assert any("Fasad upakovkaga keldi" in t for _, t in bot.sent), bot.sent
    assert (await ps.mark(bot, fid, fdetail["parts"][0]["id"], rinat.id)).result == "ok"
    # Kodsiz ro'yxat qayta tashlandi, tepaga yangi detal qo'shildi: belgi o'z detalida qoladi (2026-12-12 audit)
    extra = {"block": 0, "position": 1, "name": "Карниз", "length": 2000.0, "width": 80.0, "thickness": 19.0,
             "material": "МДФ", "quantity": 1}
    await ps.save_list(bot, "2300", "FASAD_2300_v2.xlsx", [extra, {**fp[0], "position": 2}], kind="fasad")
    by_name = {p["name"]: p for p in (await ps.order_detail(fid))["parts"]}
    assert by_name["Фасад"]["scanned"] == 1 and by_name["Карниз"]["scanned"] == 0, by_name
    assert by_name["Фасад"]["id"] == fdetail["parts"][0]["id"]
    await ps.save_list(bot, "2300", "FASAD_2300_v3.xlsx", fp, kind="fasad")  # qaytadan asl ro'yxat
    fdetail = await ps.order_detail(fid)
    assert [(p["name"], p["scanned"], p["code"]) for p in fdetail["parts"]] == [("Фасад", 1, "№1")], fdetail["parts"]
    # Fasad «100% o'raldi» ham — qo'lda belgilangan, faqat video (2026-12-12)
    fpart = fdetail["parts"][0]["id"]
    assert (await ps.mark(bot, fid, fpart, rinat.id)).result == "ok"
    assert await ps.finish(bot, fid, rinat.id) == "video_needed"
    assert (await ps.order_detail(fid))["packed_at"] is None
    # Mini App so'radi -> bot chatda kutadi; video kelganda zakaz yopiladi, video rahbarga boradi
    from handlers.common import packing_video
    bot.sent.clear()
    assert not ps.waiting_video()
    await ps.request_video(bot, rinat, fid)
    assert ps.pending_video(rinat.id) == fid
    assert any(c == rinat.telegram_id and "videoxabar" in t for c, t in bot.sent), bot.sent

    def msg(**kw):
        base = dict(text=None, video=None, video_note=None, reply_to_message=None, forward_origin=None,
                    from_user=SimpleNamespace(id=rinat.telegram_id), answers=[])

        async def answer(text, **_):
            base["answers"].append(text)
        base.update(kw)
        return SimpleNamespace(**base, answer=answer)

    for bad in (msg(text="mana"), msg(photo=[1])):  # matn, rasm — qabul qilinmaydi
        await packing_video.on_private_message(bad, bot)
        assert bad.answers == [packing_video.ONLY_VIDEO], bad.answers
    fwd = msg(video_note=SimpleNamespace(file_id="eski"), forward_origin=object())
    await packing_video.on_private_message(fwd, bot)
    assert fwd.answers == [packing_video.FORWARDED]
    for skip in (msg(text="/start"), msg(text="javob", reply_to_message=object())):
        try:
            await packing_video.on_private_message(skip, bot)
            raise AssertionError("o'tkazilishi kerak edi")
        except packing_video.SkipHandler:
            pass
    assert (await ps.order_detail(fid))["packed_at"] is None and ps.pending_video(rinat.id)
    bot.sent.clear()
    ok = msg(video_note=SimpleNamespace(file_id="VN1"))
    await packing_video.on_private_message(ok, bot)
    assert ok.answers == ["✅ Video qabul qilindi — zakaz qadoqlandi."], ok.answers
    assert ps.pending_video(rinat.id) is None and not ps.waiting_video()
    fdone = await ps.order_detail(fid)
    assert fdone["packed_at"] is not None and fdone["manual_count"] == 2
    assert any(c == 1003 and t == "VIDEOXABAR VN1" for c, t in bot.sent), bot.sent
    assert any(c == 1003 and t.startswith("✅ Qadoqlandi") for c, t in bot.sent), bot.sent
    # Kutilmayotgan odamning videosi — boshqa routerlarga o'tadi (Vazifa uni olishi mumkin)
    try:
        await packing_video.on_private_message(msg(video=SimpleNamespace(file_id="V2")), bot)
        raise AssertionError("o'tkazilishi kerak edi")
    except packing_video.SkipHandler:
        pass
    print("test_packing (oqim): OK")


if __name__ == "__main__":
    pure_checks()
    asyncio.run(dispatch_checks())
    if TEST_DB:
        asyncio.run(flow_checks())
    else:
        print("test_packing: oqim o'tkazildi (TEST_DATABASE_URL yo'q)")
