"""Ta'minot moduli — sof qoidalar, DB'siz (`tests/test_supply_logic.py`).
Reja: docs/superpowers/plans/2026-12-12-taminot-f1-poydevor.md."""

import csv
import io
import re
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from difflib import SequenceMatcher

ROLES = {
    "seller": "Sotuvchi",
    "buyer": "Bozorchi (snabjenis)",
    "kroychi": "Kroychi",
    "finance": "Moliyachi",
    "accountant": "Buxgalter",
    "laminat": "Laminatchi",
    "big_supply": "Katta snabjenis",
    "installer": "Ustanovkachi",
    "warehouse": "Omborchi",
}
KINDS = {
    "furnitura": "Furnitura (zapchast)",
    "laminat_akril": "Laminat va akril",
    "mdf_shpon": "MDF va shpon",
    "kromka": "Kromka",
    "xizmat": "Xizmat (raspil, kromka, teshik)",
    "boshqa": "Boshqa",
}
UNITS = ("dona", "m2", "m", "list", "kg", "litr", "komplekt")

SELLER_MATCH = 0.8  # "Abdurahm" ~ "abdurahim" = 0.94; "Ali" ~ har qanday ism < 0.6


def _words(text: str) -> list[str]:
    return [w for w in re.split(r"[^\w]+", re.sub(r"[ʻʼ'`‘’]", "", text.lower())) if w]


def match_seller(token: str | None, sellers: list[tuple[int, str]]) -> int | None:
    """Kartadagi "( Ism )" -> sotuvchi id. Birinchi so'z har bir ism so'zi bilan o'xshashlik bo'yicha solishtiriladi;
    eng yaxshisi >= SELLER_MATCH va yagona bo'lsa — o'sha, aks holda None (zakaz faqat admin/rahbarga ko'rinadi)."""
    words = _words(token or "")
    if not words:
        return None
    first = words[0]
    scored = [(max((SequenceMatcher(None, first, w).ratio() for w in _words(name)), default=0), sid)
              for sid, name in sellers]
    if not scored:
        return None
    best = max(score for score, _ in scored)
    winners = [sid for score, sid in scored if score == best]
    return winners[0] if best >= SELLER_MATCH and len(winners) == 1 else None


def can_see_order(*, full: bool, roles: set[str], employee_id: int, seller_id: int | None) -> bool:
    """Admin/rahbar va sotuvchidan boshqa ta'minot roli — hamma zakaz; faqat sotuvchi — o'ziniki."""
    if full or (roles - {"seller"}):
        return True
    return "seller" in roles and seller_id == employee_id


def round_sum(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def parse_price(text: str | None) -> Decimal | None:
    raw = re.sub(r"[\s ]", "", text or "").replace(",", ".")
    if not raw:
        return None
    try:
        value = Decimal(raw)
    except InvalidOperation:
        raise ValueError(text) from None
    if value < 0 or not value.is_finite():
        raise ValueError(text)
    return round_sum(value)


def parse_catalog_csv(text: str) -> tuple[list[dict], list[str]]:
    """`tur;nomi;birlik;narx` (yoki vergul bilan) -> (qatorlar, xatolar). Ortiqcha ustunlar e'tiborsiz.
    Qator raqami fayldagidek (sarlavha = 1)."""
    text = (text or "").lstrip("﻿")
    header_line = text.split("\n", 1)[0]
    reader = csv.reader(io.StringIO(text), delimiter=";" if ";" in header_line else ",")
    header = [h.strip().lower() for h in next(reader, [])]
    if not {"tur", "nomi", "birlik"} <= set(header):
        return [], ["Sarlavhada «tur», «nomi», «birlik» ustunlari bo'lishi kerak"]
    col = {name: header.index(name) for name in ("tur", "nomi", "birlik", "narx") if name in header}
    rows, errors, seen = [], [], set()
    for line_no, cells in enumerate(reader, start=2):
        if not any(c.strip() for c in cells):
            continue
        get = lambda name: cells[col[name]].strip() if name in col and col[name] < len(cells) else ""  # noqa: E731
        kind, name, unit = get("tur"), get("nomi"), get("birlik")
        if not kind or not name:
            errors.append(f"{line_no}-qator: nomi yoki turi bo'sh")
            continue
        if kind not in KINDS:
            errors.append(f"{line_no}-qator: noma'lum tur «{kind}»")
            continue
        if unit not in UNITS:
            errors.append(f"{line_no}-qator: noma'lum birlik «{unit}»")
            continue
        try:
            price = parse_price(get("narx"))
        except ValueError:
            errors.append(f"{line_no}-qator: narx noto'g'ri «{get('narx')}»")
            continue
        key = (kind, name.lower(), unit)
        if key in seen:
            errors.append(f"{line_no}-qator: takror «{name}»")
            continue
        seen.add(key)
        rows.append({"kind": kind, "name": name, "unit": unit, "price": price})
    return rows, errors
