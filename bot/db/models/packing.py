"""Korpus upakovka (2026-12-02, `services/packing_service.py`): Bazis'dan
chiqarilgan detal ro'yxati, Nanxing birkasidagi QR skanerlari, kim/qachon.

Zakaz = (raqam, tur): Excel ham, Trello kartasi ham, QR ham shu raqam bilan
bog'lanadi; tur — "korpus" yoki "fasad" (2026-12-09: bir zakazning korpusi va
FASADI bir xil raqamda keladi, ikkalasi alohida qadoqlanadi). Upakovka VAQTI va BALLI bu jadvallarda emas —
ular `tasks` qatorida (bo'lim holdi, `task_id`), eski ball dvigateli bilan."""

from datetime import date, datetime
from typing import Optional

from sqlalchemy import ARRAY, Boolean, Date, DateTime, ForeignKey, Integer, Numeric, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from db.base import TimestampedBase


class PackingOrder(TimestampedBase):
    __tablename__ = "packing_orders"
    __table_args__ = (UniqueConstraint("order_number", "kind", name="uq_packing_orders_number_kind"),)

    order_number: Mapped[str] = mapped_column(String(10), nullable=False)
    kind: Mapped[str] = mapped_column(String(10), nullable=False, default="korpus", server_default="korpus")
    trello_card_id: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    card_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    # upakovka holdi (bo'lim holdi): karta "raspildan chiqdi" listiga o'tganda ochiladi
    task_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("tasks.id", ondelete="SET NULL", name="fk_packing_orders_task_id"), nullable=True
    )
    arrived_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    packed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    list_file_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    list_uploaded_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    # Kimga topshirilgan (web panel, 2026-12-12): bo'sh = bo'limning hammasi; to'ldirilgan = faqat shular
    assignee_ids: Mapped[list[int]] = mapped_column(ARRAY(Integer), nullable=False, default=list, server_default="{}")
    # Korpus: qanday o'raladi (2026-12-12, TZ) — sized (razmerli) | block_qr | block_check (blokli, ptichkali); fasadda NULL
    corpus_mode: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    # Paket videosi tekshiruvi (2026-12-15): tugmali xabarlar + kim tasdiqladi/rad etdi — migratsiya f3a7c9e1b5d8
    video_review: Mapped[Optional[dict]] = mapped_column(JSONB, nullable=True)


class PackingPart(TimestampedBase):
    """Bitta kod (blok-pozitsiya) — bir xil detallar bitta qatorda, `quantity` dona.
    `block = 0` — faylda detal kodi yo'q edi (masalan fasad): pozitsiya = ro'yxatdagi
    tartib raqami, QR yo'q, faqat qo'lda belgilanadi."""

    __tablename__ = "packing_parts"
    __table_args__ = (UniqueConstraint("order_id", "block", "position", name="uq_packing_part_code"),)

    order_id: Mapped[int] = mapped_column(
        ForeignKey("packing_orders.id", ondelete="CASCADE", name="fk_packing_parts_order_id"), nullable=False
    )
    block: Mapped[int] = mapped_column(Integer, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    length: Mapped[Optional[float]] = mapped_column(Numeric(8, 1, asdecimal=False), nullable=True)
    width: Mapped[Optional[float]] = mapped_column(Numeric(8, 1, asdecimal=False), nullable=True)
    thickness: Mapped[Optional[float]] = mapped_column(Numeric(8, 1, asdecimal=False), nullable=True)
    material: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    scanned: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")


class PackingScan(TimestampedBase):
    """Bitta dona belgilandi: kim, qachon, skaner yoki qo'lda (qidiruv orqali)."""

    __tablename__ = "packing_scans"

    part_id: Mapped[int] = mapped_column(
        ForeignKey("packing_parts.id", ondelete="CASCADE", name="fk_packing_scans_part_id"), nullable=False, index=True
    )
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", name="fk_packing_scans_employee_id"), nullable=False
    )
    code: Mapped[str] = mapped_column(String(60), nullable=False, default="")
    manual: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    scanned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class PackingSetting(TimestampedBase):
    """Upakovka narxlari va qoidalari, tur bo'yicha bitta qator (`packing_money` ishlatadi; web panel Sozlamalar
    → «Upakovka»da o'zgaradi). Korpus narxlari: razmerli / blokli-QR / blokli-ptichkali; fasad — `base_price`."""

    __tablename__ = "packing_settings"

    kind: Mapped[str] = mapped_column(String(10), nullable=False, unique=True)
    unit: Mapped[str] = mapped_column(String(10), nullable=False, default="m2", server_default="m2")
    base_price: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    price_sized: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    price_block_qr: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    price_block_check: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    fast_hours: Mapped[int] = mapped_column(Integer, nullable=False, default=24, server_default="24")
    slow_hours: Mapped[int] = mapped_column(Integer, nullable=False, default=72, server_default="72")
    fast_bonus: Mapped[int] = mapped_column(Integer, nullable=False, default=500, server_default="500")
    slow_penalty: Mapped[int] = mapped_column(Integer, nullable=False, default=500, server_default="500")
    rating_bonus: Mapped[int] = mapped_column(Integer, nullable=False, default=500, server_default="500")
    rating_bad: Mapped[int] = mapped_column(Integer, nullable=False, default=500, server_default="500")
    checklist: Mapped[list] = mapped_column(JSONB, nullable=False, default=list, server_default="[]")
    # Tayyor bo'lganda karta shu so'z bor listga o'tadi (start listi — departments.trello_start_list)
    done_list: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    # Bo'limidan qat'i nazar shu turning upakovkachisi (admin panelda biriktiriladi)
    packer_ids: Mapped[list[int]] = mapped_column(ARRAY(Integer), nullable=False, default=list, server_default="{}")


class PackingRecord(TimestampedBase):
    """Qadoqlangan zakaz bo'yicha bir upakovkachining puli (ulushi — belgilagan donasi bo'yicha)."""

    __tablename__ = "packing_records"
    __table_args__ = (UniqueConstraint("order_id", "employee_id", name="uq_packing_records_order_employee"),)

    order_id: Mapped[int] = mapped_column(
        ForeignKey("packing_orders.id", ondelete="CASCADE", name="fk_packing_records_order_id"), nullable=False)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", name="fk_packing_records_employee_id"), nullable=False, index=True)
    kind: Mapped[str] = mapped_column(String(10), nullable=False)
    corpus_mode: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    started_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    area_m2: Mapped[float] = mapped_column(Numeric(10, 3, asdecimal=False), nullable=False, default=0)
    pieces: Mapped[int] = mapped_column(Integer, nullable=False, default=0)  # shu odam belgilagan dona
    share: Mapped[float] = mapped_column(Numeric(6, 4, asdecimal=False), nullable=False, default=1)
    unit: Mapped[str] = mapped_column(String(10), nullable=False)
    base_rate: Mapped[int] = mapped_column(Integer, nullable=False)
    adj_rate: Mapped[int] = mapped_column(Integer, nullable=False)
    time_zone: Mapped[str] = mapped_column(String(10), nullable=False)  # bonus | standard | penalty
    base_amount: Mapped[int] = mapped_column(Integer, nullable=False)
    time_amount: Mapped[int] = mapped_column(Integer, nullable=False)
    amount: Mapped[int] = mapped_column(Integer, nullable=False)


class PackingRating(TimestampedBase):
    """Ustanovka brigadirining upakovka bahosi — zakazga bitta. Pul BAHO oyining balansiga (`balance_month`)."""

    __tablename__ = "packing_ratings"

    order_id: Mapped[int] = mapped_column(
        ForeignKey("packing_orders.id", ondelete="CASCADE", name="fk_packing_ratings_order_id"),
        nullable=False, unique=True)
    rated_by: Mapped[Optional[int]] = mapped_column(
        ForeignKey("employees.id", name="fk_packing_ratings_rated_by"), nullable=True)
    rating: Mapped[str] = mapped_column(String(10), nullable=False)  # bonus | norm | bad
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    rated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    balance_month: Mapped[date] = mapped_column(Date, nullable=False)
