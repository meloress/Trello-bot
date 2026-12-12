"""Ta'minot F1 sof qoidalari (DB'siz): sotuvchini karta nomidan topish, kim qaysi zakazni ko'radi,
pul yaxlitlash, katalog CSV. Ishga tushirish: .venv/Scripts/python tests/test_supply_logic.py"""

import sys
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from services.supply_logic import (  # noqa: E402
    KINDS, ROLES, UNITS, can_see_order, match_seller, parse_catalog_csv, parse_price, round_sum,
)

S = [(173, "Abdurahim Qodirov"), (172, "Husniddin Latipov"), (171, "Jasur"), (214, "Xasanov Xumoyun")]


def test_match_seller():
    assert match_seller("Abdurahm", S) == 173  # prod'dagi haqiqiy xato yozuv (23 karta)
    assert match_seller(" husniddin ", S) == 172
    assert match_seller("Jasur aka", S) == 171
    assert match_seller("Xumoyun", S) == 214  # familiya birinchi turgan ism
    assert match_seller("Ali", S) is None
    assert match_seller(None, S) is None
    assert match_seller("   ", S) is None
    assert match_seller("Jasur", S + [(999, "Jasur Karimov")]) is None  # ikkiga teng mos -> hech kimga


def test_can_see_order():
    assert can_see_order(full=True, roles=set(), employee_id=1, seller_id=2)
    assert can_see_order(full=False, roles={"seller"}, employee_id=2, seller_id=2)
    assert not can_see_order(full=False, roles={"seller"}, employee_id=3, seller_id=2)
    assert not can_see_order(full=False, roles={"seller"}, employee_id=3, seller_id=None)
    assert can_see_order(full=False, roles={"seller", "finance"}, employee_id=3, seller_id=2)
    assert not can_see_order(full=False, roles=set(), employee_id=3, seller_id=3)


def test_money():
    assert round_sum(Decimal("10.005")) == Decimal("10.01")
    assert round_sum(Decimal("10.004")) == Decimal("10.00")
    assert parse_price("125 000,50") == Decimal("125000.50")
    assert parse_price("1 500") == Decimal("1500")
    assert parse_price("") is None and parse_price(None) is None
    for bad in ("-5", "abc", "1,2,3"):
        try:
            parse_price(bad)
        except ValueError:
            pass
        else:
            raise AssertionError(bad)


def test_catalog_csv():
    rows, errs = parse_catalog_csv(
        "﻿tur;nomi;birlik;narx;zakazlar_soni\nkromka;Кромка 19,2;m;;53\nfurnitura;Petlya;sht;12000;\n"
        "kromka;кромка 19,2;m;5;\n"
    )
    assert [r["name"] for r in rows] == ["Кромка 19,2"] and rows[0]["price"] is None
    assert rows[0]["kind"] == "kromka" and rows[0]["unit"] == "m"
    assert errs == ["3-qator: noma'lum birlik «sht»", "4-qator: takror «кромка 19,2»"]

    rows, errs = parse_catalog_csv("tur,nomi,birlik,narx\nfurnitura,Petlya Blum,dona,\"45 000\"\nxyz,A,dona,1\n,B,dona,1\n")
    assert rows == [{"kind": "furnitura", "name": "Petlya Blum", "unit": "dona", "price": Decimal("45000")}]
    assert errs == ["3-qator: noma'lum tur «xyz»", "4-qator: nomi yoki turi bo'sh"]

    rows, errs = parse_catalog_csv("nomi;narx\nA;1\n")
    assert rows == [] and errs == ["Sarlavhada «tur», «nomi», «birlik» ustunlari bo'lishi kerak"]

    rows, errs = parse_catalog_csv("tur;nomi;birlik;narx\nkromka;A;m;-3\n")
    assert rows == [] and errs == ["2-qator: narx noto'g'ri «-3»"]


def test_vocab():
    assert "seller" in ROLES and "finance" in ROLES and "furnitura" in KINDS and "m2" in UNITS


if __name__ == "__main__":
    test_match_seller()
    test_can_see_order()
    test_money()
    test_catalog_csv()
    test_vocab()
    print("test_supply_logic: OK")
