"""Upakovka puli (2026-12-12, `Upakovka_modul_TZ.md`): sof hisob — baza yo'q, Telegram yo'q.

Bitta zakaz qadoqlanganda:
  birlik soni   = m² (detallar L×W×soni / 1e6) | 1 (zakaz) | dona — `unit` sozlamasi
  bazaviy narx  = fasad: `base_price`; korpus: razmerli / blokli-QR / blokli-ptichkali narxi
  muddat        = karta upakovka listiga kirgandan qadoqlangungacha soat:
                  <= fast_hours (24) -> "bonus" (+fast_bonus har birlikka), <= slow_hours (72) -> "standard",
                  undan ko'p -> "penalty" (−slow_penalty har birlikka). Kirish vaqti noma'lum -> "standard".
  jami          = (bazaviy + tuzatish) × birlik, so'mga yaxlitlanadi, manfiy bo'lmaydi.
Bir necha kishi belgilagan bo'lsa — belgilagan donasi ulushida bo'linadi (`split`, qoldiq eng kattaga).
Brigadir bahosi (bonus / norm / bad) — zakazga bitta summa, xuddi shu ulushda bo'linadi, va BAHO QO'YILGAN
oyning balansiga yoziladi (`balance_month`), qadoqlangan oyga emas."""

from datetime import date, datetime, timedelta, timezone
from fractions import Fraction

TASHKENT = timezone(timedelta(hours=5))
MODES = ("sized", "block_qr", "block_check")
UNITS = ("m2", "order", "piece")
RATINGS = ("bonus", "norm", "bad")
ZONES = ("bonus", "standard", "penalty")


def time_zone(hours: float | None, fast_hours: int, slow_hours: int) -> str:
    if hours is None:
        return "standard"
    if hours <= fast_hours:
        return "bonus"
    return "standard" if hours <= slow_hours else "penalty"


def area_m2(parts) -> float:
    """parts: [(uzunlik mm, eni mm, soni)] — o'lchamsiz qator hisobga kirmaydi."""
    return round(sum((l or 0) * (w or 0) * q for l, w, q in parts) / 1_000_000, 3)


def base_rate(s, kind: str, mode: str | None) -> int:
    if kind == "fasad":
        return s.base_price
    return {"sized": s.price_sized, "block_qr": s.price_block_qr, "block_check": s.price_block_check}.get(
        mode or "sized", s.price_sized)


def units(unit: str, area: float, pieces: int) -> float:
    return {"m2": area, "order": 1, "piece": pieces}.get(unit, area)


def _som(value) -> int:
    return int(Fraction(value) + Fraction(1, 2)) if value >= 0 else -int(-Fraction(value) + Fraction(1, 2))


def order_amount(s, kind: str, mode: str | None, area: float, pieces: int,
                 started: datetime | None, finished: datetime) -> dict:
    hours = (finished - started).total_seconds() / 3600 if started else None
    zone = time_zone(hours, s.fast_hours, s.slow_hours)
    rate = base_rate(s, kind, mode)
    adj = {"bonus": s.fast_bonus, "standard": 0, "penalty": -s.slow_penalty}[zone]
    n = Fraction(str(units(s.unit, area, pieces)))
    base, total = _som(rate * n), max(0, _som((rate + adj) * n))
    return {"zone": zone, "hours": None if hours is None else round(hours, 1), "units": float(n),
            "base_rate": rate, "adj_rate": adj, "base": base, "adjustment": total - base, "total": total}


def split(total: int, weights: dict[int, int]) -> dict[int, int]:
    """Summani ulushga bo'lish: yig'indi aynan `total` (qoldiq — eng katta kasrlarga)."""
    weights = {k: w for k, w in weights.items() if w > 0}
    if not weights:
        return {}
    whole = sum(weights.values())
    raw = {k: Fraction(total * w, whole) for k, w in weights.items()}
    out = {k: int(v) if v >= 0 else -int(-v) for k, v in raw.items()}
    rest = total - sum(out.values())
    step = 1 if rest > 0 else -1
    for k in sorted(raw, key=lambda k: abs(raw[k] - out[k]), reverse=True)[:abs(rest)]:
        out[k] += step
    return out


def rating_amount(s, rating: str) -> int:
    return {"bonus": s.rating_bonus, "norm": 0, "bad": -s.rating_bad}[rating]


def balance_month(at: datetime) -> date:
    local = at.astimezone(TASHKENT)
    return date(local.year, local.month, 1)


def month_bounds(month: date) -> tuple[datetime, datetime]:
    start = datetime(month.year, month.month, 1, tzinfo=TASHKENT)
    nxt = datetime(month.year + (month.month == 12), month.month % 12 + 1, 1, tzinfo=TASHKENT)
    return start.astimezone(timezone.utc), nxt.astimezone(timezone.utc)


def parse_month(text: str | None) -> date | None:
    try:
        year, month = (int(x) for x in (text or "").split("-"))
        return date(year, month, 1)
    except ValueError:
        return None
