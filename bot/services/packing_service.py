"""Korpus upakovka (2026-12-02, dizayn: docs/superpowers/specs/2026-12-02-korpus-upakovka-design.md).

Oqim:
  1. Bazis operatori zakazning detal ro'yxatini (Excel) Melores Office kanaliga
     tashlaydi -> `read_table` + `parse_rows` -> `save_list` (zakaz raqami fayl nomidan).
  2. Trello'da karta "korpus raspilda tayyor" listiga o'tadi (bo'lim
     `departments.trello_start_list`) -> `card_arrived`: bo'lim holdi ochiladi
     (muddat = o'tgan payt + `default_sla_hours`, 24 soat) va xabar.
  3. Upakovkachi Mini App'da Nanxing birkasidagi QR'ni skanerlaydi -> `scan`.
     QR — oddiy matn: `AA2239_07.005` = zakaz 2239, blok 07, pozitsiya 005.
     Bazis ro'yxatida xuddi shu detal `07-05` ko'rinishida.
  4. Oxirgi dona belgilanganda zakaz qadoqlanadi -> hold yopiladi, ball ESKI
     dvigateldan (`trello_hold_service.close_label_holds`), skaner qilganlarga.

Ikki tur (2026-12-09): "korpus" va "fasad" — bir zakaz raqamida alohida qadoqlanadi.
Fayl turi nomidan (`file_kind`: "fasad"/"фасад" bo'lsa fasad), Trello'dagi tur —
start-listi bor bo'lim nomidan (`department_kind`). Faylda detal kodi ustuni bo'lmasa
(fasad fayli namunasi hali yo'q) ro'yxat o'lcham bo'yicha tuziladi: `block = 0`,
pozitsiya — tartib raqami, QR yo'q, upakovkachi qo'lda belgilaydi.

Bir xil detallar (masalan 4 ta "Бака яшик") bitta kod/QR'ni bo'lishadi —
dona bo'yicha sanaladi (`quantity` / `scanned`). Bitta birkani 4 marta
skanerlashni server ajrata olmaydi; birkaga dona raqami qo'shilganda yopiladi.
"""

import csv
import io
import logging
import re
import xml.etree.ElementTree as ET
import zipfile
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, delete, func, or_, select

from config import settings as app_config
from core.database import async_session
from db.models.department import Department
from db.models.employee import Employee
from db.models.packing import PackingOrder, PackingPart, PackingRating, PackingRecord, PackingScan, PackingSetting
from db.models.task import Task
from db.models.task_assignment import TaskAssignment
from services import notification_service, packing_money as pm, trello_hold_service as holds
from utils.enums import Role, TaskStatus

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------- sof funksiyalar

_LABEL = re.compile(r"(\d{3,6})_(\d{1,3})[.\-](\d{1,4})\s*$")
_CODE = re.compile(r"^\s*(\d{1,3})\s*[-.]\s*(\d{1,4})\s*$")
_ORDER = re.compile(r"(?<!\d)(\d{3,6})(?!\d)")
_FASAD_WORD = re.compile(r"fasad|фасад|shpon|шпон", re.I)  # shpon PDF — Fasad seh uchun (2026-12-09)
_LIST_PDF_WORD = re.compile(r"shpon|шпон|korpus|корпус", re.I)  # Bazis: "…_Шпон.pdf" / "…_Корпус.pdf"
_TOTAL_ROW = re.compile(r"^\s*(итог|всего|jami)", re.I)
KINDS = ("korpus", "fasad")


class UnsupportedFormat(Exception):
    """Fayl turi o'qilmaydi (masalan eski `.xls`)."""


def parse_label(text: str | None) -> tuple[str, int, int] | None:
    """Nanxing birkasidagi QR: "AA2239_07.005" -> ("2239", 7, 5). Zakaz raqami
    oldidagi harflar (AA) e'tiborga olinmaydi."""
    m = _LABEL.search((text or "").strip())
    return (str(int(m.group(1))), int(m.group(2)), int(m.group(3))) if m else None


def parse_code(text) -> tuple[int, int] | None:
    """Bazis pozitsiyasi: "07-05" / "7.5" / "07.005" -> (7, 5)."""
    m = _CODE.match(str(text or ""))
    return (int(m.group(1)), int(m.group(2))) if m else None


def order_number(text: str | None) -> str | None:
    """Fayl yoki karta nomidagi birinchi 3–6 xonali raqam: "AA2239_Бахриддин.xlsx" -> "2239"."""
    m = _ORDER.search(text or "")
    return str(int(m.group(1))) if m else None


def code_text(block: int, position: int) -> str:
    """Bazis kodi "07-05"; kodsiz fayl detali (block 0) — tartib raqami "№5"."""
    return f"№{position}" if block == 0 else f"{block:02d}-{position:02d}"


def file_kind(file_name: str | None) -> str:
    """"FASAD_2644.xlsx" / "2644 фасад.xlsx" / "AA2661_..._Шпон.pdf" -> fasad, qolgani korpus."""
    return "fasad" if _FASAD_WORD.search(file_name or "") else "korpus"


def department_kind(department) -> str:
    """Start-listi bor bo'lim: nomida "fasad" bo'lsa (masalan "Fasad seh") — fasad upakovkasi."""
    return "fasad" if _FASAD_WORD.search(getattr(department, "name", None) or "") else "korpus"


def can_see(assignee_ids, kind: str, employee_id: int, staff_kinds) -> bool:
    """Upakovkachi yoki topshirilgan odam zakazni ko'radimi (admin/rahbar/kuzatuvchi — doim, bu yerga kelmaydi).
    Topshirilgan zakaz (web panel, 2026-12-12) — faqat topshirilganlarga; topshirilmagani — shu turning
    upakovkachilariga (`staff_kinds`: bo'limi turi + admin panelda biriktirilgan turlar)."""
    return employee_id in assignee_ids if assignee_ids else kind in (staff_kinds or ())


def card_kind_ok(kind: str, card_name: str | None) -> bool:
    """FASAD kartasi faqat fasad upakovkasiga, korpus kartasi — korpusga (korpus kartasi ham ba'zan
    "Malyarka sklad"ga tushadi, FASAD kartasi "Korpus sehga keldi"ga — real doska tarixi, 2026-12-12)."""
    return ("fasad" in (card_name or "").lower()) == (kind == "fasad")


def kind_label(kind: str) -> str:
    return "Fasad" if kind == "fasad" else "Korpus"


def _number(value) -> float | None:
    text = str(value or "").strip().replace(",", ".").replace(" ", "")
    try:
        return float(text) if text else None
    except ValueError:
        return None


# Bazis "Ведомость деталей" ustunlari (rus/o'zbek). Birinchi mos kelgani olinadi.
_HEADERS = {
    "code": ("обозначение", "позиция", "поз.", "поз", "№ поз", "pozitsiya", "kod"),
    "name": ("наименование", "название", "деталь", "nomi", "detal"),
    "length": ("длина", "uzunlik", "uzunligi"),
    "width": ("ширина", "eni", "kenglik"),
    "thickness": ("толщина", "qalinlik", "qalinligi"),
    "quantity": ("кол-во", "количество", "кол.", "кол", "soni", "dona"),
    "material": ("материал", "material"),
}


def _match_headers(row: list[str]) -> dict[str, int]:
    cells = [str(c or "").strip().lower() for c in row]
    found: dict[str, int] = {}
    for key, names in _HEADERS.items():
        for i, cell in enumerate(cells):
            if i not in found.values() and any(cell == n or cell.startswith(n) for n in names):
                found[key] = i
                break
    return found


def parse_rows(rows: list[list[str]]) -> tuple[list[dict], int]:
    """Jadvaldan detallar. Sarlavha qatori — "code" va "quantity" ustunlari topilgan
    birinchi qator (Bazis hisobotining tepasida zakaz nomi va h.k. bo'ladi).
    Kodi tanilmagan qatorlar (furnitura, jami, bo'sh) o'tkaziladi va sanaladi.
    Bir xil kod bir necha qatorda kelsa — soni qo'shiladi.

    Kod ustuni umuman bo'lmasa — `_parse_by_size`: "quantity" + "length" + "width".

    ponytail: Excel "07.10" ni son sifatida saqlasa 7.1 bo'lib qoladi va (7, 1)
    deb o'qiladi; Bazis kodni matn sifatida chiqarsa muammo yo'q — haqiqiy fayl
    kelganda tekshiriladi."""
    header_at, columns = None, {}
    for i, row in enumerate(rows):
        columns = _match_headers(row)
        if "code" in columns and "quantity" in columns:
            header_at = i
            break
    if header_at is None:
        return _parse_by_size(rows)

    def cell(row, key):
        index = columns.get(key)
        return row[index] if index is not None and index < len(row) else None

    parts: dict[tuple[int, int], dict] = {}
    skipped = 0
    for row in rows[header_at + 1:]:
        code = parse_code(cell(row, "code"))
        quantity = _number(cell(row, "quantity"))
        if code is None or not quantity or int(quantity) <= 0:  # 0.5 -> int 0: 0 donali detal bo'lmasin
            if any(str(c or "").strip() for c in row):
                skipped += 1
            continue
        if code in parts:
            parts[code]["quantity"] += int(quantity)
            continue
        parts[code] = {
            "block": code[0], "position": code[1],
            "name": str(cell(row, "name") or "").strip()[:255],
            "length": _number(cell(row, "length")),
            "width": _number(cell(row, "width")),
            "thickness": _number(cell(row, "thickness")),
            "material": (str(cell(row, "material") or "").strip()[:120] or None),
            "quantity": int(quantity),
        }
    return sorted(parts.values(), key=lambda p: (p["block"], p["position"])), skipped


def _parse_by_size(rows: list[list[str]]) -> tuple[list[dict], int]:
    """Kodsiz ro'yxat (masalan fasad): har detal — nomi + o'lchami + materiali; bir xillari
    bitta qatorga qo'shiladi. Pozitsiya — birinchi uchragan tartibi (1, 2, …), `block = 0`.
    O'lchamsiz qator (furnitura, jami) o'tkaziladi va sanaladi.

    ponytail: fasad faylining haqiqiy namunasi hali yo'q (2026-12-09) — ustun nomlari
    korpusdagi Bazis'niki deb olindi; namuna kelganda `_HEADERS` shunga to'ldiriladi."""
    header_at, columns = None, {}
    for i, row in enumerate(rows):
        columns = _match_headers(row)
        if {"quantity", "length", "width"} <= columns.keys():
            header_at = i
            break
    if header_at is None:
        raise ValueError("Jadvalda «Обозначение/Позиция» (yoki «Длина» va «Ширина») va «Кол-во» ustunlari topilmadi")

    def cell(row, key):
        index = columns.get(key)
        return row[index] if index is not None and index < len(row) else None

    parts: dict[tuple, dict] = {}
    skipped = 0
    for row in rows[header_at + 1:]:
        name = str(cell(row, "name") or "").strip()
        length, width = _number(cell(row, "length")), _number(cell(row, "width"))
        quantity = _number(cell(row, "quantity"))
        if not length or not width or not quantity or int(quantity) <= 0 or _TOTAL_ROW.match(name):
            if any(str(c or "").strip() for c in row):
                skipped += 1
            continue
        thickness = _number(cell(row, "thickness"))
        material = str(cell(row, "material") or "").strip()[:120] or None
        key = (name.lower(), length, width, thickness, material)
        if key in parts:
            parts[key]["quantity"] += int(quantity)
            continue
        parts[key] = {"block": 0, "position": len(parts) + 1, "name": name[:255], "length": length,
                      "width": width, "thickness": thickness, "material": material, "quantity": int(quantity)}
    return list(parts.values()), skipped


_NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
XLSX_MAX_UNPACKED = 60 * 1024 * 1024


def _column_index(ref: str) -> int:
    index = 0
    for ch in re.match(r"[A-Z]+", ref).group(0):
        index = index * 26 + ord(ch) - 64
    return index - 1


def _read_xlsx(data: bytes) -> list[list[str]]:
    """Birinchi varaq, stdlib bilan (xlsx = zip + XML) — yangi kutubxona kerak emas."""
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = z.namelist()
        # zip bomba: hajm sarlavhadan, o'qishdan OLDIN (sharedStrings ham — audit L-7)
        if sum(z.getinfo(n).file_size for n in names if n == "xl/sharedStrings.xml" or n.startswith("xl/worksheets/")) > XLSX_MAX_UNPACKED:
            raise UnsupportedFormat("Jadval juda katta")
        shared = []
        if "xl/sharedStrings.xml" in names:
            for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", _NS):
                shared.append("".join(t.text or "" for t in si.iter(f"{{{_NS['m']}}}t")))
        sheets = sorted(n for n in names if re.fullmatch(r"xl/worksheets/sheet\d+\.xml", n))
        if not sheets:
            raise UnsupportedFormat("xlsx ichida varaq topilmadi")
        sheet = "xl/worksheets/sheet1.xml" if "xl/worksheets/sheet1.xml" in sheets else sheets[0]
        rows = []
        for row in ET.fromstring(z.read(sheet)).iter(f"{{{_NS['m']}}}row"):
            values: dict[int, str] = {}
            for c in row.findall("m:c", _NS):
                kind, ref = c.get("t"), c.get("r") or ""
                if kind == "inlineStr":
                    text = "".join(t.text or "" for t in c.iter(f"{{{_NS['m']}}}t"))
                else:
                    v = c.find("m:v", _NS)
                    text = v.text if v is not None and v.text is not None else ""
                    if kind == "s" and text:
                        text = shared[int(text)]
                values[_column_index(ref) if ref else len(values)] = text
            if values:
                rows.append([values.get(i, "") for i in range(max(values) + 1)])
        return rows


def is_list_pdf(file_name: str | None) -> bool:
    """Bazis kesish kartasi (PDF): nomida "Шпон" — fasad ro'yxati (2026-12-09), "Корпус" — korpus ro'yxati
    (2026-12-13, foydalanuvchi: "korpus qismi ham xuddi shunaqa"); turi `file_kind()`. Boshqa PDF'lar
    ("…_Размер.pdf", umumiy chizma) olinmaydi."""
    name = file_name or ""
    return name.lower().endswith(".pdf") and bool(_LIST_PDF_WORD.search(name))


# Bazis PDF'i NotoSans shriftini ToUnicode'siz kirill bilan joylaydi (matn "�" bo'lib chiqadi).
# NotoSans'da А..я glif raqami = kod - 614 (0x1AA..0x1E9) — shu oraliqni ToUnicode'ga qo'shamiz.
# ponytail: Ё/ё va o'zbek harflari (Ўғқҳ) bu oraliqda yo'q — nomida bo'lsa "�" bo'lib qoladi.
_NOTO = re.compile(r"^NotoSans(-[A-Za-z]+)?$")
_NOTO_CYRILLIC = b"1 beginbfrange\n<01aa><01e9><0410>\nendbfrange\n"
_PDF_SECTION = re.compile(r"Листовой раскрой:\s*(.+)")
_PDF_ROW = re.compile(r"Поз:\s*\d+\s+Деталь:\s*(.*?)\s+(\d+(?:[.,]\d+)?)\s+(\d+(?:[.,]\d+)?)\s+(\d+)\s+(?:Д\s*а|Н\s*е\s*т)\b", re.S)


def pdf_text(data: bytes) -> str:
    from pypdf import PdfReader  # faqat PDF kelganda yuklanadi

    try:
        reader = PdfReader(io.BytesIO(data))
        pages = []
        for page in reader.pages:
            fonts = (page.get("/Resources") or {}).get("/Font") or {}
            for ref in fonts.values():
                font = ref.get_object()
                base = str(font.get("/BaseFont", "")).lstrip("/").split("+")[-1]
                if _NOTO.match(base) and "/ToUnicode" in font:
                    cmap = font["/ToUnicode"].get_object()
                    raw = cmap.get_data()
                    if _NOTO_CYRILLIC not in raw:
                        cmap.set_data(raw.replace(b"endcmap", _NOTO_CYRILLIC + b"endcmap", 1))
            pages.append(page.extract_text() or "")
    except Exception as exc:  # pypdf buzilgan faylda turli xato beradi
        raise UnsupportedFormat(f"PDF o'qilmadi: {exc}") from exc
    return "\n".join(pages)


def parse_pdf_text(text: str) -> tuple[list[dict], int]:
    """Bazis "Листовой раскрой: <material>" bo'limlari -> "Поз: N Деталь: <nom> <uzunlik> <eni> <soni> Да".
    Kesish kartalari (Karta 1/2 ...) "Поз:"siz — o'tkaziladi. Bir xil detallar (nom+o'lcham+material)
    bitta qatorga qo'shiladi; `block = 0`, pozitsiya — tartib raqami (QR yo'q, qo'lda belgilanadi)."""
    sections = [(m.start(), m.group(1).strip()[:120]) for m in _PDF_SECTION.finditer(text)]
    parts: dict[tuple, dict] = {}
    for m in _PDF_ROW.finditer(text):
        material = next((name for at, name in reversed(sections) if at < m.start()), None)
        name = " ".join(m.group(1).split())[:255]
        length, width, quantity = _number(m.group(2)), _number(m.group(3)), int(m.group(4))
        if not length or not width or quantity <= 0:
            continue
        key = (name.lower(), length, width, material)
        if key in parts:
            parts[key]["quantity"] += quantity
            continue
        parts[key] = {"block": 0, "position": len(parts) + 1, "name": name, "length": length, "width": width,
                      "thickness": None, "material": material, "quantity": quantity}
    return list(parts.values()), 0


def parse_file(file_name: str, data: bytes) -> tuple[list[dict], int]:
    """Ro'yxat fayli -> (detallar, o'tkazilgan qatorlar): shpon/korpus PDF yoki Excel/CSV."""
    if is_list_pdf(file_name):
        return parse_pdf_text(pdf_text(data))
    return parse_rows(read_table(file_name, data))


def read_table(file_name: str, data: bytes) -> list[list[str]]:
    name = (file_name or "").lower()
    if name.endswith(".xlsx"):
        try:
            return _read_xlsx(data)
        except (zipfile.BadZipFile, ET.ParseError, KeyError) as exc:
            raise UnsupportedFormat(f"xlsx o'qilmadi: {exc}") from exc
    if name.endswith(".csv"):
        text = data.decode("utf-8-sig", errors="replace")
        # Excel rus lokalida ";" bilan saqlaydi; csv.Sniffer bo'sh qatorlarda adashadi.
        delimiter = max((";", ",", "\t"), key=text.count)
        return [list(r) for r in csv.reader(io.StringIO(text), delimiter=delimiter)]
    raise UnsupportedFormat("Faqat .xlsx yoki .csv — Excel'da «Сохранить как → Книга Excel (.xlsx)»")


# ---------------------------------------------------------------- baza

@dataclass
class SaveResult:
    order_number: str
    status: str  # created | updated | packed
    kind: str = "korpus"
    kinds: int = 0
    pieces: int = 0
    skipped: int = 0
    removed: int = 0
    packed_now: bool = False


@dataclass
class ScanResult:
    # ok | unknown_code | other_order | not_in_list | all_scanned | packed | not_found | video_needed | not_last
    result: str
    part: dict | None = None
    order: str | None = None
    progress: dict = field(default_factory=dict)
    packed_now: bool = False
    scan_id: int | None = None


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _part_dict(p: PackingPart) -> dict:
    return {
        "id": p.id, "code": code_text(p.block, p.position), "qr": p.block > 0, "name": p.name,
        "length": p.length, "width": p.width, "thickness": p.thickness,
        "material": p.material, "quantity": p.quantity, "scanned": p.scanned,
    }


async def _progress(session, order_id: int) -> dict:
    total, done = (await session.execute(
        select(func.coalesce(func.sum(PackingPart.quantity), 0), func.coalesce(func.sum(PackingPart.scanned), 0))
        .where(PackingPart.order_id == order_id)
    )).one()
    return {"total": int(total), "done": int(done)}


async def _lock_order(session, *, order_id: int | None = None, number: str | None = None, kind: str = "korpus"):
    query = select(PackingOrder).with_for_update()
    query = query.where(PackingOrder.id == order_id) if order_id is not None else query.where(
        PackingOrder.order_number == number, PackingOrder.kind == kind)
    return (await session.execute(query)).scalar_one_or_none()


async def _get_or_create(session, number: str, kind: str = "korpus") -> PackingOrder:
    order = await _lock_order(session, number=number, kind=kind)
    if order is None:
        order = PackingOrder(order_number=number, kind=kind)
        session.add(order)
        await session.flush()
        order = await _lock_order(session, order_id=order.id)
    return order


def _round(value) -> float | None:
    return None if value is None else round(float(value), 1)


def _part_key(part) -> tuple:
    """Qayta tashlangan ro'yxatda detal qaysi eski qatorga mos: kodli (QR) — blok+pozitsiya; kodsiz
    (shpon PDF, o'lchamli Excel) — mazmuni, chunki pozitsiya faqat fayldagi tartib: tepaga bitta detal
    qo'shilsa hammasi siljib, belgilangan donalar boshqa detallarga o'tib qolardi (2026-12-12 audit)."""
    get = part.get if isinstance(part, dict) else (lambda k: getattr(part, k))
    if get("block"):
        return get("block"), get("position")
    return (0, (get("name") or "").lower(), _round(get("length")), _round(get("width")),
            _round(get("thickness")), get("material") or None)


async def save_list(bot, number: str, file_name: str, parts: list[dict], skipped: int = 0,
                    kind: str = "korpus") -> SaveResult:
    """Ro'yxatni saqlaydi. Qayta tashlansa — kod bo'yicha yangilanadi, skanerlar
    saqlanadi (soni yangi `quantity`dan oshsa oxirgilari o'chadi), ro'yxatdan
    chiqqan detal o'chadi. Qadoqlangan zakazga yangi ro'yxat qabul qilinmaydi."""
    async with async_session() as session:
        order = await _get_or_create(session, number, kind)
        if order.packed_at is not None:
            await session.rollback()
            return SaveResult(number, "packed", kind)
        existing: dict[tuple, PackingPart] = {}
        doubles = []
        for p in (await session.scalars(select(PackingPart).where(PackingPart.order_id == order.id)
                                        .order_by(PackingPart.id).with_for_update())).all():
            key = _part_key(p)
            if key in existing:  # eski yuklashdan qolgan bir xil mazmunli qator — bittasi qoladi
                doubles.append(p)
            else:
                existing[key] = p
        status = "updated" if existing or order.list_uploaded_at else "created"
        wanted = {_part_key(p): p for p in parts}
        removed = 0
        for part in [*doubles, *(part for code, part in existing.items() if code not in wanted)]:
            await session.delete(part)
            removed += 1
        await session.flush()  # o'chganlarning pozitsiyasi bo'shasin
        kept_codeless = [p for code, p in existing.items() if code in wanted and p.block == 0]
        for part in kept_codeless:  # pozitsiya qayta raqamlanadi — (zakaz, blok, pozitsiya) noyobligi to'qnashmasin
            part.position = -part.id
        if kept_codeless:
            await session.flush()
        for code, data in wanted.items():
            part = existing.get(code)
            if part is None:
                session.add(PackingPart(order_id=order.id, scanned=0, **data))
                continue
            for key, value in data.items():
                setattr(part, key, value)
            if part.scanned > part.quantity:
                extra = (await session.scalars(
                    select(PackingScan.id).where(PackingScan.part_id == part.id)
                    .order_by(PackingScan.scanned_at.desc(), PackingScan.id.desc())
                    .limit(part.scanned - part.quantity))).all()
                await session.execute(delete(PackingScan).where(PackingScan.id.in_(extra)))
                part.scanned = part.quantity
        order.list_file_name = (file_name or "")[:255]
        order.list_uploaded_at = _now()
        await session.flush()
        progress = await _progress(session, order.id)
        await session.commit()
    # Qadoqlash endi faqat «Tayyor» bilan (`finish`) — ro'yxat qayta tashlanib hammasi belgilangan bo'lib qolsa ham.
    return SaveResult(number, status, kind, kinds=len(parts), pieces=progress["total"],
                      skipped=skipped, removed=removed)


# Fasad hali bo'yoqda quriyapti — upakovkachilarga faqat oldindan xabar (2026-12-21, foydalanuvchi: "qurishda listiga
# faqat ogohlantirish borsin"): muddat va ball yo'q, ular «Malyarka sklad»da (`trello_start_list`) boshlanadi.
# ponytail: list so'zi kodda — boshqa list ham kerak bo'lsa, packing_settings'ga ustun qilib chiqarish.
DRYING_LIST = "malyarka qurishda"


def is_drying_list(list_name: str | None) -> bool:
    return DRYING_LIST in (list_name or "").lower()


async def card_drying(bot, *, card_name: str) -> list[int]:
    """FASAD kartasi «malyarka qurishda turgan zakazlar»ga o'tdi — ogohlantirish. Kimga: zakaz web paneldan
    topshirilgan bo'lsa — o'shalarga, aks holda «Fasad upakovka» bo'limiga (`label_staff`) + qo'shimcha
    upakovkachilarga (`packer_ids`). Qadoqlangan zakaz yoki korpus kartasi — hech narsa. Qaytaradi: kimlarga."""
    number = order_number(card_name)
    if number is None or not card_kind_ok("fasad", card_name):
        return []
    dept_ids = [d.id for d in await holds.start_list_departments() if department_kind(d) == "fasad"]
    async with async_session() as session:
        order = await session.scalar(select(PackingOrder).where(PackingOrder.order_number == number,
                                                                PackingOrder.kind == "fasad"))
        if order is not None and order.packed_at is not None:
            return []
        staff = list(order.assignee_ids) if order is not None and order.assignee_ids else []
        if not staff:
            rows = (await session.execute(select(Employee.id, Employee.role).where(
                Employee.department_id.in_(dept_ids), Employee.is_active,
                Employee.role.in_([Role.WORKER, Role.BRIGADIER])))).all() if dept_ids else []
            extra = (await _settings(session, "fasad")).packer_ids
            staff = list(dict.fromkeys([*holds.label_staff(rows), *(await session.scalars(
                select(Employee.id).where(Employee.id.in_(extra), Employee.is_active))).all()]))
        pieces = (await _progress(session, order.id))["total"] if order is not None else 0
    if not staff:
        logger.info("packing: %s quriyapti — ogohlantirish uchun upakovkachi yo'q", card_name)
        return []
    await notification_service.notify_packing_soon(bot, staff, title=card_name, pieces=pieces)
    return staff


async def card_arrived(bot, *, card_id: str, card_name: str, at: datetime, department) -> int | None:
    """Karta upakovka bo'limining start-listiga o'tdi: bo'lim holdi + xabar.
    Zakaz allaqachon qadoqlangan yoki holdi ochiq bo'lsa — hech narsa.
    Turi — bo'limdan (`department_kind`): "Fasad seh" -> fasad zakazi."""
    number = order_number(card_name)
    kind = department_kind(department)
    if number is None:
        logger.warning("packing: karta nomida zakaz raqami yo'q (%s)", card_name)
        return None
    if not card_kind_ok(kind, card_name):
        logger.info("packing: %s kartasi %s upakovka listiga tushdi — olinmadi (%s)",
                    "FASAD" if kind == "korpus" else "korpus", kind, card_name)
        return None
    async with async_session() as session:
        order = await _get_or_create(session, number, kind)
        if order.packed_at is not None:
            await session.rollback()
            return None
        if order.task_id is not None:
            task = await session.get(Task, order.task_id)
            if task is not None and task.status != TaskStatus.COMPLETED:
                await session.rollback()
                return None
        await session.commit()
    task_id = await holds.open_label_hold(card_id=card_id, card_name=card_name, department=department,
                                          started_at=at, card_due=None)
    async with async_session() as session:
        order = await _lock_order(session, number=number, kind=kind)
        order.trello_card_id, order.card_name = card_id, card_name[:255]
        order.arrived_at = order.arrived_at or at
        if task_id is not None:
            order.task_id = task_id
            # topshirilganlar yoki bo'lim + biriktirilgan upakovkachilar — muddat/xabar shularga
            await _sync_hold_staff(session, order)
        progress = await _progress(session, order.id)
        await session.commit()
    if task_id is not None:
        await notification_service.notify_packing_arrived(bot, task_id, has_list=progress["total"] > 0,
                                                          pieces=progress["total"])
    return task_id


async def _sync_hold_staff(session, order: PackingOrder) -> None:
    """Ochiq holdning ijrochilari = topshirilganlar, topshirilmagan bo'lsa bo'limning odatdagilari
    (`label_staff`) — "muddat yaqin/o'tdi" xabarlari shularga boradi. Ball baribir belgilaganlarga (`_finish`)."""
    task = await session.get(Task, order.task_id) if order.task_id else None
    if task is None or task.status == TaskStatus.COMPLETED:
        return
    extra = (await _settings(session, order.kind)).packer_ids
    staff = list(order.assignee_ids) or list(dict.fromkeys([
        *holds.label_staff((await session.execute(select(Employee.id, Employee.role).where(
            Employee.department_id == task.current_department_id, Employee.is_active,
            Employee.role.in_([Role.WORKER, Role.BRIGADIER])))).all()),
        *(await session.scalars(select(Employee.id).where(Employee.id.in_(extra), Employee.is_active))).all()]))
    await session.execute(delete(TaskAssignment).where(TaskAssignment.task_id == task.id))
    for employee_id in staff:
        session.add(TaskAssignment(task_id=task.id, employee_id=employee_id))


async def _settings(session, kind: str) -> PackingSetting:
    row = await session.scalar(select(PackingSetting).where(PackingSetting.kind == kind))
    return row if row is not None else PackingSetting(kind=kind, unit="m2", base_price=0, price_sized=0,
                                                      price_block_qr=0, price_block_check=0, fast_hours=24,
                                                      slow_hours=72, fast_bonus=500, slow_penalty=500, rating_bonus=500,
                                                      rating_bad=500, checklist=[], done_list=None, packer_ids=[])


SETTING_FIELDS = ("unit", "base_price", "price_sized", "price_block_qr", "price_block_check", "fast_hours",
                  "slow_hours", "fast_bonus", "slow_penalty", "rating_bonus", "rating_bad", "checklist", "done_list")


async def public_settings() -> dict:
    """Mini App uchun: tur -> narx/muddat qoidalari va sifat nazorati ro'yxati (upakovkachilar ro'yxati emas)."""
    async with async_session() as session:
        return {kind: {f: getattr(await _settings(session, kind), f) for f in SETTING_FIELDS} for kind in KINDS}


async def packer_kinds(employee_id: int, department) -> set[str]:
    """Xodim qaysi turning upakovkachisi: bo'limi (start-listi bor bo'lsa) + admin panelda biriktirilgani."""
    kinds = {department_kind(department)} if department is not None and department.trello_start_list else set()
    async with async_session() as session:
        kinds |= set((await session.scalars(select(PackingSetting.kind)
                                            .where(PackingSetting.packer_ids.any(employee_id)))).all())
    return kinds


async def set_mode(order_id: int, mode: str) -> str:
    """Korpus: «Blokli yoki razmerli?» javobi. Qadoqlanguncha o'zgartirsa bo'ladi. ok | not_found | packed | bad_mode."""
    if mode not in pm.MODES:
        return "bad_mode"
    async with async_session() as session:
        order = await _lock_order(session, order_id=order_id)
        if order is None:
            return "not_found"
        if order.kind != "korpus":
            return "bad_mode"
        if order.packed_at is not None:
            return "packed"
        order.corpus_mode = mode
        await session.commit()
    return "ok"


async def assign(bot, order_id: int, employee_ids: list[int]) -> tuple[str, list[int]]:
    """Web panel: zakazni kimga topshirish (bo'sh ro'yxat = bo'limning hammasiga qaytadi). Faqat faol ishchi/brigadir,
    istalgan bo'limdan — Fasad seh (mebel: Shpon/Shkurka/Kraska) ishchilari ham (2026-12-13, foydalanuvchi): ular
    Nazorat Trello zakazini qadoqlaydi, mebel oqimiga tegilmaydi. Yangi qo'shilganlarga xabar.
    Qaytaradi: (ok | not_found | packed | bad_employee, yangi qo'shilganlar)."""
    ids = list(dict.fromkeys(employee_ids))
    async with async_session() as session:
        order = await _lock_order(session, order_id=order_id)
        if order is None:
            return "not_found", []
        if order.packed_at is not None:
            return "packed", []
        if ids:
            found = (await session.execute(
                select(Employee.id).where(Employee.id.in_(ids), Employee.is_active,
                                          Employee.role.in_([Role.WORKER, Role.BRIGADIER])))).scalars().all()
            if set(found) != set(ids):
                return "bad_employee", []
        added = [i for i in ids if i not in order.assignee_ids]
        order.assignee_ids = ids
        await _sync_hold_staff(session, order)
        await session.commit()
    if added:
        await notification_service.notify_packing_assigned(bot, order_id, added)
    return "ok", added


async def has_assigned(employee_id: int, open_only: bool = True) -> bool:
    """Xodimga topshirilgan zakaz bormi — bo'limdan tashqaridagi odamga ham «Upakovka» ochiladi."""
    query = select(PackingOrder.id).where(PackingOrder.assignee_ids.any(employee_id))
    if open_only:
        query = query.where(PackingOrder.packed_at.is_(None))
    async with async_session() as session:
        return (await session.scalar(query.limit(1))) is not None


async def assigned_kinds(employee_id: int) -> set[str]:
    """Xodimga topshirilgan ochiq zakazlar turlari — bo'limdan tashqaridagi odamga ham shu tab ochiladi."""
    async with async_session() as session:
        return set((await session.scalars(select(PackingOrder.kind).distinct().where(
            PackingOrder.assignee_ids.any(employee_id), PackingOrder.packed_at.is_(None)))).all())


async def order_access(order_id: int) -> tuple[str, list[int]] | None:
    async with async_session() as session:
        row = (await session.execute(select(PackingOrder.kind, PackingOrder.assignee_ids)
                                     .where(PackingOrder.id == order_id))).one_or_none()
    return (row[0], list(row[1])) if row else None


async def _add_scan(bot, *, order_id: int, employee_id: int, code: str, manual: bool,
                    part_id: int | None = None, label=None) -> ScanResult:
    async with async_session() as session:
        order = await _lock_order(session, order_id=order_id)
        if order is None:
            return ScanResult("not_found")
        if order.packed_at is not None:
            return ScanResult("packed", progress=await _progress(session, order.id))
        query = select(PackingPart).where(PackingPart.order_id == order.id).with_for_update()
        if part_id is not None:
            query = query.where(PackingPart.id == part_id)
        else:
            if label[0] != order.order_number:
                return ScanResult("other_order", order=label[0], progress=await _progress(session, order.id))
            if label[1] == 0:  # block 0 — kodsiz fayl detali, unga QR yo'q
                return ScanResult("not_in_list", progress=await _progress(session, order.id))
            # ponytail: korpus va fasad birkasi bir xil raqamli bo'lsa QR matnidan ajratib bo'lmaydi —
            # fasad birkasi namunasi kelganda tekshiriladi (hozir fasad faylida kod yo'q deb olingan).
            query = query.where(PackingPart.block == label[1], PackingPart.position == label[2])
        part = (await session.execute(query)).scalar_one_or_none()
        if part is None:
            return ScanResult("not_in_list", progress=await _progress(session, order.id))
        if part.scanned >= part.quantity:
            return ScanResult("all_scanned", part=_part_dict(part), progress=await _progress(session, order.id))
        row = PackingScan(part_id=part.id, employee_id=employee_id, code=(code or "")[:60],
                          manual=manual, scanned_at=_now())
        session.add(row)
        part.scanned += 1
        await session.flush()
        result = ScanResult("ok", part=_part_dict(part), progress=await _progress(session, order.id), scan_id=row.id)
        await session.commit()
    # Hammasi belgilansa ham zakaz o'zi yopilmaydi — upakovkachi «Tayyor»ni bosadi (`finish`, TZ 2026-12-12).
    return result


async def scan(bot, order_id: int, employee_id: int, code: str) -> ScanResult:
    label = parse_label(code)
    if label is None:
        return ScanResult("unknown_code")
    return await _add_scan(bot, order_id=order_id, employee_id=employee_id, code=code, manual=False, label=label)


async def mark(bot, order_id: int, part_id: int, employee_id: int) -> ScanResult:
    """Qo'lda belgilash (Mini App'da "Qo'lda" rejimi yoki kodsiz detal) — `manual` bilan
    alohida yoziladi, rahbar va web panel qo'lda belgilanganlarni alohida ko'radi."""
    return await _add_scan(bot, order_id=order_id, employee_id=employee_id, code="", manual=True, part_id=part_id)


async def finish(bot, order_id: int, employee_id: int, video: tuple[str, str] | None = None) -> str:
    """«Tayyor» (korpus) / «100% o'raldi» (fasad), TZ 2026-12-12: zakaz qadoqlandi, pul yoziladi, karta
    Trello'da keyingi listga o'tadi. Qaytaradi: ok | not_found | packed | incomplete | no_list | no_mode | video_needed.

    Hamma dona belgilangan bo'lishi shart. Ro'yxatsiz zakaz faqat narx birligi m² bo'lmasa (m²ni o'lchamsiz
    hisoblab bo'lmaydi). Har zakaz — faqat paket videosi bilan (rahbarga boradi; 2026-12-12, foydalanuvchi:
    "faqat videoxabar yoki video"; 2026-12-15: QR bilan skanerlangani ham — "bunda ham video so'ralsin").
    `video` = ("video_note" | "video", Telegram file_id)."""
    async with async_session() as session:
        order = await _lock_order(session, order_id=order_id)
        if order is None:
            return "not_found"
        if order.packed_at is not None:
            return "packed"
        progress = await _progress(session, order.id)
        if progress["total"] == 0 and (await _settings(session, order.kind)).unit == "m2":
            return "no_list"
        if progress["done"] < progress["total"]:
            return "incomplete"
        if order.kind == "korpus" and order.corpus_mode is None:
            return "no_mode"
        if video is None:
            return "video_needed"
        order.packed_at = _now()
        await session.commit()
    await _finish(bot, order_id, video=video, finisher_id=employee_id)
    return "ok"


# Paket videosi Telegram CHATIDA keladi (Mini App videoxabar yozolmaydi). «Tayyor» bosilganda video kerak bo'lsa
# ("video_needed") bot shu xodimdan video kutadi: xodim -> (zakaz, vaqt).
# ponytail: jarayon xotirasida — deploy bo'lsa yo'qoladi, xodim «Tayyor»ni qayta bosadi (bot shuni aytadi).
VIDEO_WAIT = timedelta(hours=1)
_video_wait: dict[int, tuple[int, datetime]] = {}


def waiting_video() -> bool:
    return bool(_video_wait)


def pending_video(employee_id: int) -> int | None:
    wait = _video_wait.get(employee_id)
    if wait is None or _now() - wait[1] > VIDEO_WAIT:
        _video_wait.pop(employee_id, None)
        return None
    return wait[0]


def drop_video_wait(employee_id: int) -> None:
    _video_wait.pop(employee_id, None)


async def decide_video(order_id: int, employee_id: int, decision: str | None = None) -> tuple[str, dict | None]:
    """Paket videosini tasdiqlash ("ok") yoki rad etish ("no") — 2026-12-15, foydalanuvchi: kim birinchi bossa, o'sha
    hal qiladi. `decision=None` — faqat tekshiradi (rad etishdan oldin sabab so'rash uchun). Qaytaradi (holat, review):
    ok | not_found | not_allowed (video unga yuborilmagan) | decided (boshqa birov allaqachon hal qilgan).

    Rad etilsa zakaz qayta ochiladi (foydalanuvchi, 2026-12-15): «qadoqlandi» olinadi, pul yozuvi o'chadi, belgilar va
    Trello kartasi joyida qoladi; ishchi qayta o'rab «Tayyor» + yangi video. Rad etilgan zakazning puli endi yangi
    video TASDIQLANGANDA yoziladi (`_finish` uni o'tkazib yuboradi). Ball (hold) birinchi yopilishdagicha qoladi."""
    async with async_session() as session:
        order = await _lock_order(session, order_id=order_id)
        review = dict(order.video_review) if order is not None and order.video_review else None
        if review is None:
            return "not_found", None
        if employee_id not in {m[3] for m in review.get("msgs", [])}:
            return "not_allowed", review
        if review.get("decision"):
            return "decided", review
        if decision is None:
            return "ok", review
        review.update(decision=decision, by=employee_id, at=_now().isoformat())
        if decision == "no":
            review["rejections"] = review.get("rejections", 0) + 1
            order.packed_at = None
            await session.execute(delete(PackingRecord).where(PackingRecord.order_id == order.id))
        elif review.get("rejections"):  # avval rad etilgan — pul shu tasdiq bilan yoziladi
            await _write_records(session, order, review.get("finisher"))
        order.video_review = review
        await session.commit()
    return "ok", review


async def request_video(bot, employee, order_id: int) -> None:
    """«Tayyor» bosildi, video kerak — kutamiz va xodimga chatda aytamiz."""
    _video_wait[employee.id] = (order_id, _now())
    async with async_session() as session:
        order = await session.get(PackingOrder, order_id)
    if order is not None and employee.telegram_id:
        await notification_service.notify_packing_video_needed(bot, employee.telegram_id, order_title(order))


def order_title(order: PackingOrder) -> str:
    return order.card_name or f"{'Fasad' if order.kind == 'fasad' else 'Zakaz'} {order.order_number}"


async def undo_scan(scan_id: int, employee) -> str:
    """Belgini bekor qilish: o'zi qo'ygan bo'lsa yoki rahbar/admin. Qadoqlangandan keyin — yo'q.
    Qaytaradi: ok | not_found | forbidden | packed."""
    async with async_session() as session:
        row = await session.get(PackingScan, scan_id)
        if row is None:
            return "not_found"
        # Qulf tartibi skaner bilan bir xil: avval zakaz, keyin detal (teskarisi deadlock berardi)
        order_id = (await session.get(PackingPart, row.part_id)).order_id
        order = await _lock_order(session, order_id=order_id)
        part = await session.get(PackingPart, row.part_id, with_for_update=True, populate_existing=True)
        if order.packed_at is not None:
            return "packed"
        if row.employee_id != employee.id and employee.role not in (Role.ADMIN, Role.SUPERVISOR):
            return "forbidden"
        await session.delete(row)
        part.scanned = max(0, part.scanned - 1)
        await session.commit()
    return "ok"


async def _write_records(session, order: PackingOrder, finisher_id: int | None) -> dict[int, int]:
    """Qadoqlangan zakaz puli (`packing_money`): belgilagan ishchi/brigadirlarga donasi ulushida; hech kim
    belgilamagan bo'lsa (ro'yxatsiz zakaz) — «Tayyor»ni bosganga, u ishchi/brigadir bo'lsa. -> {xodim: dona}"""
    counts = dict((await session.execute(
        select(PackingScan.employee_id, func.count(PackingScan.id))
        .join(PackingPart, PackingPart.id == PackingScan.part_id)
        .join(Employee, Employee.id == PackingScan.employee_id)
        .where(PackingPart.order_id == order.id, Employee.role.in_([Role.WORKER, Role.BRIGADIER]))
        .group_by(PackingScan.employee_id))).all())
    if not counts and finisher_id is not None and await session.scalar(
            select(Employee.id).where(Employee.id == finisher_id, Employee.role.in_([Role.WORKER, Role.BRIGADIER]))):
        counts = {finisher_id: 0}
    if not counts:
        return {}
    s = await _settings(session, order.kind)
    parts = (await session.execute(select(PackingPart.length, PackingPart.width, PackingPart.quantity)
                                   .where(PackingPart.order_id == order.id))).all()
    pieces = sum(q for _, _, q in parts)
    area = pm.area_m2(parts)
    mode = order.corpus_mode if order.kind == "korpus" else None
    money = pm.order_amount(s, order.kind, mode, area, pieces, order.arrived_at, order.packed_at)
    weights = {k: v for k, v in counts.items() if v} or {k: 1 for k in counts}
    base, total = pm.split(money["base"], weights), pm.split(money["total"], weights)
    whole = sum(weights.values())
    await session.execute(delete(PackingRecord).where(PackingRecord.order_id == order.id))
    for employee_id, weight in weights.items():
        session.add(PackingRecord(
            order_id=order.id, employee_id=employee_id, kind=order.kind, corpus_mode=mode,
            started_at=order.arrived_at, completed_at=order.packed_at, area_m2=area, pieces=counts[employee_id],
            share=round(weight / whole, 4), unit=s.unit, base_rate=money["base_rate"], adj_rate=money["adj_rate"],
            time_zone=money["zone"], base_amount=base[employee_id], time_amount=total[employee_id] - base[employee_id],
            amount=total[employee_id]))
    return counts


def pick_done_list(lists: list[dict], current_list_id: str, start_words: list[str],
                   done_list: str | None) -> tuple[str, dict | None]:
    """Kartani qayerga o'tkazish (sof): faqat hozir start listida tursa, nomida `done_list` bor birinchi listga."""
    current = next((l["name"].lower() for l in lists if l["id"] == current_list_id), "")
    if not any(w in current for w in start_words):
        return "not_in_start", None
    target = next((l for l in lists if done_list and done_list.lower() in l["name"].lower()), None)
    return ("moved", target) if target else ("no_target", None)


async def _move_card_done(order: PackingOrder) -> str:
    """Tayyor: Trello'da karta keyingi listga (TZ 2026-12-12 — botning Trello'ga yozadigan yagona joyi
    Nazorat Trello'da). Faqat karta hali upakovka (start) listida tursa; odam allaqachon ko'chirgan bo'lsa
    tegilmaydi. Qaytaradi: moved | no_card | not_in_start | no_target | closed."""
    from trello.client import TrelloClient  # aiohttp sessiyasi faqat shu yerda kerak

    async with async_session() as session:
        s = await _settings(session, order.kind)
        words = [w for d in await holds.start_list_departments() if department_kind(d) == order.kind
                 for w in holds.start_list_words(d)]
    if not order.trello_card_id:
        return "no_card"
    if not s.done_list or not words:
        return "no_target"
    async with TrelloClient(app_config.trello_api_key, app_config.trello_token) as trello:
        card = await trello.get_card(order.trello_card_id)
        if card.get("closed"):
            return "closed"
        lists = await trello._request("GET", f"/boards/{card['idBoard']}/lists",
                                      params={"fields": "name", "filter": "open"})
        status, target = pick_done_list(lists, card["idList"], words, s.done_list)
        if target is None:
            return status
        await trello.move_card_to_list(order.trello_card_id, target["id"])
    return "moved"


async def _finish(bot, order_id: int, video: tuple[str, str] | None = None, finisher_id: int | None = None) -> None:
    """Zakaz qadoqlandi: pul yoziladi, hold ijrochilari belgilaganlarga almashtiriladi va hold eski dvigatel
    bilan yopiladi (kechiksa ball), karta Trello'da keyingi listga o'tadi. Hold yo'q bo'lsa — pul va xabar."""
    for employee_id, wait in list(_video_wait.items()):  # yopilgan zakaz uchun video kutilmasin
        if wait[0] == order_id:
            _video_wait.pop(employee_id, None)
    async with async_session() as session:
        order = await session.get(PackingOrder, order_id)
        if not (order.video_review or {}).get("rejections"):  # rad etilgandan keyin — pul tasdiqda (`decide_video`)
            await _write_records(session, order, finisher_id)
        scanner_ids = list((await session.scalars(
            select(Employee.id).distinct()
            .join(PackingScan, PackingScan.employee_id == Employee.id)
            .join(PackingPart, PackingPart.id == PackingScan.part_id)
            .where(PackingPart.order_id == order_id, Employee.is_active,
                   Employee.role.in_([Role.WORKER, Role.BRIGADIER])))).all())
        if not scanner_ids and finisher_id is not None and await session.scalar(select(Employee.id).where(
                Employee.id == finisher_id, Employee.role.in_([Role.WORKER, Role.BRIGADIER]))):
            scanner_ids = [finisher_id]
        task = await session.get(Task, order.task_id) if order.task_id else None
        open_task = task is not None and task.status != TaskStatus.COMPLETED
        if open_task and scanner_ids:
            # Ball skaner qilganlarga; hech kim skanerlamagan bo'lsa — bo'limning hammasi qoladi.
            await session.execute(delete(TaskAssignment).where(TaskAssignment.task_id == task.id))
            for employee_id in scanner_ids:
                session.add(TaskAssignment(task_id=task.id, employee_id=employee_id))
        await session.commit()
        packed_at, card_id = order.packed_at, order.trello_card_id
        department_id = task.current_department_id if task is not None else None
    if open_task:
        await holds.close_label_holds(bot, card_id, at=packed_at, department_id=department_id)
    try:
        moved = await _move_card_done(order)
    except Exception:  # Trello yiqilsa ham qadoqlash yozilgan — odam kartani qo'lda ko'chiradi
        logger.exception("packing: kartani keyingi listga o'tkazib bo'lmadi (zakaz %s)", order_id)
        moved = "error"
    logger.info("packing: zakaz %s qadoqlandi, Trello: %s", order_id, moved)
    await notification_service.notify_packing_done(bot, order_id, scanner_ids=scanner_ids, had_hold=open_task,
                                                   video=video, moved=moved == "moved", finisher_id=finisher_id)


async def list_orders(state: str = "open", kind: str | None = None,
                      viewer: tuple[int, set] | None = None) -> list[dict]:
    """Ochiq (qadoqlanmagan) yoki oxirgi qadoqlangan zakazlar; `kind` berilsa — faqat shu tur.
    `viewer` = (xodim id, upakovkachi turlari) — faqat u ko'radiganlari (`can_see` bilan bir xil qoida)."""
    async with async_session() as session:
        query = select(PackingOrder, Task).outerjoin(Task, Task.id == PackingOrder.task_id)
        if kind is not None:
            query = query.where(PackingOrder.kind == kind)
        if viewer is not None:
            seen = PackingOrder.assignee_ids.any(viewer[0])
            if viewer[1]:
                seen = or_(seen, and_(func.cardinality(PackingOrder.assignee_ids) == 0,
                                      PackingOrder.kind.in_(sorted(viewer[1]))))
            query = query.where(seen)
        if state == "packed":
            query = query.where(PackingOrder.packed_at.isnot(None)).order_by(PackingOrder.packed_at.desc()).limit(100)
        else:
            query = query.where(PackingOrder.packed_at.is_(None)).order_by(
                PackingOrder.arrived_at.is_(None), PackingOrder.arrived_at, PackingOrder.id)
        rows = (await session.execute(query)).all()
        result = []
        for order, task in rows:
            result.append(await _order_dict(session, order, task))
    return result


async def _order_dict(session, order: PackingOrder, task: Task | None) -> dict:
    progress = await _progress(session, order.id)
    names = dict((await session.execute(select(Employee.id, Employee.full_name)
                                        .where(Employee.id.in_(order.assignee_ids)))).all()) if order.assignee_ids else {}
    area = pm.area_m2((await session.execute(select(PackingPart.length, PackingPart.width, PackingPart.quantity)
                                             .where(PackingPart.order_id == order.id))).all())
    money = None
    if order.packed_at is not None:
        rows = (await session.execute(select(PackingRecord, Employee.full_name)
                                      .join(Employee, Employee.id == PackingRecord.employee_id)
                                      .where(PackingRecord.order_id == order.id))).all()
        rating = await session.scalar(select(PackingRating).where(PackingRating.order_id == order.id))
        money = {
            "total": sum(r.amount for r, _ in rows), "zone": rows[0][0].time_zone if rows else None,
            "people": [{"id": r.employee_id, "name": n, "amount": r.amount, "pieces": r.pieces} for r, n in rows],
            "rating": None if rating is None else {"rating": rating.rating, "amount": rating.amount,
                                                   "at": rating.rated_at.isoformat()},
        }
    return {
        "area_m2": area, "corpus_mode": order.corpus_mode, "money": money,
        "assignee_ids": list(order.assignee_ids),
        "assignees": [{"id": i, "name": names[i]} for i in order.assignee_ids if i in names],
        "id": order.id, "order_number": order.order_number, "kind": order.kind, "card_name": order.card_name,
        "arrived_at": order.arrived_at.isoformat() if order.arrived_at else None,
        "packed_at": order.packed_at.isoformat() if order.packed_at else None,
        "deadline": task.deadline.isoformat() if task is not None and task.deadline else None,
        "status": task.status.value if task is not None else None,
        "has_list": order.list_uploaded_at is not None,
        "list_file_name": order.list_file_name,
        **progress,
    }


async def fasad_progress(numbers: list[str]) -> dict[str, dict]:
    """FASAD upakovka zakazlari holati raqam bo'yicha ("Fasadlar qayerda" ekrani uchun):
    state = "nolist" (Trello'da keldi, ro'yxat yo'q) / "packing" / "packed"; done/total — dona."""
    if not numbers:
        return {}
    async with async_session() as session:
        rows = (await session.execute(
            select(PackingOrder.order_number, PackingOrder.packed_at, PackingOrder.list_uploaded_at,
                   func.coalesce(func.sum(PackingPart.quantity), 0), func.coalesce(func.sum(PackingPart.scanned), 0))
            .outerjoin(PackingPart, PackingPart.order_id == PackingOrder.id)
            .where(PackingOrder.kind == "fasad", PackingOrder.order_number.in_(set(numbers)))
            .group_by(PackingOrder.id))).all()
    return {number: {
        "state": "packed" if packed_at else ("packing" if listed else "nolist"),
        "done": int(done), "total": int(total),
    } for number, packed_at, listed, total, done in rows}


async def order_kind(order_id: int) -> str | None:
    async with async_session() as session:
        return await session.scalar(select(PackingOrder.kind).where(PackingOrder.id == order_id))


async def order_detail(order_id: int) -> dict | None:
    async with async_session() as session:
        order = await session.get(PackingOrder, order_id)
        if order is None:
            return None
        task = await session.get(Task, order.task_id) if order.task_id else None
        data = await _order_dict(session, order, task)
        parts = (await session.scalars(select(PackingPart).where(PackingPart.order_id == order_id)
                                       .order_by(PackingPart.block, PackingPart.position))).all()
        data["parts"] = [_part_dict(p) for p in parts]
        scans = (await session.execute(
            select(PackingScan, PackingPart, Employee.full_name)
            .join(PackingPart, PackingPart.id == PackingScan.part_id)
            .join(Employee, Employee.id == PackingScan.employee_id)
            .where(PackingPart.order_id == order_id)
            .order_by(PackingScan.scanned_at.desc(), PackingScan.id.desc()).limit(100))).all()
        data["scans"] = [{
            "id": s.id, "employee_id": s.employee_id, "employee": name, "manual": s.manual,
            "at": s.scanned_at.isoformat(), "code": code_text(p.block, p.position), "name": p.name,
        } for s, p, name in scans]
        data["manual_count"] = int(await session.scalar(
            select(func.count(PackingScan.id)).join(PackingPart, PackingPart.id == PackingScan.part_id)
            .where(PackingPart.order_id == order_id, PackingScan.manual)) or 0)
    return data


# ---------------------------------------------------------------- brigadir bahosi va hisobot (TZ 2026-12-12)

async def rating_targets(number: str) -> list[dict]:
    """Ustanovkasi tugagan zakazning qadoqlangan upakovkalari (fasad, korpus) — baholash bloklari uchun."""
    async with async_session() as session:
        rows = (await session.execute(
            select(PackingOrder.id, PackingOrder.kind, PackingOrder.card_name, PackingOrder.packed_at,
                   func.string_agg(Employee.full_name, ", "))
            .join(PackingRecord, PackingRecord.order_id == PackingOrder.id)
            .join(Employee, Employee.id == PackingRecord.employee_id)
            .where(PackingOrder.order_number == number, PackingOrder.packed_at.isnot(None))
            .group_by(PackingOrder.id).order_by(PackingOrder.kind))).all()
        rated = set((await session.scalars(select(PackingRating.order_id)
                                           .where(PackingRating.order_id.in_([r[0] for r in rows])))).all())
    return [{"order_id": i, "kind": k, "card_name": c, "packed_at": p, "packers": who}
            for i, k, c, p, who in rows if i not in rated]


async def rate(order_id: int, rating: str, rated_by: int | None, *, replace: bool = False) -> tuple[str, int]:
    """Brigadir bahosi: zakazga bitta (ikkinchisi — "already"); `replace` — admin web panelda tuzatadi.
    Pul baho qo'yilgan oyga. Qaytaradi: (ok | already | not_found | bad_rating, summa)."""
    if rating not in pm.RATINGS:
        return "bad_rating", 0
    async with async_session() as session:
        order = await _lock_order(session, order_id=order_id)
        if order is None or order.packed_at is None:
            return "not_found", 0
        row = await session.scalar(select(PackingRating).where(PackingRating.order_id == order_id))
        if row is not None and not replace:
            return "already", row.amount
        amount = pm.rating_amount(await _settings(session, order.kind), rating)
        now = _now()
        if row is None:
            session.add(PackingRating(order_id=order_id, rated_by=rated_by, rating=rating, amount=amount,
                                      rated_at=now, balance_month=pm.balance_month(now)))
        else:
            row.rating, row.amount, row.rated_by, row.rated_at = rating, amount, rated_by, now
            row.balance_month = pm.balance_month(now)
        await session.commit()
    return "ok", amount


async def report(month, employee_id: int | None = None, kind: str | None = None) -> dict:
    """Oylik hisobot: shu oyda qadoqlanganlar puli + shu oyda qo'yilgan baholar (asl zakaz va qadoqlangan sanasi
    bilan, bo'linishi — o'sha zakazdagi ulushi bo'yicha) + hozir qo'lidagi o'ralmaganlar (`employee_id` bo'lsa)."""
    start, end = pm.month_bounds(month)
    async with async_session() as session:
        query = (select(PackingRecord, PackingOrder.order_number, PackingOrder.card_name, Employee.full_name)
                 .join(PackingOrder, PackingOrder.id == PackingRecord.order_id)
                 .join(Employee, Employee.id == PackingRecord.employee_id)
                 .where(PackingRecord.completed_at >= start, PackingRecord.completed_at < end))
        if employee_id is not None:
            query = query.where(PackingRecord.employee_id == employee_id)
        if kind is not None:
            query = query.where(PackingRecord.kind == kind)
        records = [{
            "order_id": r.order_id, "order_number": num, "card_name": card, "employee_id": r.employee_id,
            "employee": name, "kind": r.kind, "corpus_mode": r.corpus_mode, "packed_at": r.completed_at.isoformat(),
            "hours": round((r.completed_at - r.started_at).total_seconds() / 3600, 1) if r.started_at else None,
            "zone": r.time_zone, "area_m2": r.area_m2, "pieces": r.pieces, "share": r.share,
            "base": r.base_amount, "time": r.time_amount, "amount": r.amount,
        } for r, num, card, name in (await session.execute(query.order_by(PackingRecord.completed_at))).all()]
        rquery = (select(PackingRating, PackingOrder, Employee.full_name)
                  .join(PackingOrder, PackingOrder.id == PackingRating.order_id)
                  .outerjoin(Employee, Employee.id == PackingRating.rated_by)
                  .where(PackingRating.balance_month == month))
        if kind is not None:
            rquery = rquery.where(PackingOrder.kind == kind)
        ratings = []
        for rating, order, rater in (await session.execute(rquery.order_by(PackingRating.rated_at))).all():
            recs = (await session.execute(select(PackingRecord.employee_id, PackingRecord.pieces, Employee.full_name)
                                          .join(Employee, Employee.id == PackingRecord.employee_id)
                                          .where(PackingRecord.order_id == order.id))).all()
            weights = {e: p for e, p, _ in recs if p} or {e: 1 for e, _, _ in recs}
            names = {e: n for e, _, n in recs}
            for emp, amount in pm.split(rating.amount, weights).items() or ():
                if employee_id is None or emp == employee_id:
                    ratings.append({"order_id": order.id, "order_number": order.order_number, "card_name": order.card_name,
                                    "kind": order.kind, "packed_at": order.packed_at.isoformat(), "employee_id": emp,
                                    "employee": names[emp], "rating": rating.rating, "amount": amount,
                                    "rated_at": rating.rated_at.isoformat(), "rated_by": rater})
            if not weights and employee_id is None:
                ratings.append({"order_id": order.id, "order_number": order.order_number, "card_name": order.card_name,
                                "kind": order.kind, "packed_at": order.packed_at.isoformat(), "employee_id": None,
                                "employee": None, "rating": rating.rating, "amount": 0,
                                "rated_at": rating.rated_at.isoformat(), "rated_by": rater})
    people: dict = {}
    for r in records:
        p = people.setdefault(r["employee_id"], {"employee_id": r["employee_id"], "employee": r["employee"],
                                                 "orders": 0, "packing": 0, "time": 0, "rating": 0})
        p["orders"] += 1
        p["packing"] += r["amount"]
        p["time"] += r["time"]
    for r in ratings:
        if r["employee_id"] is None:
            continue
        p = people.setdefault(r["employee_id"], {"employee_id": r["employee_id"], "employee": r["employee"],
                                                 "orders": 0, "packing": 0, "time": 0, "rating": 0})
        p["rating"] += r["amount"]
    for p in people.values():
        p["total"] = p["packing"] + p["rating"]
    unpacked = []
    if employee_id is not None:
        async with async_session() as session:
            department = await session.scalar(select(Department).join(Employee, Employee.department_id == Department.id)
                                              .where(Employee.id == employee_id))
        unpacked = [o for o in await list_orders("open", kind, (employee_id, await packer_kinds(employee_id, department)))
                    if o["arrived_at"]]
    return {"month": month.isoformat()[:7], "records": records, "ratings": ratings, "unpacked": unpacked,
            "people": sorted(people.values(), key=lambda p: -p["total"]),
            "total": sum(p["total"] for p in people.values())}
