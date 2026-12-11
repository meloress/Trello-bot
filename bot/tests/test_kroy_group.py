"""Kroy guruhi (kodeks, 2026-12-09): xabardan zakaz raqamini olish + faqat shu guruh, catch-all guruhda jim.

    .venv/Scripts/python tests/test_kroy_group.py
"""

import asyncio
import sys
from pathlib import Path
from types import SimpleNamespace as NS

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from aiogram.dispatcher.event.bases import SkipHandler  # noqa: E402

from handlers.common import kroy_group  # noqa: E402
from handlers.common import start  # noqa: E402


def msg(text=None, caption=None, file_name=None, chat_id=-1001, title="Kroy guruhi"):
    return NS(text=text, caption=caption, document=NS(file_name=file_name) if file_name else None,
              chat=NS(id=chat_id, title=title, type="supergroup"), date="D", message_id=7)


n = kroy_group.numbers_in
assert n(msg("2645 Anvar aka Chilonzor kuxnya 14.10 - 10.12")) == ["2645"]  # sanalar son emas
assert n(msg(file_name="AA2645_Anvar.xlsx")) == ["2645"]
assert n(msg(caption="2645 va 2646, 2645 yana")) == ["2645", "2646"]  # takrorsiz, tartib bilan
assert n(msg("tel +998901234567, o'lcham 2,5 m, sana 14.10.2026")) == []
assert n(msg("razmer 2700 mm")) == ["2700"]  # son olinadi — ochiq zakaz emasligini record() tekshiradi
assert n(msg("0245-zakaz")) == ["245"]
assert n(msg()) == []

# record(): faqat ochiq order_topics raqami yoziladi, birinchisi qoladi (ON CONFLICT DO NOTHING)
calls = []


class Result(list):
    def all(self):
        return list(self)


class Session:
    def __init__(self):
        self.step = 0

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    async def scalars(self, stmt):
        self.step += 1
        calls.append(str(stmt))
        if self.step == 1:  # ochiq zakazlar
            return Result(["2645"])
        return Result(["2645"])  # insert ... returning

    async def commit(self):
        calls.append("commit")


saved = kroy_group.async_session
kroy_group.async_session = Session
try:
    assert asyncio.run(kroy_group.record(["2700", "2645"], "D", -1001, 7)) == ["2645"]
    assert "order_topics" in calls[0] and "finished_at IS NULL" in calls[0], calls[0]
    assert "kroy_posts" in calls[1] and "ON CONFLICT" in calls[1], calls[1]
    calls.clear()
    assert asyncio.run(kroy_group.record(["2700"], "D", -1001, 7)) == []  # ochiq emas — hech narsa yozilmaydi
    assert len(calls) == 1 and "commit" not in calls
    assert asyncio.run(kroy_group.record([], "D", -1001, 7)) == [] and len(calls) == 1
finally:
    kroy_group.async_session = saved

# handler xabarni yutmaydi (upakovka routeri ham ko'rsin) va xato bo'lsa ham SkipHandler
async def boom(*a):
    raise RuntimeError("db down")

saved = kroy_group.record
kroy_group.record = boom
try:
    try:
        asyncio.run(kroy_group.on_kroy_message(msg("2645")))
        raise AssertionError("SkipHandler kutilgan")
    except SkipHandler:
        pass
finally:
    kroy_group.record = saved

# filtrlar: faqat KROY_GROUP_CHAT_ID guruhi; sozlanmagan bo'lsa — faqat log
handlers = {h.callback.__name__: h for h in kroy_group.router.message.handlers}


def passes(name, m):
    return all(asyncio.run(f.call(m)) for f in handlers[name].filters)


kroy_group.settings.kroy_group_chat_id = -1001
assert passes("on_kroy_message", msg()) and not passes("on_kroy_message", msg(chat_id=-1002))
assert not passes("on_unconfigured", msg())
kroy_group.settings.kroy_group_chat_id = None
assert not passes("on_kroy_message", msg()) and passes("on_unconfigured", msg())
assert not passes("on_unconfigured", msg(title="Upakovka"))
private = msg(chat_id=5)
private.chat.type = "private"
assert not passes("on_kroy_message", private)

# kanal ham bo'ladi (2026-12-09, user: "fayllarni guruhdan emas kanaldan oladi") — kanal postlari
# `channel_post` bo'lib keladi, shuning uchun shu routerda alohida ro'yxatdan o'tgan bo'lishi shart
post = {h.callback.__name__: h for h in kroy_group.router.channel_post.handlers}
assert set(post) == {"on_kroy_message", "on_unconfigured"}, post
chan = msg(title="Kroy kanali")
chan.chat.type = "channel"


def post_passes(name, m):
    return all(asyncio.run(f.call(m)) for f in post[name].filters)


kroy_group.settings.kroy_group_chat_id = -1001
assert post_passes("on_kroy_message", chan) and not post_passes("on_unconfigured", chan)
kroy_group.settings.kroy_group_chat_id = None
assert post_passes("on_unconfigured", chan) and not post_passes("on_kroy_message", chan)

# haqiqiy dispatcher: kroy kanali posti yoziladi VA o'sha kanal upakovka kanali ham bo'lsa fayl ro'yxatga ham boradi
from aiogram import Bot, Dispatcher  # noqa: E402
from aiogram.types import Update  # noqa: E402

from handlers.common import packing_list  # noqa: E402

seen = []


class RecBot(Bot):
    async def __call__(self, method, request_timeout=None):
        return True


async def fake_record(numbers, posted_at, chat_id, message_id):
    seen.append(("kroy", tuple(numbers), chat_id))
    return numbers


async def fake_handle(message, bot, *, quiet_unknown):
    seen.append(("packing", message.document.file_name))
    return None


saved = (kroy_group.record, packing_list.handle_list_file, packing_list.settings.packing_channel_ids)
kroy_group.record, packing_list.handle_list_file = fake_record, fake_handle
kroy_group.settings.kroy_group_chat_id = -100
packing_list.settings.packing_channel_ids = "-100"
try:
    dp = Dispatcher()
    dp.include_router(kroy_group.router)
    dp.include_router(packing_list.router)
    upd = Update.model_validate({"update_id": 1, "channel_post": {
        "message_id": 9, "date": 0, "chat": {"id": -100, "type": "channel", "title": "Kroy"},
        "caption": "2645 Anvar aka", "document": {"file_id": "f", "file_unique_id": "u",
                                                  "file_name": "AA2645_Anvar.xlsx"}}})
    asyncio.run(dp.feed_update(RecBot("42:TEST"), upd))
    assert seen == [("kroy", ("2645",), -100), ("packing", "AA2645_Anvar.xlsx")], seen
finally:
    kroy_group.record, packing_list.handle_list_file, packing_list.settings.packing_channel_ids = saved
    kroy_group.settings.kroy_group_chat_id = None

# catch-all ("Mini App'ni oching") — faqat shaxsiy chatda; guruhda jim (2026-12-09)
catch = next(h for h in start.fallback_router.message.handlers if h.callback.__name__ == "on_any_other_message")
group_filters = [f for f in catch.filters if "StateFilter" not in repr(f.callback)]
assert group_filters and not all(asyncio.run(f.call(msg())) for f in group_filters)
assert all(asyncio.run(f.call(private)) for f in group_filters)

print("test_kroy_group: OK")
