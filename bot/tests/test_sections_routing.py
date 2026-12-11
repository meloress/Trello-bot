"""Birlashgan bot (2026-12-11): shaxsiy chatdagi xabar kimga tegishli — Trello, Checklist yoki Vazifa.

Haqiqiy `main.build_dispatcher()` (production bilan aynan bir xil router tartibi) + `main.start_sections()`,
to'liq Trello sxemasi (alembic upgrade head) va soxta Telegram. Tekshiriladi:
ro'yxatdan o'tish (/start va /start'siz kontakt) bo'limlar a'zoligini yozadi; savoli ochiq ishchining
matni — javob, savoli yo'qniki — Trello'ning "Mini App" javobi; vazifa bera oladigan odam savolga javob
qilmay yozsa — "javobmi yoki vazifami?"; Vazifa qadami kutilayotganda matn Checklist'ga ketmaydi;
raqamsiz hujjat upakovkaga emas, vazifaga; /ball bitta; 21:00 da hech ochmaganga jarima yo'q.

    set TEST_MERGED_DATABASE_URL=postgresql://postgres:@127.0.0.1:PORT/vz_test_merged
    python tests/test_sections_routing.py

Baza HAR SAFAR noldan quriladi (public sxema o'chiriladi) — faqat localhost'dagi `vz_test*` baza.
O'zgaruvchi berilmasa — SKIP.
"""

import asyncio
import os
import subprocess
import sys
from datetime import date, datetime
from pathlib import Path
from urllib.parse import urlparse

URL = os.environ.get("TEST_MERGED_DATABASE_URL", "")
if not URL:
    print("test_sections_routing: SKIP (TEST_MERGED_DATABASE_URL yo'q)")
    sys.exit(0)
_u = urlparse(URL)
assert _u.hostname in ("127.0.0.1", "localhost") and _u.path.lstrip("/").startswith("vz_test"), \
    "faqat localhost'dagi vz_test* baza!"
BOT_DIR = Path(__file__).resolve().parent.parent
os.environ.update(DATABASE_URL=URL, BOT_TOKEN="123456:TEST", TRELLO_API_KEY="x", TRELLO_TOKEN="x",
                  MINIAPP_BASE_URL="https://bot.example")
sys.path.insert(0, str(BOT_DIR))

import asyncpg  # noqa: E402


async def _fresh_schema() -> None:
    conn = await asyncpg.connect(URL)
    await conn.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public;")
    await conn.close()


asyncio.run(_fresh_schema())
subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=BOT_DIR, check=True,
               capture_output=True)

from aiogram import Bot  # noqa: E402
from aiogram.client.session.base import BaseSession  # noqa: E402
from aiogram.types import CallbackQuery, Chat, Contact, Document, Message, PhotoSize, Update, User  # noqa: E402

from utils import sections  # noqa: E402

sections.CHECKLIST_ENABLED = sections.VAZIFA_ENABLED = True
import main  # noqa: E402
from checklist import handlers as cl_handlers, jobs as cl_jobs  # noqa: E402
from vazifa import jobs as vz_jobs  # noqa: E402

DAY = date(2026, 12, 10)
cl_handlers.open_day = lambda now=None: DAY  # savollar oynasi ochiq (soat 19:00 dan keyin)
cl_jobs.SEND_GAP = cl_jobs.PER_CHAT_GAP = vz_jobs.SEND_GAP = 0
BOT_ID = 123456


class FakeSession(BaseSession):
    def __init__(self):
        super().__init__()
        self.calls: list = []
        self.mid = 1000

    async def make_request(self, bot, method, timeout=None):
        self.calls.append(method)
        name = type(method).__name__
        if name.startswith("Send") or name == "EditMessageText":
            self.mid += 1
            return Message(message_id=self.mid, date=datetime.now(),
                           chat=Chat(id=getattr(method, "chat_id", 0) or 0, type="private"),
                           text=getattr(method, "text", None))
        return True

    async def stream_content(self, *a, **kw):
        yield b"x"

    async def close(self):
        pass

    def texts(self, chat_id) -> list[str]:
        return [m.text for m in self.calls if type(m).__name__ in ("SendMessage", "EditMessageText")
                and m.chat_id == chat_id]

    def last(self, chat_id):
        return [m for m in self.calls if type(m).__name__ == "SendMessage" and m.chat_id == chat_id][-1]


fs = FakeSession()
bot = Bot(token=f"{BOT_ID}:TEST", session=fs)
dp = main.build_dispatcher()
N = iter(range(1, 10 ** 6))


def _user(uid, is_bot=False):
    return User(id=uid, is_bot=is_bot, first_name=f"u{uid}")


def _message(uid, **kw) -> Message:
    return Message(message_id=next(N), date=datetime.now(), chat=Chat(id=uid, type="private"),
                   from_user=_user(uid), **kw)


async def send(uid, **kw) -> Message:
    m = _message(uid, **kw)
    await dp.feed_update(bot, Update(update_id=next(N), message=m))
    return m


async def press(uid, data, reply_to: Message | None = None) -> None:
    q = CallbackQuery(id=str(next(N)), from_user=_user(uid), chat_instance="ci", data=data,
                      message=Message(message_id=next(N), date=datetime.now(), chat=Chat(id=uid, type="private"),
                                      from_user=_user(BOT_ID, True), text="...", reply_to_message=reply_to))
    await dp.feed_update(bot, Update(update_id=next(N), callback_query=q))


async def sql(query, *args):
    conn = await asyncpg.connect(URL)
    try:
        return await conn.fetch(query, *args)
    finally:
        await conn.close()


async def scalar(query, *args):
    return (await sql(query, *args))[0][0]


async def main_test() -> None:
    await main.start_sections(bot, "testbot")
    commands = [c for c in fs.calls if type(c).__name__ == "SetMyCommands"]
    names = [b.command for b in commands[0].commands]
    assert names == ["start", "vazifalar", "ball", "bekor"], names
    assert [b.command for b in commands[1].commands] == ["ulash"]

    dept = await scalar("INSERT INTO departments (name, module) VALUES ('Kroychi', 'fasad_sex') RETURNING id")
    await sql("""INSERT INTO employees (id, telegram_id, full_name, phone_number, role, department_id, is_active)
                 VALUES (1, 100, 'Admin Adminov', '+998900000100', 'admin', NULL, true),
                        (2, 104, 'Ali Valiyev', '+998900000104', 'worker', $1, true),
                        (3, NULL, 'Yangi Xodim', '+998 90 111-22-33', 'worker', $1, true),
                        (4, 110, 'Ochmagan Odil', '+998900000110', 'worker', $1, true)""", dept)
    await sql("SELECT setval('employees_id_seq', 10)")
    for emp, texts in ((2, ["Bugun nima qildingiz?", "Ertaga reja?"]), (1, ["A1?", "A2?", "A3?"]), (4, ["O1?"])):
        for i, t in enumerate(texts):
            await sql("""INSERT INTO checklist_questions (employee_id, day, text, position, points, reader_ids, is_active,
                         created_at) VALUES ($1, $2, $3, $4, 0.5, $5, true, now())""",
                      emp, DAY, t, i, [1] if emp == 2 else [])

    # 1) Ro'yxatdan o'tmagan /start — telefon so'raladi (Trello)
    await send(999, text="/start")
    assert "ro'yxatdan o'tishingiz kerak" in fs.texts(999)[-1]
    # 2) /start'siz kontakt — ro'yxatdan o'tadi, bo'limlarga a'zo bo'ladi
    await send(107, contact=Contact(phone_number="+998901112233", first_name="Y", user_id=107))
    assert "Muvaffaqiyatli bog'landingiz" in fs.texts(107)[-1], fs.texts(107)
    assert await scalar("SELECT telegram_id FROM employees WHERE id = 3") == 107
    assert await scalar("SELECT count(*) FROM checklist_members WHERE employee_id = 3") == 1
    assert await scalar("SELECT count(*) FROM vazifa_members WHERE employee_id = 3") == 1
    # 3) Ishchi /start — salomlashuvda bo'limlar, a'zolik, kutilayotgan savollar uchun ▶️ Boshlash
    await send(104, text="/start")
    welcome = [t for t in fs.texts(104) if t.startswith("Xush kelibsiz")][-1]
    assert "/vazifalar" in welcome and "Checklist savollari" in welcome and "/ball" in welcome, welcome
    assert "Vazifa berish" not in welcome  # ishchi vazifa bermaydi
    assert "javob kutilayotgan savollaringiz bor" in fs.texts(104)[-1]
    assert await scalar("SELECT count(*) FROM checklist_members WHERE employee_id = 2") == 1
    # 4) Admin /start — vazifa berish izohi
    await send(100, text="/start")
    assert any("Vazifa berish" in t for t in fs.texts(100) if t.startswith("Xush kelibsiz"))

    # 5) Ishchi: savol oynasi yopiq — matn Trello'ning "Mini App" javobiga
    cl_handlers.open_day = lambda now=None: None
    await send(104, text="salom")
    assert fs.texts(104)[-1].startswith("📱 Barcha amallar Mini App ichida"), fs.texts(104)[-1]
    # 6) Admin: savol yo'q — matn vazifa taklifi
    await send(100, text="Stolni tuzatish kerak")
    assert fs.texts(100)[-1] == "Bundan vazifa yaratamizmi?", fs.texts(100)[-1]
    await send(100, text="/bekor")
    cl_handlers.open_day = lambda now=None: DAY

    # 7) Ishchi: savoli bor — birinchi matn savolni chaqiradi (javob emas), keyingilari javob
    await send(104, text="salom")
    q1 = fs.last(104)
    assert q1.text.startswith("Savol 1/2") and type(q1.reply_markup).__name__ == "ForceReply", q1.text
    await send(104, photo=[PhotoSize(file_id="p", file_unique_id="p", width=1, height=1)])
    assert fs.texts(104)[-1] == "Iltimos, javobni matn bilan yozing."
    await send(104, text="Kroy qildim")
    assert fs.texts(104)[-1].startswith("Savol 2/2"), fs.texts(104)[-1]
    assert any("Ali Valiyev</b> javob berdi" in t for t in fs.texts(100))  # o'quvchiga (admin)
    await send(104, text="Raspil")
    assert fs.texts(104)[-1].startswith("✅ Rahmat!"), fs.texts(104)[-1]
    assert await scalar("SELECT count(*) FROM checklist_answers WHERE employee_id = 2") == 2
    # 8) Javob bergandan keyin matn — yana Trello'niki
    await send(104, text="rahmat")
    assert fs.texts(104)[-1].startswith("📱 Barcha amallar Mini App ichida")

    # 9) Admin (vazifa bera oladi): savolga javob qilmay yozsa — so'raladi; "Checklist javobi" — saqlanadi
    await press(100, "cl:start")
    assert fs.texts(100)[-1].startswith("Savol 1/3")
    first = await send(100, text="A1 javobi")
    assert fs.texts(100)[-1] == "Bu checklist savoliga javobmi yoki yangi vazifami?"
    assert fs.last(100).reply_markup.inline_keyboard[0][0].callback_data == "cl:ans"
    await press(100, "cl:ans", reply_to=first)
    assert fs.texts(100)[-1].startswith("Savol 2/3"), fs.texts(100)[-1]
    # 10) Savolga javob qilib yozsa (ForceReply) — so'ralmaydi, to'g'ridan-to'g'ri javob
    question_msg = Message(message_id=next(N), date=datetime.now(), chat=Chat(id=100, type="private"),
                           from_user=_user(BOT_ID, True), text="Savol 2/3")
    await send(100, text="A2 javobi", reply_to_message=question_msg)
    assert fs.texts(100)[-1].startswith("Savol 3/3"), fs.texts(100)[-1]
    assert await scalar("SELECT count(*) FROM checklist_answers WHERE employee_id = 1") == 2
    # 11) "Yangi vazifa" — vazifa oqimi, javob saqlanmaydi
    third = await send(100, text="Oynani almashtirish")
    await press(100, "cl:vz", reply_to=third)
    assert fs.texts(100)[-1] == "Bundan vazifa yaratamizmi?", fs.texts(100)[-1]
    # 12) Vazifa qadami kutilayotganda matn Checklist'ga ketmaydi (savol 3 hali ochiq)
    await send(100, text="Yana bir ish")
    assert await scalar("SELECT count(*) FROM checklist_answers WHERE employee_id = 1") == 2
    assert fs.texts(100)[-1] == "Bundan vazifa yaratamizmi?"
    await send(100, text="/bekor")
    # 13) Raqamsiz Excel — upakovka ro'yxati emas, vazifa taklifi (admin — upakovka fayl yuboruvchisi ham)
    await send(100, document=Document(file_id="d", file_unique_id="d", file_name="hisobot.xlsx"))
    assert fs.texts(100)[-1] == "Bundan vazifa yaratamizmi?", fs.texts(100)[-1]
    await send(100, text="/bekor")

    # 14) /ball — bitta yig'ma, manbalar bo'yicha
    await sql("""INSERT INTO kpi_logs (employee_id, score, reason, created_at, updated_at) VALUES
                 (2, -1.5, 'Kroychi: muddatdan 36 soat kech', now(), now()),
                 (2, -0.5, 'Checklist: 1 ta savolga javob berilmadi', now(), now()),
                 (2, -1, 'Vazifa: #1 «x» — muddatdan 2 soat kech', now(), now())""")
    await send(104, text="/ball")
    ball = fs.texts(104)[-1]
    assert "Trello (muddat): -1,5" in ball and "Vazifa: -1" in ball and "Checklist: -0,5" in ball and "Jami: -3" in ball, ball
    # 15) /vazifalar — Vazifa bo'limi
    await send(104, text="/vazifalar")
    assert "Ochiq vazifalarim" in fs.texts(104)[-1]

    # 16) 21:00: savolga javob bermagan admin — jarima; hech ochmagan Odil — jarima yo'q
    await cl_jobs.close_day(bot, DAY)
    assert await scalar("SELECT count(*) FROM kpi_logs WHERE employee_id = 1 AND reason LIKE 'Checklist:%'") == 1
    assert await scalar("SELECT count(*) FROM kpi_logs WHERE employee_id = 4") == 0
    assert await scalar("SELECT count(*) FROM kpi_logs WHERE employee_id = 2 AND reason LIKE 'Checklist:%'") == 1  # faqat qo'lda qo'yilgani

    for s in (cl_jobs.SCHEDULER, vz_jobs.SCHEDULER):
        s.shutdown(wait=False)
    print("test_sections_routing: OK (16 ssenariy)")


asyncio.run(main_test())
