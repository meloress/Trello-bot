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

# catch-all ("Mini App'ni oching") — faqat shaxsiy chatda; guruhda jim (2026-12-09)
catch = next(h for h in start.router.message.handlers if h.callback.__name__ == "on_any_other_message")
group_filters = [f for f in catch.filters if "StateFilter" not in repr(f.callback)]
assert group_filters and not all(asyncio.run(f.call(msg())) for f in group_filters)
assert all(asyncio.run(f.call(private)) for f in group_filters)

print("test_kroy_group: OK")
