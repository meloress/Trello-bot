"""Zakaz topiclari va shabloni (2026-11-05): kim yangi zakaz, polniy uy
guruhlash, shablon sanalari. Bazasiz/tarmoqsiz: `python tests/test_order_topics.py`.
"""

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from services import order_template as ot  # noqa: E402

TZ = timezone(timedelta(hours=5))


def cid(at: datetime, n: int = 0) -> str:
    """Trello id: birinchi 8 belgi — yaratilgan vaqt."""
    return f"{int(at.timestamp()):08x}{n:016x}"


def t(day, month=10, hour=10):
    return datetime(2026, month, day, hour, tzinfo=TZ)


def _kinds():
    k = ot.stage_kind
    assert k("zakaz tushti stopda") == "INTAKE" and k("Shkurkadan chiqqan zakazla (stopda rang tanlanmagan)") == "STOP"
    # Avaz aka (kontrol) kroy REJASIGA kiradi, lekin kroy reali faqat Abdullohning listidan
    assert k("KANTROLNIY AVAZ AKA 24 soat") == "KONTROL"
    assert k("Abdulloh jiyan chizish 24 soat") == k("Abdulloh kroy chizish 24 soat") == "KROY"
    # GIPLAB endi kroy ichida (2026-12-09); uning o'rnida raspil — "material kegan ishlab chiqarish"
    assert k("GIPLAB Abdulloh 24") == k("Fayl yeg'ish  va zapchast 24") == "KROY"
    assert k("material kegan ishlab chiqarish 72") == "RASPIL" and k("korpus raspilda tayyor 100% tayyor") is None
    assert k("Shpon va shkurka sehta yasalvotti 15 sutka") == "SEH_SHPON"
    assert k("LAMINOX FAYL TASHALDI 24") == "SEH_LAMINOX" and k("Laminox 100% tayyor") == "SKLAD_LAMINOX"
    assert k("Malyarka sklad Qurish va O'rash 24 soat") == "SKLAD_SHPON"
    assert k("Dostavka qilinishi kerak 24") == "FINISH" and k("5 NOYABR") is None and k("taminot srochniymas") is None
    # ustanovka: "Dastafka qilingan" -> brigada -> "yopilgan zakazlar"; korpus kartasi "bitkan korpuslar (ARXIV)"
    assert k("Dastafka qilingan") == k("Olim brigada") == k("Mirodilla ustanovka") == "UST"
    assert k("yopilgan zakazlar(punkti kop zakazlar)") == k("bitkan korpuslar (ARXIV)") == "CLOSED"


def _new_orders():
    since = t(1, 11)
    old_korpus = {"id": cid(t(20, 9)), "name": "2610 Adxam aka Chig'atoy shkaf ( Husniddin ) 28.09 - 30.10"}
    fasad_copy = {"id": cid(t(2, 11)), "name": "FASAD 2610 Adxam aka Chig'atoy shkaf ( Husniddin ) 28.09 - 30.10"}
    fresh = {"id": cid(t(3, 11)), "name": "2700 Ali aka Chilonzor kuxnya ( Jasur ) 03.11 - 03.12"}
    cards = [old_korpus, fasad_copy, fresh]
    new = [(c["id"], c["name"]) for c in (fasad_copy, fresh)]
    # eski zakazning keyin nusxalangan FASAD kartasi — yangi zakaz emas
    assert ot.new_orders(new, cards, since, set()) == [(fresh["id"], fresh["name"])]
    # raqami allaqachon topicda bo'lsa — o'sha topicga qo'shiladi
    assert ot.new_orders(new, cards, since, {"2610"}) == new


def _issues():
    since = t(1, 11)
    lists = {"W": "KANTROLNIY AVAZ AKA", "D": "13 DEKABR"}
    old = {"id": cid(t(1, 9)), "name": "2700 Karim aka Yunusobod kuxnya ( Jasur ) 01.09 - 01.10", "idList": "W", "closed": True}
    cards = [
        old,
        {"id": cid(t(3, 11), 1), "name": "2700 Ali aka Chilonzor kuxnya ( Jasur ) 03.11 - 03.12", "idList": "W"},  # raqam band
        {"id": cid(t(3, 11), 2), "name": "2701 Vali aka Sergili shkaf ( Jasur )", "idList": "W"},                 # sana yo'q
        {"id": cid(t(3, 11), 3), "name": "2702 Gani aka Olmazor shkaf", "idList": "W"},                           # format
        {"id": cid(t(3, 11), 4), "name": "2703 Gul opa Tuzel shkaf ( Jasur ) 03.11 - 03.12", "idList": "D"},     # nusxa
        {"id": cid(t(3, 11), 5), "name": "2704-2710 Nodir aka Novza", "idList": "D"},                             # eslatma — jim
        {"id": cid(t(3, 11), 6), "name": "FASAD 2701 Vali aka Sergili shkaf ( Jasur ) 03.11 - 03.12", "idList": "W"},  # o'sha mijoz
    ]
    got = {title.split(" —")[0]: lines for title, lines in ot.name_issues(cards, lists, since, set())}
    assert len(got) == 4, got
    assert got["Nomi formatda emas"] == ["2702 Gani aka Olmazor shkaf — «KANTROLNIY AVAZ AKA»"]
    assert len(got["Raqam boshqa mijozda ishlatilgan"]) == 1 and "avval «Karim»" in got["Raqam boshqa mijozda ishlatilgan"][0]
    assert got["Nomida topshirish sanasi yo'q"] == ["2701 Vali aka Sergili shkaf ( Jasur )"]
    assert got["Zakaz kartasi sana listiga nusxalangan"][0].startswith("2703 Gul opa")
    # hammasi to'g'ri bo'lsa — bo'sh (nazoratchiga xabar ketmaydi)
    assert ot.name_issues([cards[6]], lists, since, set()) == []


def _plan_topics():
    house = [(cid(t(3, 11), i), f"{2700 + i} Anvar aka Tuzel xona{i} ( Jasur ) 03.11 - 30.12") for i in range(3)]
    single = [(cid(t(3, 11), 9), "2710 Ali aka Chilonzor kuxnya ( Jasur ) 03.11 - 03.12"),
              (cid(t(3, 11, 11), 10), "FASAD 2710 Ali aka Chilonzor kuxnya ( Jasur ) 03.11 - 03.12")]
    join, create = ot.plan_topics(house + single, {}, {})
    assert join == []
    titles = {title: ids for title, _, ids in create}
    assert titles["Anvar aka Tuzel — POLNIY UY ( Jasur ) 03.11"] == [c for c, _ in house], titles
    # bir raqamli korpus + FASAD — bitta topic, nomi avval ochilgan kartaniki
    assert titles[single[0][1]] == [single[0][0], single[1][0]], titles
    # 2 ta zakaz — polniy uy emas
    _, create2 = ot.plan_topics(house[:2], {}, {})
    assert len(create2) == 2 and all(key is None for _, key, _ in create2)
    # ochiq polniy uyga keyin qo'shilgan zakaz va ma'lum raqam — mavjud topicga
    later = [(cid(t(4, 11)), "2720 Anvar aka Tuzel podval ( Jasur ) 03.11 - 30.12"),
             (cid(t(4, 11), 1), "FASAD 2710 Ali aka Chilonzor kuxnya ( Jasur ) 03.11 - 03.12")]
    join, create = ot.plan_topics(later, {"2710": 55}, {"anvar aka tuzel": 77})
    assert join == [(later[0][0], 77), (later[1][0], 55)] and create == [], (join, create)


def _render():
    card = {"id": cid(t(28, 9)), "name": "FASAD 2610 Adxam aka Chig'atoy shkaf ( Husniddin ) 28.09. - 30.10", "labels": []}
    korpus = [(t(29, 9), "KANTROLNIY AVAZ AKA"), (t(5, 10), "Abdulloh kroy chizish 24"), (t(6, 10), "GIPLAB Abdulloh 24"),
              (t(12, 10, 11), "taminot srochniymas")]
    own = [(t(12, 10, 9), "Fayl yeg'ish  va zapchast 24"), (t(12, 10, 11), "taminot srochniymas"),
           (t(12, 10, 14), "Shpon va shkurka sehta yasalvotti 15 sutka"),
           (t(2, 11), "Shkurkadan chiqqan zakazla (stopda rang tanlanmagan)"), (t(4, 11), "kraska seh 72 soat")]
    now = t(5, 11)
    text, sig, finished = ot.render(card, own, [korpus], now)
    lines = text.split("\n")
    assert "BUYURTMANI     38- KUNI" in lines[2], lines[2]
    assert "KROY BO'LIMI 05.10-09.10" in text, text                 # Abdullohga o'tgan kundan 2+2 kun
    # kroy tarixi korpus kartasidan (Avaz akadagi 29.09 emas); GIPLAB/"Fayl yeg'ish" ham kroy — chiqish = birinchi boshqa list
    assert "Real                      05.10__12.10" in text, text
    assert "RASPIL 12.10-15.10" in text, text                        # reja kroyning REAL tugashidan, 3 kun
    assert "sehga KETTI 12.10" in text
    assert "SEHDAN CHIQDI 29.10" in text, text                       # 12.10 + 15 kun + 2 kun stop
    assert "STOPDA TURGAN: 2 kun 0 soat" in text and "hozir" not in text
    assert "TOPSHIRISH MUDDATI: 30.10" in text and not finished

    # skladga chiqdi -> tugadi; imzo o'zgaradi
    done = own + [(t(6, 11), "Malyarka sklad Qurish va O'rash 24 soat"), (t(6, 11, 11), "Dostavka qilinishi kerak 24")]
    text2, sig2, finished2 = ot.render(card, done, [korpus], t(7, 11))
    assert not finished2 and "♦️real    06.11" in text2 and sig2 != sig        # sklad — hali tugamagan
    closed = done + [(t(8, 11), "Dastafka qilingan"), (t(9, 11), "Olim brigada"),
                     (t(12, 11), "yopilgan zakazlar(punkti kop zakazlar)")]
    text5, _, finished5 = ot.render(card, closed, [korpus], t(13, 11))
    assert finished5 and "USTANOVKA    real 08.11__12.11" in text5 and "TOPSHIRILGAN MUDDAT: 12.11" in text5, text5
    # skladni o'tkazib yuborgan karta — keyingi listga o'tgan kun
    skip = own + [(t(7, 11), "Dastafka qilingan")]
    assert "♦️real    07.11" in ot.render(card, skip, [korpus], t(8, 11))[0]
    # kun o'tgani imzoni o'zgartirmaydi (har kuni qayta yuborilmaydi)
    assert ot.render(card, own, [korpus], t(6, 11))[1] == sig

    # sehdan OLDIN adashib dostavkaga qo'yilgan, keyin haqiqiy sklad — chiqish skladniki
    oops = own[:1] + [(t(12, 10, 10), "Dostavka qilinishi kerak 24")] + own[1:] + [(t(6, 11), "Malyarka sklad Qurish va O'rash")]
    assert "♦️real    06.11" in ot.render(card, oops, [korpus], t(7, 11))[0]
    # ... skladni o'tkazib yuborsa — sehdan KEYINGI list (sehdan oldingi adashish emas)
    oops2 = oops[:-1] + [(t(7, 11), "Dastafka qilingan")]
    assert "♦️real    07.11" in ot.render(card, oops2, [korpus], t(8, 11))[0]
    # yil nomda yo'q: dekabrda ochilgan "02.01" zakazi keyingi yilniki, oktabrdagi "28.09" — shu yilniki
    assert ot.order_dates("2800 A aka B ( C ) 02.01 - 15.02", t(30, 12))[0].year == 2027
    assert ot.order_dates("2800 A aka B ( C ) 28.09 - 30.10", t(2, 10)) == (t(28, 9, 0), t(30, 10, 0))
    assert ot.order_dates("2800 A aka B ( C ) 20.12 - 25.01", t(22, 12))[1].year == 2027

    # laminox yo'li: 7 kun, chiqish = "Laminox 100% tayyor"
    lam = [(t(12, 10, 14), "LAMINOX FAYL TASHALDI 24"), (t(18, 10), "Laminox 100% tayyor")]
    text3, _, fin3 = ot.render(card, lam, [korpus], t(20, 10))
    assert "SEHDAN CHIQDI 19.10" in text3 and "♦️real    18.10" in text3 and not fin3, text3
    # eman yo'li — laminox bilan bir xil: 7 kun, chiqish = "eman 100% tayyor"
    eman = [(t(12, 10, 14), "Eman yoki muborak fayl tashaldi"), (t(18, 10), "eman 100% tayyor")]
    text4, _, fin4 = ot.render(card, eman, [korpus], t(20, 10))
    assert "SEHDAN CHIQDI 19.10" in text4 and "♦️real    18.10" in text4 and not fin4, text4
    # boshlang'ich "zakaz tushti stopda" kutishi stop emas
    intake = [(t(28, 9), "zakaz tushti stopda"), (t(1, 10), "KANTROLNIY AVAZ AKA")]
    assert "STOPDA TURGAN: \n" in ot.render(card, intake, [], t(2, 10))[0]


def _view():
    """Rasm ma'lumoti: korpus + FASAD bitta zakaz; Kontrol 1 kun, Abdulloh 2+2 kun (unga o'tgan
    kundan), ustanovka sklad'dan topshirish muddatigacha; zakaz OXIRGI kartasi yopilganda tugaydi;
    BALL — botning soatbay jarimasi (bu yerda soxta: soatiga -1/24)."""
    from services import order_card_image

    korpus = {"id": cid(t(20, 9)), "name": "2610 Adxam aka Chig'atoy shkaf ( Husniddin ) 28.09 - 30.10", "labels": []}
    fasad = {"id": cid(t(28, 9)), "name": "FASAD 2610 Adxam aka Chig'atoy shkaf ( Husniddin ) 28.09 - 30.10", "labels": []}
    k_ev = [(t(29, 9), "KANTROLNIY AVAZ AKA"), (t(5, 10), "Abdulloh kroy chizish 24"), (t(6, 10), "GIPLAB Abdulloh 24"),
            (t(12, 10, 11), "taminot srochniymas"), (t(12, 10, 12), "LAMINOX FAYL TASHALDI 24"),
            (t(16, 10), "Laminox 100% tayyor")]
    f_ev = [(t(12, 10, 9), "Fayl yeg'ish  va zapchast 24"), (t(12, 10, 11), "taminot srochniymas"),
            (t(12, 10, 14), "Shpon va shkurka sehta yasalvotti 15 sutka"),
            (t(2, 11), "Shkurkadan chiqqan zakazla (stopda rang tanlanmagan)"), (t(4, 11), "kraska seh 72 soat")]
    abdulloh = [(t(5, 10, 9) + timedelta(minutes=55), "Muruvatullayev Abdulloh")]  # ko'chirishdan 5 daqiqa oldin
    readded = [(t(12, 10, 14), "Muruvatullayev Abdulloh")]  # FASAD nusxasi uni sehda qayta qo'shadi — seh ishchisi emas
    staff = ["Muruvatullayev Abdulloh", "Jasurbek Qosimov"]
    penalty = lambda hours: -round(hours / 24, 2)  # noqa: E731

    def view(f_events, now, staff=staff, k_events=k_ev):
        parts = [ot.analyze(korpus, k_events, [f_events], now, abdulloh),
                 ot.analyze(fasad, f_events, [k_events], now, readded)]
        return ot.order_view(parts, now, staff, penalty)

    model, sig, finished = view(f_ev, t(5, 11))
    assert not finished                                          # FASAD hali sehda
    assert model["title"] == "2610 Adxam aka Chig'atoy shkaf  (+FASAD)", model["title"]
    assert model["banner"][0] == "KECHIKMOQDA" and model["banner"][3] == "6 kun o'tdi" and model["banner"][4] == "red"
    # korpus skladda (16.10) — lekin zakaz yopilmagan, u ham "hozir" qatorida
    assert model["banner"][1] == "Hozir (16.10 dan): Laminox 100% tayyor · kraska seh", model["banner"][1]
    rows = {r[0]: r for r in model["rows"]}
    assert [r[0] for r in model["rows"]] == ["Kontrol", "Kroy", "Raspil", "Seh", "Ustanovka", "Topshirish"]
    # Kontrol: 1 kun karta Kontrolga tushgan paytdan (29.09 10:00 -> 30.09), real 29.09-05.10; 120 soat kech
    assert rows["Kontrol"][1:] == ("29.09 – 30.09", "29.09 – 05.10", None, ("+5 kun", "red"), -5.0), rows["Kontrol"]
    # Kroy: reja Abdullohga o'tgan kundan (05.10) 2+2 kun — Avaz akadagi kun kroyga yozilmaydi; GIPLAB ham kroy,
    # srok kroyniki (GIPLAB kuni qo'shilmaydi): 09.10 10:00 -> 12.10 11:00 = 73 soat kech
    assert rows["Kroy"][1:] == ("05.10 – 09.10", "05.10 – 12.10", "Muruvatullayev Abdulloh", ("+3 kun", "red"), -3.04), rows["Kroy"]
    # raspil: korpus "material kegan"ga tushmagan — reja bor, real yo'q, ball yo'q, kim — yo'q (raspilchi Trello'da emas)
    assert rows["Raspil"][1:] == ("12.10 – 15.10", "—", None, None, 0), rows["Raspil"]
    # seh rejasi: FASAD raspil rejasi tugashidan OLDIN sehga kirgan (12.10 14:00) — o'sha paytdan 15 kun + 2 kun stop
    assert rows["Seh"][1:] == ("12.10 – 29.10", "12.10 – davom etmoqda", None, ("+7 kun", "red"), -6.92), rows["Seh"]
    # ustanovka: sklad (reja) -> topshirish muddati; javobgar doim ikkalasi
    # hali ustanovkaga yetmagan — javobgarlar ismi chiqmaydi
    assert rows["Ustanovka"][1:] == ("29.10 – 30.10", "—", None, None, 0), rows["Ustanovka"]
    assert rows["Topshirish"][1:] == ("30.10", "—", None, ("+6 kun", "red"), -14.96), rows["Topshirish"]  # jami
    assert [s[1] for s in model["steps"]] == ["done", "done", "done", "run", "todo", "todo", "todo"], model["steps"]
    assert model["stop"] == "STOPDA TURGAN: jami 2 kun 0 soat" and model["footer"] == ot.PENALTY_LINE
    assert model["subtitle"] == "Sotuvchi: Husniddin   ·   Zakaz: 28.09   ·   Bugun: 05.11.2026   ·   38-kun"
    assert view(f_ev, t(6, 11))[1] == sig                       # kun o'tgani imzoni o'zgartirmaydi
    # web panel uchun tuzilgan ma'lumot — rasm bilan bir xil hisob
    d = model["data"]
    assert (d["number"], d["tone"], d["current"], d["finished"], d["left_days"], d["late_days"]) ==         ("2610", "red", "SEH", False, -6, None), d
    assert d["seller"] == "Husniddin" and d["routes"] == ["LAMINOX", "SHPON"] and d["ball"] == -14.96, d
    assert d["deadline"][5:10] == "10-30" and d["start"][5:10] == "09-28", (d["start"], d["deadline"])
    st = {x["key"]: x for x in d["stages"]}
    assert [x["key"] for x in d["stages"]] == ["KONTROL", "KROY", "RASPIL", "SEH", "UST"]
    assert (st["KONTROL"]["late_days"], st["KROY"]["late_days"], st["RASPIL"]["late_days"]) == (5, 3, None), st
    assert st["RASPIL"]["done"] is True and st["RASPIL"]["who"] is None, st["RASPIL"]
    assert st["SEH"]["late_days"] == 7 and st["SEH"]["done"] is False and st["SEH"]["real_e"] is None, st["SEH"]
    assert st["UST"]["late_days"] is None and st["KROY"]["who"] == "Muruvatullayev Abdulloh", st
    import json
    json.dumps(d)  # JSONB'ga yoziladi — faqat oddiy turlar
    assert order_card_image.draw(model)[1:4] == b"PNG"
    # ikki xodim bir xil ismli (kartaga hech kim qo'shilmagan) — list nomidagi so'z o'zi
    two = ot.order_view([ot.analyze(korpus, k_ev, [f_ev], t(5, 11)), ot.analyze(fasad, f_ev, [k_ev], t(5, 11))],
                        t(5, 11), staff + ["Karimov Abdulloh"], penalty)[0]["rows"][1][3]
    assert two == "Abdulloh", two
    # o'tgan bosqich kechikkani banner'ni qizil qilmaydi — hozirgi bosqich rejada bo'lsa VAQTIDA
    early = view(f_ev[:3], t(20, 10))[0]
    assert early["banner"][0] == "VAQTIDA" and early["banner"][3] == "10 kun bor", early["banner"]
    # stopda turgan zakaz
    stopped = view(f_ev[:4], t(3, 11))[0]
    assert stopped["steps"][3][1] == "stop" and "hozir stopda: Shkurkadan chiqqan" in stopped["stop"]

    # real 2669: Kontrol -> 2 daqiqa Abdulloh kroy (adashib) -> "zakaz tushti stopda": karta KONTROLDA, pauzada;
    # kroyga o'tgani hisobga olinmaydi
    back = {"id": cid(t(6, 11, 9)), "name": "2669 Mahmud aka Tuzel kuxnya ( Abdurahm ) 06.11 - 10.12", "labels": []}
    ev = [(t(6, 11, 9), "KANTROLNIY AVAZ AKA 24 soat"), (t(6, 11, 10), "Abdulloh kroy chizish 48 soat"),
          (t(6, 11, 11), "zakaz tushti stopda")]
    m = ot.order_view([ot.analyze(back, ev, [], t(6, 11, 18))], t(6, 11, 18), staff, penalty)[0]
    assert [s[1] for s in m["steps"]][:2] == ["stop", "todo"], m["steps"]
    rows3 = dict((r[0], r) for r in m["rows"])
    assert rows3["Kontrol"][2] == "06.11 – davom etmoqda" and rows3["Kroy"][2] == "—", m["rows"]
    assert m["banner"][0] == "STOPDA", m["banner"]
    # pauza Kontrol rejasini uzaytiradi: 1 kun + 7 soat pauza -> 07.11 16:00, ertasi kuni ham ball yo'q
    m1 = ot.order_view([ot.analyze(back, ev, [], t(7, 11, 15))], t(7, 11, 15), staff, penalty)[0]
    assert dict((r[0], r) for r in m1["rows"])["Kontrol"][5] == 0, m1["rows"]
    # kroyda stop listiga o'tsa — kroy tugamaydi (pauza), reja pauza vaqtiga uzayadi
    paused = [(t(6, 11, 9), "KANTROLNIY AVAZ AKA 24 soat"), (t(6, 11, 10), "Abdulloh kroy chizish 48 soat"),
              (t(6, 11, 11), "Shkurkadan chiqqan zakazla (stopda rang tanlanmagan)")]
    m2 = ot.order_view([ot.analyze(back, paused, [], t(8, 11, 12))], t(8, 11, 12), staff, penalty)[0]
    assert [s[1] for s in m2["steps"]][:3] == ["done", "stop", "todo"], m2["steps"]
    k2 = dict((r[0], r) for r in m2["rows"])["Kroy"]
    assert k2[1:3] == ("06.11 – 12.11", "06.11 – davom etmoqda"), k2   # 10.11 + 2 kun 1 soat pauza
    # ... stopdan keyin GIPLAB'ga o'tsa — bu hali kroy (2026-12-09); raspilga o'tganda tugaydi, pauza tufayli o'z vaqtida
    gip = ot.order_view([ot.analyze(back, paused + [(t(8, 11), "GIPLAB Abdulloh 24")], [], t(8, 11, 12))],
                        t(8, 11, 12), staff, penalty)[0]
    assert dict((r[0], r) for r in gip["rows"])["Kroy"][2] == "06.11 – davom etmoqda" and gip["data"]["current"] == "KROY"
    m3 = ot.order_view([ot.analyze(back, paused + [(t(8, 11), "GIPLAB Abdulloh 24"),
                                                   (t(8, 11, 11), "material kegan ishlab chiqarish 72")], [], t(8, 11, 12))],
                       t(8, 11, 12), staff, penalty)[0]
    r3 = dict((r[0], r) for r in m3["rows"])
    assert r3["Kroy"][2] == "06.11 – 08.11" and r3["Kroy"][4] == ("o'z vaqtida", "green"), r3["Kroy"]
    # raspil: kroy real tugashidan 3 kun, hozirgi bosqich
    assert r3["Raspil"][1:3] == ("08.11 – 11.11", "08.11 – davom etmoqda") and m3["data"]["current"] == "RASPIL", r3["Raspil"]
    assert [s[0] for s in m3["steps"]] == ["Kontrol", "Kroy", "Raspil", "Seh", "Sklad", "Ustanovka", "Topshirish"]
    # raspil tugadi (korpus raspilda tayyor) — seh rejasi raspil REAL tugashidan
    m4 = ot.order_view([ot.analyze(back, paused + [(t(8, 11, 11), "material kegan ishlab chiqarish 72"),
                                                   (t(13, 11), "korpus raspilda tayyor 100% tayyor")], [], t(13, 11, 12))],
                       t(13, 11, 12), staff, penalty)[0]
    r4 = dict((r[0], r) for r in m4["rows"])
    assert r4["Raspil"][2:5] == ("08.11 – 13.11", None, ("+2 kun", "red")), r4["Raspil"]
    assert r4["Seh"][1].startswith("13.11 – "), r4["Seh"]
    # kodeks (2026-12-09): kroy rejasi zakaz kroy guruhiga tashlangan paytdan; karta undan oldin o'tgan bo'lsa — o'sha
    slow = [(t(6, 11, 9), "KANTROLNIY AVAZ AKA 24 soat"), (t(9, 11, 10), "Abdulloh kroy chizish 48 soat"),
            (t(12, 11, 10), "material kegan ishlab chiqarish 72")]
    kroy_row = lambda m: dict((r[0], r) for r in m["rows"])["Kroy"]
    base = ot.order_view([ot.analyze(back, slow, [], t(12, 11, 12))], t(12, 11, 12), staff, penalty)[0]
    assert kroy_row(base)[1] == "09.11 – 13.11" and kroy_row(base)[5] == 0, kroy_row(base)
    assert base["data"]["kroy_posted"] is None
    posted = ot.order_view([ot.analyze(back, slow, [], t(12, 11, 12))], t(12, 11, 12), staff, penalty, t(6, 11, 12))[0]
    assert kroy_row(posted)[1] == "06.11 – 10.11" and kroy_row(posted)[4][1] == "red", kroy_row(posted)
    assert kroy_row(posted)[5] < 0 and kroy_row(posted)[2] == "09.11 – 12.11", kroy_row(posted)  # real — Trello'dan
    kd = next(x for x in posted["data"]["stages"] if x["key"] == "KROY")
    assert kd["plan_s"] == t(6, 11, 12).isoformat() and posted["data"]["kroy_posted"] == t(6, 11, 12).isoformat()
    late_post = ot.order_view([ot.analyze(back, slow, [], t(12, 11, 12))], t(12, 11, 12), staff, penalty, t(10, 11))[0]
    assert kroy_row(late_post)[1] == "09.11 – 13.11", kroy_row(late_post)  # kech tashlash kroychiga vaqt qo'shmaydi

    # orqaga qaytish faqat bosqich tartibi bo'yicha: rollback toza funksiya
    assert ot.rollback([(t(1, 11), "KANTROLNIY AVAZ AKA"), (t(2, 11), "Abdulloh kroy chizish"),
                        (t(3, 11), "zakaz tushti stopda")]) == [(t(1, 11), "KANTROLNIY AVAZ AKA"), (t(3, 11), "zakaz tushti stopda")]

    # Kontrolda: kroy hali boshlanmagan — ko'k "KONTROLDA", kroyga ball/farq yo'q
    fresh = {"id": cid(t(1, 11)), "name": "2700 Ali aka Chilonzor kuxnya ( Jasur ) 01.11 - 01.12", "labels": []}
    kon = ot.order_view([ot.analyze(fresh, [(t(1, 11), "KANTROLNIY AVAZ AKA 24 soat")], [], t(1, 11, 18))],
                        t(1, 11, 18), staff, penalty)[0]
    assert kon["banner"][0] == "KONTROLDA" and kon["banner"][4] == "blue", kon["banner"]
    assert kon["banner"][1].endswith("kroy hali boshlanmagan"), kon["banner"]
    assert [s[1] for s in kon["steps"]] == ["run"] + ["todo"] * 6
    assert dict((r[0], r) for r in kon["rows"])["Kroy"][2:] == ("—", None, None, 0)

    # skladga chiqdi — hali tugamagan; ustanovkadan o'tib "yopilgan zakazlar" — tugadi
    f_sklad = f_ev + [(t(6, 11), "Malyarka sklad Qurish va O'rash 24 soat")]
    assert not view(f_sklad, t(7, 11))[2]
    f_done = f_sklad + [(t(8, 11), "Dastafka qilingan"), (t(9, 11), "Olim brigada"),
                        (t(12, 11), "yopilgan zakazlar(punkti kop zakazlar)")]
    k_done = k_ev + [(t(20, 10), "Dastafka qilingan"), (t(10, 11), "bitkan korpuslar (ARXIV)")]
    model2, sig2, finished2 = view(f_done, t(13, 11), k_events=k_done)
    assert finished2 and sig2 != sig
    assert model2["banner"][0] == "TOPSHIRILDI — KECHIKDI" and model2["banner"][3] == "13 kun kech", model2["banner"]
    assert (model2["data"]["finished"], model2["data"]["late_days"], model2["data"]["current"]) == (True, 13, None)
    rows2 = dict((r[0], r) for r in model2["rows"])
    assert rows2["Seh"][2] == "12.10 – 06.11" and rows2["Ustanovka"][2:4] == ("20.10 – 12.11", ot.UST_RESPONSIBLE), rows2
    assert rows2["Topshirish"][2] == "12.11" and rows2["Topshirish"][4] == ("+13 kun", "red")
    assert [s[1] for s in model2["steps"]] == ["done"] * 7 and model2["footer"] == ot.FINAL_LINE
    assert model2["stop"] == "STOPDA TURGAN: jami 2 kun 0 soat"  # oxirgi xabarda ham jami stop qoladi
    assert order_card_image.draw(model2)[1:4] == b"PNG"
    # korpus yopildi, FASAD hali ustanovkada — zakaz tugamagan
    assert not view(f_done[:-1], t(13, 11), k_events=k_done)[2]


def _job():
    """Job: yangi zakazga topic ochadi, shablon yuboradi, o'zgarmasa qayta yubormaydi,
    tugasa topicni yopadi; kartalar ochilayotganda (SETTLE) kutadi."""
    import asyncio
    from types import SimpleNamespace
    from jobs import order_topics_job as job
    from utils.enums import Role

    now = datetime.now(timezone.utc)
    rows, calls = [], []
    card = {"id": cid(now - timedelta(minutes=10)), "name": "2700 Ali aka Chilonzor kuxnya ( Jasur ) 03.11 - 03.12",
            "labels": [], "closed": False, "idList": "L1"}
    history_calls, photos, dms, board_actions = [], [], [], []
    trello_down, down_calls = False, []
    moves = [{"date": (now - timedelta(minutes=9)).isoformat(), "data": {"list": {"name": "KANTROLNIY AVAZ AKA"}}}]

    class Trello:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def _request(self, method, path, params=None):
            if trello_down:
                down_calls.append(path)
                raise RuntimeError("Trello javob bermadi")
            if path.endswith("/cards/all"):
                return list(board)
            if path == "/boards/B/actions":
                return [a for a in board_actions if a["date"] >= params["since"]]
            if path.endswith("/lists"):
                return [{"id": "L1", "name": "KANTROLNIY AVAZ AKA"}, {"id": "L2", "name": "yopilgan zakazlar(punkti kop zakazlar)"},
                        {"id": "L3", "name": "13 DEKABR"}]
            history_calls.append(path)
            return list(reversed(moves))

    class Bot:
        async def create_forum_topic(self, chat_id, name):
            calls.append(("topic", name))
            return SimpleNamespace(message_thread_id=500)

        async def send_message(self, chat_id, text, message_thread_id=None):
            if message_thread_id is None:  # guruh emas — nazoratchiga shaxsiy xabar
                dms.append((chat_id, text))
                return
            calls.append(("send", message_thread_id))
            photos.append(None)  # matn — rasm chizilmagan (zaxira)

        async def send_photo(self, chat_id, photo, caption=None, message_thread_id=None):
            calls.append(("send", message_thread_id))
            photos.append(caption)

        async def close_forum_topic(self, chat_id, thread_id):
            calls.append(("close", thread_id))

        async def edit_forum_topic(self, chat_id, thread_id, name):
            calls.append(("rename", name))
            if fail_rename:
                raise RuntimeError("rename rad etildi")

        async def reopen_forum_topic(self, chat_id, thread_id):
            calls.append(("reopen", thread_id))

    class Session:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def commit(self):
            pass

    class Repo:
        def __init__(self, _s):
            pass

        async def list_all(self):
            return list(rows)

        async def create(self, **kw):
            rows.append(SimpleNamespace(**{"id": len(rows) + 1, "signature": None, "finished_at": None,
                                           "house_key": None, "topic_name": None, **kw}))

        async def get_by_id(self, id_):
            return rows[id_ - 1]

        async def update(self, obj, **kw):
            for k, v in kw.items():
                setattr(obj, k, v)

    async def board_id(_trello):
        return "B"

    async def staff():
        return {"m-a": ("Abdulloh", Role.WORKER)}

    async def observers():
        return [999]

    async def penalty_fn():
        return lambda hours: -hours / 24

    board = [card]

    fail_rename = False

    saved = (job.async_session, job.OrderTopicRepository, job.nazorat_trello_watch_job._resolve_board_id,
             job.settings.order_group_chat_id, job.settings.order_topics_since, job._staff, job._observers,
             job.DAILY_RETRY_SECONDS, job._penalty)
    job.async_session, job.OrderTopicRepository, job._staff, job._observers = Session, Repo, staff, observers
    job._penalty = penalty_fn
    saved_kroy = job._kroy_posts

    async def kroy_posts():
        return {}
    job._kroy_posts = kroy_posts
    job.DAILY_RETRY_SECONDS = 0
    job.nazorat_trello_watch_job._resolve_board_id = board_id
    job.settings.order_group_chat_id, job.settings.order_topics_since = -100, now - timedelta(days=1)
    try:
        run = lambda: asyncio.run(job.run(Bot(), Trello))
        assert run() == 1 and calls == [("topic", card["name"]), ("send", 500)], calls
        calls.clear()
        history_calls.clear()
        assert run() == 0 and calls == [] and history_calls == []  # kun davomida — xabar ham, Trello tarixi ham yo'q
        assert asyncio.run(job.run_daily(Bot(), Trello)) == 1 and calls == [("send", 500)], calls  # ertalab 09:00
        calls.clear()
        # birinchi xabar hali ketmagan + nom o'zgartirish rad etildi: yuborilgani saqlanadi,
        # keyingi yurishda QAYTA yuborilmaydi (oldin har 5 daqiqada qayta ketardi)
        fail_rename = True
        rows[0].signature = None
        card["name"] = "2700 Ali aka Chilonzor kuxnya ( Jasur ) 03.11 - 07.12"
        assert run() == 1 and calls == [("send", 500), ("rename", card["name"])], calls
        calls.clear()
        assert run() == 0 and calls == [("rename", card["name"])], calls
        fail_rename = False
        calls.clear()
        moves.append({"date": now.isoformat(), "data": {"listAfter": {"name": "yopilgan zakazlar(punkti kop zakazlar)"}}})
        card["idList"] = "L2"
        card["name"] = "2700 Ali aka Chilonzor kuxnya ( Jasur ) 03.11 - 10.12"
        assert run() == 1 and calls == [("send", 500), ("rename", card["name"]), ("close", 500)], calls
        calls.clear()
        assert run() == 0 and calls == []                       # tugagan — boshqa yuborilmaydi
        # tugagan zakazga keyin yangi karta (ostatka) — o'sha topic qayta ochiladi
        old_id = card["id"]
        card["id"] = cid(now - timedelta(minutes=5), 7)
        card["name"] = "2700 Ali aka Chilonzor OSTATKA ( Jasur ) 03.11 - 10.12"
        card["idList"] = "L1"
        moves[:] = moves[:1]
        assert run() == 1 and calls == [("reopen", 500), ("send", 500)], calls
        calls.clear()
        rows[:] = [r for r in rows if r.card_id == old_id]
        # yangi karta hozirgina ochilgan (polniy uy kelayotgan bo'lishi mumkin) — kutiladi
        rows.clear()
        card["id"] = cid(now - timedelta(minutes=1))
        card["name"] = "2701 Vali aka Yunusobod shkaf ( Jasur ) 03.11 - 10.12"
        assert run() == 0 and calls == [] and rows == []
        assert photos and None not in photos, photos  # hammasi rasm, matn zaxirasi ishlatilmagan

        # korpus + keyin GIPLAB'da nusxalangan FASAD — bitta zakaz, bitta rasm
        rows.clear()
        korpus = {"id": cid(now - timedelta(minutes=10), 20), "name": "2702 Gul opa Sergili shkaf ( Jasur ) 03.11 - 10.12",
                  "labels": [], "closed": False, "idList": "L1"}
        board[:] = [korpus]
        assert run() == 1 and calls == [("topic", korpus["name"]), ("send", 500)], calls
        calls.clear()
        fasad = dict(korpus, id=cid(now - timedelta(minutes=5), 21), name="FASAD " + korpus["name"])
        board.append(fasad)
        assert run() == 0 and calls == [], calls                # qo'shilgan FASAD kun davomida alohida xabar chiqarmaydi
        assert len(rows) == 2 and rows[1].thread_id == 500 and rows[1].signature is not None
        history_calls.clear()
        assert run() == 0 and history_calls == []               # ... va keyin har 5 daqiqada tarix so'ramaydi
        assert asyncio.run(job.run_daily(Bot(), Trello)) == 1 and calls == [("send", 500)], calls  # ertalab: 2 karta — 1 rasm
        calls.clear()
        moves.append({"date": now.isoformat(), "data": {"listAfter": {"name": "yopilgan zakazlar(punkti kop zakazlar)"}}})
        korpus["idList"] = "L2"
        assert run() == 0 and calls == []                       # korpus skladda, FASAD hali yo'q — zakaz tugamagan
        fasad["idList"] = "L2"
        assert run() == 1 and calls == [("send", 500), ("close", 500)], calls
        assert all(r.finished_at for r in rows)
        assert dms == []                                        # kamchilik yo'q — nazoratchiga xabar ham yo'q

        # web panel: karta ko'chdi — tahlil darhol yangilanadi, guruhga xabar YO'Q; o'zgarmasa tarix so'ralmaydi
        def stamp(sec):
            return (now + timedelta(seconds=sec)).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        live = lambda: asyncio.run(job.run_live(Bot(), Trello))
        rows.clear()
        calls.clear()
        job._live_since = None
        job._dirty.clear()
        moves[:] = moves[:1]
        order = dict(korpus, id=cid(now - timedelta(minutes=10), 40), idList="L1",
                     name="2706 Olim aka Sergili shkaf ( Jasur ) 03.11 - 10.12")
        board[:] = [order]
        assert run() == 1 and rows[0].view["current"] == "KONTROL", rows
        calls.clear()
        history_calls.clear()
        assert live() == 0 and history_calls == [] and calls == []
        moves.append({"date": stamp(-60), "data": {"listAfter": {"name": "Abdulloh kroy chizish 24 soat"}}})
        board_actions.append({"date": stamp(-60), "data": {"card": {"id": order["id"]}}})
        assert live() == 1 and rows[0].view["current"] == "KROY", rows[0].view["current"]
        assert calls == [], calls
        history_calls.clear()
        assert live() == 0 and history_calls == [] and not job._dirty  # bir hodisa ikki marta hisoblanmaydi
        # bitta zakaz xatosi yo'qolmaydi: keyingi 5 daqiqalik yurishda qayta hisoblanadi
        good_history = job._history

        async def bad_history(*_a):
            raise RuntimeError("Trello 429")
        job._history = bad_history
        moves.append({"date": stamp(-30), "data": {"listAfter": {"name": "material kegan ishlab chiqarish 72"}}})
        board_actions.append({"date": stamp(-30), "data": {"card": {"id": order["id"]}}})
        try:
            assert live() == 1 and rows[0].view["current"] == "KROY" and job._dirty == {order["id"]}
        finally:
            job._history = good_history
        assert run() == 0 and rows[0].view["current"] == "RASPIL" and not job._dirty and calls == []
        # Trello javob bermadi — hodisa o'tkazib yuborilmaydi
        board_actions.append({"date": stamp(-10), "data": {"card": {"id": order["id"]}}})
        trello_down = True
        assert live() is None
        trello_down = False
        down_calls.clear()
        assert live() == 1

        # nazoratchiga: formati buzuq karta (topic ochilmaydi), botda yo'q Trello odami; sana listidagi nusxa — zakaz emas
        rows.clear()
        calls.clear()
        good = dict(korpus, id=cid(now - timedelta(minutes=10), 30), name="2703 Ali aka Olmazor shkaf ( Jasur ) 03.11 - 10.12",
                    idList="L1")
        broken = dict(good, id=cid(now - timedelta(minutes=10), 31), name="2704 Vali aka Sergili shkaf 03.11 - 10.12")
        copy = dict(good, id=cid(now - timedelta(minutes=10), 32), name="2705 Gani aka Chilonzor shkaf ( Jasur ) 03.11 - 10.12",
                    idList="L3")
        board[:] = [good, broken, copy]
        moves[:] = moves[:1] + [{"type": "addMemberToCard", "date": now.isoformat(), "data": {"idMember": "m-x"},
                                 "member": {"id": "m-x", "fullName": "Jama Jamwid"}}]
        assert asyncio.run(job.run_daily(Bot(), Trello)) == 1 and calls == [("topic", good["name"]), ("send", 500)], calls
        assert [r.card_id for r in rows] == [good["id"]]          # formati buzuq va sana listidagi — topicsiz
        assert len(dms) == 1 and dms[0][0] == 999, dms
        text = dms[0][1]
        assert "topic OCHILMADI" in text and broken["name"] in text, text
        assert "sana listiga nusxalangan" in text and copy["name"] in text, text
        assert "Jama Jamwid — zakaz 2703" in text, text
        dms.clear()
        calls.clear()

        # 09:00 da Trello javob bermadi — 6 marta urinadi, keyin nazoratchiga "hisobot ketmadi"
        trello_down = True
        assert asyncio.run(job.run_daily(Bot(), Trello)) == 0 and calls == []
        assert len(dms) == 1 and "UMUMAN ketmadi" in dms[0][1], dms
        assert len(down_calls) == job.DAILY_ATTEMPTS == 6, down_calls  # 30 daqiqa davomida qayta urindi
    finally:
        (job.async_session, job.OrderTopicRepository, job.nazorat_trello_watch_job._resolve_board_id,
         job.settings.order_group_chat_id, job.settings.order_topics_since, job._staff, job._observers,
         job.DAILY_RETRY_SECONDS, job._penalty) = saved
        job._kroy_posts = saved_kroy


def _twin():
    """Bir mijozdan 48 soat ichida 2-zakaz: «bitta zakazmi?» savoli va birlashtirish (2026-11-24)."""
    import asyncio
    from types import SimpleNamespace
    from jobs import order_topics_job as job

    a = "2680 Ali aka Chilonzor kuxnya ( Jasur ) 03.11 - 03.12"
    b = "2681 Ali aka Chilonzor shkaf ( Jasur ) 04.11 - 04.12"
    others = [(10, a, t(3, 11)), (11, "2690 Vali aka Sergili kuxnya ( Jasur ) 03.11 - 03.12", t(3, 11))]
    assert ot.twin_thread(b, t(4, 11), others) == (10, a)
    assert ot.twin_thread(b, t(5, 11, 11), others) is None            # 49 soat — boshqa zakaz
    assert ot.twin_thread(a, t(4, 11), [(10, a, t(3, 11))]) is None    # o'sha raqam (FASAD) — so'ralmaydi
    assert ot.twin_thread(b, t(2, 11), others) is None                 # avvalgisi keyin ochilgan bo'lsa emas
    assert ot.twin_thread("FASAD qopqoq", t(4, 11), others) is None
    # eng birinchisi tanlanadi
    assert ot.twin_thread(b, t(4, 11), [(12, "2679 Ali aka Chilonzor dahliz ( Jasur )", t(3, 11, 8)), *others]) == (12, "2679 Ali aka Chilonzor dahliz ( Jasur )")

    now = datetime.now(timezone.utc)
    rows, calls, threads = [], [], iter([601, 602])

    class Bot:
        async def create_forum_topic(self, chat_id, name):
            return SimpleNamespace(message_thread_id=next(threads))

        async def send_message(self, chat_id, text, message_thread_id=None, reply_markup=None):
            calls.append(("send", chat_id, message_thread_id, text, reply_markup))

        async def delete_forum_topic(self, chat_id, thread_id):
            calls.append(("delete", thread_id))

        async def reopen_forum_topic(self, chat_id, thread_id):
            calls.append(("reopen", thread_id))

    class Session:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def commit(self):
            pass

    class Repo:
        def __init__(self, _s):
            pass

        async def list_all(self):
            return list(rows)

        async def create(self, **kw):
            rows.append(SimpleNamespace(**{"id": len(rows) + 1, "signature": None, "finished_at": None,
                                           "house_key": None, "topic_name": None, **kw}))

        async def update(self, obj, **kw):
            for k, v in kw.items():
                setattr(obj, k, v)

    async def recipients():
        return [7, 8]

    first = {"id": cid(now - timedelta(hours=20)), "name": a, "idList": "L1"}
    second = {"id": cid(now - timedelta(minutes=10), 1), "name": b, "idList": "L1"}
    saved = (job.async_session, job.OrderTopicRepository, job._twin_recipients, job.settings.order_topics_since,
             job.settings.order_group_chat_id)
    job.async_session, job.OrderTopicRepository, job._twin_recipients = Session, Repo, recipients
    job.settings.order_topics_since, job.settings.order_group_chat_id = now - timedelta(days=2), -100
    try:
        asyncio.run(job._open_new_topics(Bot(), -100, [first], rows, now, {}))
        assert calls == [] and [r.thread_id for r in rows] == [601]   # birinchi zakaz — savol yo'q
        asyncio.run(job._open_new_topics(Bot(), -100, [first, second], rows, now, {}))
        asks = [c for c in calls if c[0] == "send"]
        assert [c[1] for c in asks] == [7, 8] and all(c[2] is None for c in asks), calls  # shaxsiy xabar
        assert "2680" in asks[0][3] and "2681" in asks[0][3]
        buttons = [btn.callback_data for btn in asks[0][4].inline_keyboard[0]]
        assert buttons == ["twin:1:602:601", "twin:0:602:601"], buttons
        calls.clear()
        rows[0].signature = "x"
        rows[1].signature, rows[1].topic_name = "y", b
        assert asyncio.run(job.merge_topics(Bot(), 602, 601)) is True
        assert [r.thread_id for r in rows] == [601, 601] and rows[1].signature is None and rows[1].topic_name is None
        assert rows[0].signature == "x" and calls == [("delete", 602)], calls
        assert asyncio.run(job.merge_topics(Bot(), 602, 601)) is False  # ikkinchi bosish — hech narsa
        # birinchi zakaz tugab, topic yopilgan bo'lsa — qayta ochiladi
        calls.clear()
        rows.append(SimpleNamespace(id=3, card_id="c3", order_number="2682", thread_id=603, signature="z",
                                    finished_at=None, house_key=None, topic_name=None))
        rows[0].finished_at = rows[1].finished_at = now
        assert asyncio.run(job.merge_topics(Bot(), 603, 601)) is True
        assert calls == [("reopen", 601), ("delete", 603)], calls
    finally:
        (job.async_session, job.OrderTopicRepository, job._twin_recipients, job.settings.order_topics_since,
         job.settings.order_group_chat_id) = saved


if __name__ == "__main__":
    _twin()
    _kinds()
    _new_orders()
    _issues()
    _plan_topics()
    _render()
    _view()
    _job()
    print("test_order_topics: OK")
