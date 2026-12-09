"""Fasad qayerda turibdi (3-modul, 2026-12-02): Nazorat Trello doskasidagi ochiq "FASAD ..." kartalari,
hozirgi ro'yxati bo'yicha guruhlab. Foydalanuvchi qarori: hozircha faqat Trello holati (QR bilan
qadoqlash fasad fayli namunasi kelgach). Bot Trello'ga yozmaydi — faqat o'qiydi.

`build()` sof funksiya (test: tests/test_fasad_status.py); Trello so'rovi — admin.py `/fasad`.
"""

import re
from datetime import datetime

from services import order_template

_FASAD = re.compile(r"^\s*fasad\b", re.I)  # "FASAD 2644 ...", "FASAD/KORPUS 2279 ..." (real doska)
# ponytail: ishlab chiqarishdan keyingi ro'yxatlar (real doska nomlari, 2026-12-02) — fasad "qayerda" emas.
# Yopilganlar — order_template.stage_kind == "CLOSED", sanali ("13 DEKABR") — is_date_list.
_NOT_PRODUCTION = ("pul olinishi", "rasm video", "ezza", "qibolingan")
_DATE_RANGE = re.compile(r"^\s*\d{1,2}\s*-\s*\d{1,2}\s+[a-z']+\s*$", re.I)  # "13-17 NOYABR"


def production_list(name: str) -> bool:
    n = " ".join((name or "").lower().split())
    return not (order_template.stage_kind(n) == "CLOSED" or order_template.is_date_list(name)
                or _DATE_RANGE.match(name or "") or any(k in n for k in _NOT_PRODUCTION))


def is_fasad(name: str) -> bool:
    return bool(_FASAD.match(name or ""))


def _dt(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def build(lists: list[dict], cards: list[dict], actions: list[dict], now: datetime, window_full: bool) -> list[dict]:
    """lists — doska tartibida; cards — ochiq kartalar (id, name, idList); actions — updateCard:idList /
    createCard / copyCard, YANGISI birinchi (Trello tartibi). Karta ro'yxatga kirgan vaqt — oxirgi amal.
    Amali yo'q karta: `window_full` (Trello limitiga yetdi) bo'lsa eng eski amaldan beri ko'chmagan —
    `days` shu oyna uzunligi, `days_plus` True ("25+ kun"); aks holda karta yaratilgandan beri."""
    entered: dict[str, datetime] = {}
    for a in actions:
        card_id = ((a.get("data") or {}).get("card") or {}).get("id")
        if card_id and card_id not in entered:
            entered[card_id] = _dt(a["date"])
    oldest = min((_dt(a["date"]) for a in actions), default=now)
    keep = {lst["id"] for lst in lists if production_list(lst["name"])}
    by_list: dict[str, list[dict]] = {}
    for c in cards:
        if c.get("closed") or c.get("idList") not in keep or not is_fasad(c.get("name", "")):
            continue
        since = entered.get(c["id"])
        plus = since is None and window_full
        if since is None:
            since = oldest if window_full else order_template.card_created(c["id"])
        _, due = order_template.order_dates(c["name"], order_template.card_created(c["id"]))
        by_list.setdefault(c["idList"], []).append({
            "id": c["id"], "name": " ".join(c["name"].split()),
            "number": order_template.order_number(c["name"]),
            "days": max((now - since).days, 0), "days_plus": plus,
            "due": due.date().isoformat() if due else None,
            "overdue": bool(due and due.date() < now.astimezone(due.tzinfo).date()),
        })
    out = []
    for lst in lists:
        rows = by_list.get(lst["id"])
        if rows:
            rows.sort(key=lambda r: -r["days"])  # eng uzoq turgani tepada
            out.append({"name": lst["name"], "cards": rows})
    return out


def attach_packing(groups: list[dict], packing: dict[str, dict]) -> list[dict]:
    """Har fasad kartasiga shu raqamli FASAD upakovka zakazining holati (2026-12-09, TZ Modul 2: "upakovkaga
    berilganda va qadoqlanganda status o'zgaradi"). `packing` — packing_service.fasad_progress() natijasi.
    Upakovka zakazi yo'q karta — `packing` None. Keshdagi `groups` o'zgartirilmaydi (nusxa qaytadi)."""
    return [{**g, "cards": [{**c, "packing": packing.get(c["number"]) if c.get("number") else None}
                            for c in g["cards"]]} for g in groups]
