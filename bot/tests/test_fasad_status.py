"""Fasad holati (3-modul): FASAD kartalarini ro'yxat bo'yicha guruhlash, ro'yxatda necha kun, topshirish muddati.

    .venv/Scripts/python tests/test_fasad_status.py
"""

import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from services.fasad_status import attach_packing, build, is_fasad, production_list  # noqa: E402

# Real doska nomlari (2026-12-02)
assert is_fasad("FASAD 2644 Xojiakbar aka Literaturniy spalniy sanuzel ( Abdurahm ) 14.10 - 10.12")
assert is_fasad("FASAD/KORPUS 2279 Abror aka TLZ Salar kuxnya ( Jasur ) 25.12 - 30.01")
assert is_fasad("  fasad/korpus 2446 Muhammad aka") and not is_fasad("2659 Furqat aka Beshqo'rg'on zal")
assert not is_fasad("2635 Xojiakbar aka FASAD yo'q") and not is_fasad("FASADLAR ro'yxati")

NOW = datetime(2026, 12, 2, 7, 0, tzinfo=timezone.utc)
lists = [{"id": "L1", "name": "Shpon va shkurka sehta yasalvotti 15 sutka"}, {"id": "L2", "name": "kraska seh 72 soat"},
         {"id": "L3", "name": "Malyarka sklad"}, {"id": "L4", "name": "yopilgan zakazlar(punkti kop zakazlar)"},
         {"id": "L5", "name": "13 DEKABR"}, {"id": "L6", "name": "Jasurda pul olinishi"}]
cards = [
    {"id": "6b0a19800000000000000006", "name": "FASAD 2500 Yopilgan", "idList": "L4"},
    {"id": "6b0a19800000000000000007", "name": "FASAD 2501 Sanali nusxa", "idList": "L5"},
    {"id": "6b0a19800000000000000008", "name": "FASAD 2502 Pul", "idList": "L6"},
    {"id": "6b0a19800000000000000001", "name": "FASAD 2644 Xojiakbar aka ( Abdurahm ) 14.10 - 10.12", "idList": "L1"},
    {"id": "6b0a19800000000000000002", "name": "FASAD  2616 Umid  aka ( Abdurahm ) 06.10 - 30.11", "idList": "L1"},
    {"id": "6b0a19800000000000000003", "name": "2659 Furqat aka korpus 26.10 - 20.11", "idList": "L1"},
    {"id": "6b0a19800000000000000004", "name": "FASAD 2648 Anvar aka ( Jasur ) 16.10 - 30.11", "idList": "L2",
     "closed": True},
    {"id": "6b0a19800000000000000005", "name": "FASAD 2666 Sayyora opa", "idList": "L2"},
]
actions = [  # yangisi birinchi
    {"date": "2026-11-30T07:00:00.000Z", "data": {"card": {"id": "6b0a19800000000000000001"}}},
    {"date": "2026-11-20T07:00:00.000Z", "data": {"card": {"id": "6b0a19800000000000000002"}}},
    {"date": "2026-11-01T07:00:00.000Z", "data": {"card": {"id": "6b0a19800000000000000001"}}},  # eskisi
]
for name, ok in [("korpus sklad 24", True), ("Mirodilla ustanovka", True), ("ustanovka stop", True),
                 ("malyarka va chala", True), ("bitkan korpuslar (ARXIV)", False), ("QIBOLINGAN abdurahm zakaz", False),
                 ("rasm video tez kundigi HUSNIDDIN", False), ("ezzaga video", False), ("1 DEKABR", False),
                 ("13-17 NOYABR", False), ("28-30 NOYABR", False)]:
    assert production_list(name) is ok, name
out = build(lists, cards, actions, NOW, window_full=True)
# bo'sh, yopilgan, sanali va pul ro'yxatlari yo'q
assert [g["name"] for g in out] == ["Shpon va shkurka sehta yasalvotti 15 sutka", "kraska seh 72 soat"]
shpon = out[0]["cards"]
assert [c["number"] for c in shpon] == ["2616", "2644"]  # korpus kartasi yo'q; uzoq turgani tepada
assert [c["days"] for c in shpon] == [12, 2]  # oxirgi ko'chish bo'yicha, eskisi emas
assert [c["days_plus"] for c in shpon] == [False, False]
assert shpon[0]["due"] == "2026-11-30" and shpon[0]["overdue"] is True
assert shpon[1]["due"] == "2026-12-10" and shpon[1]["overdue"] is False
assert shpon[0]["name"] == "FASAD 2616 Umid aka ( Abdurahm ) 06.10 - 30.11"  # ortiqcha bo'shliq yo'q
kraska = out[1]["cards"]
assert [c["number"] for c in kraska] == ["2666"]  # arxivlangani yo'q
# amallar oynasida yo'q: oyna to'la — eng eski amaldan beri ("31+ kun")
assert (kraska[0]["days"], kraska[0]["days_plus"]) == (31, True)
assert kraska[0]["due"] is None and kraska[0]["overdue"] is False
# oyna to'la emas — karta yaratilgandan beri (id vaqti: 2026-11-28 -> 4 kun), "+" yo'q
k2 = build(lists, cards, actions, NOW, window_full=False)[1]["cards"][0]
assert (k2["days"], k2["days_plus"]) == (4, False)
assert build(lists, [], actions, NOW, window_full=True) == []

# upakovka holati raqam bo'yicha qo'shiladi; kesh (out) o'zgarmaydi; upakovkasi yo'q karta — None
packing = {"2616": {"state": "packing", "done": 3, "total": 10}, "2666": {"state": "packed", "done": 4, "total": 4}}
withp = attach_packing(out, packing)
assert [c["packing"] for c in withp[0]["cards"]] == [packing["2616"], None]
assert withp[1]["cards"][0]["packing"]["state"] == "packed"
assert "packing" not in out[0]["cards"][0]
assert attach_packing([{"name": "x", "cards": [{"number": None, "name": "FASAD"}]}], packing)[0]["cards"][0]["packing"] is None

print("test_fasad_status: OK")
