"""Upakovka puli: muddat zonasi (24/48/80 soat), narx, ulush, noyabr->yanvar baho oyi. Baza yo'q."""

import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from services import packing_money as pm  # noqa: E402

S = SimpleNamespace(base_price=1500, price_sized=1000, price_block_qr=1400, price_block_check=1400, unit="m2",
                    fast_hours=24, slow_hours=72, fast_bonus=500, slow_penalty=500, rating_bonus=500, rating_bad=500)
T0 = datetime(2026, 11, 10, 8, 0, tzinfo=timezone.utc)


def at(hours):
    return T0 + timedelta(hours=hours)


# 24 soat ichida — bonus; chegarasi kiradi
assert pm.time_zone(24, 24, 72) == "bonus" and pm.time_zone(24.01, 24, 72) == "standard"
assert pm.time_zone(72, 24, 72) == "standard" and pm.time_zone(72.5, 24, 72) == "penalty"
assert pm.time_zone(None, 24, 72) == "standard"  # kirish vaqti noma'lum — bonus ham, jarima ham yo'q

# 10 m² fasad: 24 soat -> (1500+500)×10, 48 -> 1500×10, 80 -> (1500−500)×10
r24 = pm.order_amount(S, "fasad", None, 10, 4, T0, at(20))
assert (r24["zone"], r24["base"], r24["adjustment"], r24["total"]) == ("bonus", 15000, 5000, 20000), r24
r48 = pm.order_amount(S, "fasad", None, 10, 4, T0, at(48))
assert (r48["zone"], r48["total"], r48["adjustment"]) == ("standard", 15000, 0), r48
r80 = pm.order_amount(S, "fasad", None, 10, 4, T0, at(80))
assert (r80["zone"], r80["total"], r80["adjustment"]) == ("penalty", 10000, -5000), r80

# korpus rejimlari: blokli razmerlidan qimmat, QR va ptichkali alohida maydon
assert pm.order_amount(S, "korpus", "sized", 2.5, 9, T0, at(30))["total"] == 2500
assert pm.order_amount(S, "korpus", "block_qr", 2.5, 9, T0, at(30))["total"] == 3500
assert pm.order_amount(S, "korpus", "block_check", 2.5, 9, T0, at(30))["base_rate"] == 1400
# birlik: zakaz / dona
assert pm.order_amount(SimpleNamespace(**{**vars(S), "unit": "order"}), "fasad", None, 10, 4, T0, at(30))["total"] == 1500
assert pm.order_amount(SimpleNamespace(**{**vars(S), "unit": "piece"}), "fasad", None, 10, 4, T0, at(30))["total"] == 6000
# jarima narxdan katta bo'lsa ham manfiy emas
assert pm.order_amount(SimpleNamespace(**{**vars(S), "slow_penalty": 5000}), "fasad", None, 1, 1, T0, at(99))["total"] == 0
# so'mga yaxlitlash: 0.333 m² × 1500 = 499.5 -> 500
assert pm.order_amount(S, "fasad", None, 0.333, 1, T0, at(30))["total"] == 500

# m²: mm dan
assert pm.area_m2([(2000, 500, 2), (600, None, 3)]) == 2.0

# ulush: yig'indi aynan saqlanadi, manfiyda ham
assert pm.split(1000, {1: 1, 2: 1, 3: 1}) == {1: 334, 2: 333, 3: 333}
assert sum(pm.split(-500, {1: 2, 2: 1}).values()) == -500 and pm.split(-500, {1: 2, 2: 1})[1] == -333
assert pm.split(500, {}) == {} and pm.split(500, {1: 0, 2: 5}) == {2: 500}

# baho: bonus / norma / sifatsiz
assert [pm.rating_amount(S, r) for r in pm.RATINGS] == [500, 0, -500]

# noyabrda qadoqlangan, yanvarda baholangan — baho YANVAR balansiga
packed = datetime(2026, 11, 30, 20, 0, tzinfo=timezone.utc)  # Toshkentda 1-dekabr 01:00
assert pm.balance_month(packed) == date(2026, 12, 1)  # oy Toshkent vaqti bilan
assert pm.balance_month(datetime(2026, 11, 20, 10, tzinfo=timezone.utc)) == date(2026, 11, 1)
rated = datetime(2027, 1, 5, 9, 0, tzinfo=timezone.utc)
assert pm.balance_month(rated) == date(2027, 1, 1)
start, end = pm.month_bounds(date(2026, 12, 1))
assert start == datetime(2026, 11, 30, 19, tzinfo=timezone.utc) and end == datetime(2026, 12, 31, 19, tzinfo=timezone.utc)
assert pm.parse_month("2027-01") == date(2027, 1, 1) and pm.parse_month("x") is None and pm.parse_month(None) is None

print("test_packing_money OK")
