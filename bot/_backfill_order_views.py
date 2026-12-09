"""order_topics.view'ni hozir to'ldirish (migration c5d1e8a3f2b7'dan keyin bir marta).

Job buni har ertalab o'zi yozadi; bu skript keyingi 09:00 ni kutmaslik uchun. Telegram'ga HECH NARSA
yubormaydi — faqat Trello tarixini o'qiydi va `order_view()["data"]`ni hisoblaydi (job bilan bir xil yo'l).

    .venv/Scripts/python _backfill_order_views.py OUT.json            # faqat hisoblaydi, faylga yozadi
    .venv/Scripts/python _backfill_order_views.py OUT.json --write    # + order_topics.view'ga yozadi
"""
import asyncio
import json
import sys
from datetime import datetime, timezone

from sqlalchemy import text

from core.database import async_session
from jobs import nazorat_trello_watch_job
from jobs.order_topics_job import _history, _kroy_posts, _penalty, _staff, _trello
from services import order_template
from utils.enums import Role


async def main(out_path: str, write: bool) -> None:
    now = datetime.now(timezone.utc)
    async with _trello() as trello:
        board_id = await nazorat_trello_watch_job._resolve_board_id(trello)
        cards = await trello._request("GET", f"/boards/{board_id}/cards/all", params={"fields": "name,labels,idList,closed"})
        cards_by_id = {c["id"]: c for c in cards if not c.get("closed")}
        async with async_session() as session:  # oddiy SQL — dry rejim migratsiyadan oldin ham ishlaydi
            rows = (await session.execute(text(
                "SELECT id, card_id, order_number, thread_id FROM order_topics WHERE finished_at IS NULL"))).all()
        by_number = {}
        for card in cards_by_id.values():
            by_number.setdefault(order_template.order_number(card["name"]), []).append(card["id"])
        groups = {}
        for row in rows:
            card = cards_by_id.get(row.card_id)
            if card is None:
                continue
            number = order_template.order_number(card["name"]) or row.order_number
            groups.setdefault((row.thread_id, number), []).append((row, card))
        staff, penalty, kroy = await _staff(), await _penalty(), await _kroy_posts()
        people = {m: n for m, (n, role) in staff.items() if role in (Role.WORKER, Role.BRIGADIER)}
        cache, out = {}, {}
        for (_, number), members in groups.items():
            parts = []
            for _, card in members:
                moves, adds = await _history(trello, card["id"], cache)
                siblings = [(await _history(trello, other, cache))[0]
                            for other in by_number.get(number, []) if other != card["id"]]
                parts.append(order_template.analyze(card, moves, siblings, now,
                                                    [(at, people[m]) for at, m, _ in adds if m in people]))
            model, _, _ = order_template.order_view(parts, now, list(people.values()), penalty, kroy.get(number))
            for row, _ in members:
                out[row.id] = model["data"]
            print(number, model["data"]["tone"], model["data"]["current"], model["data"]["left_days"])
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(list(out.values()), f, ensure_ascii=False, indent=1)
    if write:
        async with async_session() as session:
            for row_id, data in out.items():
                await session.execute(text("UPDATE order_topics SET view = CAST(:v AS jsonb) WHERE id = :id"),
                                      {"v": json.dumps(data, ensure_ascii=False), "id": row_id})
            await session.commit()
        print(f"yozildi: {len(out)} qator")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1], "--write" in sys.argv))
