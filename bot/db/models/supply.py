"""Ta'minot moduli, F1 poydevor (2026-12-12, `TZ_Melores_Ezza_platforma.md`,
reja `docs/superpowers/plans/2026-12-12-taminot-f1-poydevor.md`).

Faqat Melores: brand/tenant ustuni yo'q (foydalanuvchi: Ezza keyin nusxa qilinadi).
Zakaz Trello'dan keladi: `supply_orders` `order_topics`dan sinxronlanadi
(`services/supply_service.sync_orders`), raqam bo'yicha bitta qator.
`supply_audit` faqat yoziladi — UPDATE/DELETE'ni DB triggeri rad etadi."""

from datetime import datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import ARRAY, Boolean, DateTime, ForeignKey, Index, Integer, Numeric, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from db.base import TimestampedBase


class SupplyOrder(TimestampedBase):
    __tablename__ = "supply_orders"

    number: Mapped[str] = mapped_column(String(10), unique=True, nullable=False)
    title: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    client: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    seller_name: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # kartadagi "( Ism )" — xom
    seller_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("employees.id", name="fk_supply_orders_seller_id"), nullable=True, index=True
    )
    # admin qo'lda qo'ygan sotuvchini sinxron qaytarib yozmaydi
    seller_manual: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    card_ids: Mapped[list[str]] = mapped_column(ARRAY(String(40)), nullable=False, default=list, server_default="{}")
    stage: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)  # order_topics.view.data.current
    finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class SupplyRole(TimestampedBase):
    """Bitta odamda bir nechta ta'minot roli (TZ §3). `employees.role` o'zgarmaydi."""

    __tablename__ = "supply_roles"
    __table_args__ = (UniqueConstraint("employee_id", "role", name="uq_supply_roles_employee_role"),)

    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE", name="fk_supply_roles_employee_id"), nullable=False
    )
    role: Mapped[str] = mapped_column(String(20), nullable=False)


class SupplyAudit(TimestampedBase):
    __tablename__ = "supply_audit"
    __table_args__ = (Index("ix_supply_audit_entity", "entity", "entity_id"),)

    actor_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("employees.id", name="fk_supply_audit_actor_id"), nullable=True
    )
    actor_label: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)  # web login yoki "tizim"
    entity: Mapped[str] = mapped_column(String(30), nullable=False)
    entity_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    action: Mapped[str] = mapped_column(String(30), nullable=False)
    before: Mapped[Optional[dict]] = mapped_column(JSONB, nullable=True)
    after: Mapped[Optional[dict]] = mapped_column(JSONB, nullable=True)
    reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class CatalogItem(TimestampedBase):
    """Narx katalogi (TZ §6). (tur, nom kichik harfda, birlik) takrorlanmaydi — migratsiyadagi indeks."""

    __tablename__ = "catalog_items"
    __table_args__ = (Index("uq_catalog_items_kind_name_unit", "kind", text("lower(name)"), "unit", unique=True),)

    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    code: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    unit: Mapped[str] = mapped_column(String(10), nullable=False)
    price: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 2), nullable=True)  # NULL = narx yo'q
    supplier: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class CatalogPriceHistory(TimestampedBase):
    __tablename__ = "catalog_price_history"

    item_id: Mapped[int] = mapped_column(
        ForeignKey("catalog_items.id", ondelete="CASCADE", name="fk_catalog_price_history_item_id"), nullable=False,
        index=True,
    )
    old_price: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 2), nullable=True)
    new_price: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 2), nullable=True)
    actor_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("employees.id", name="fk_catalog_price_history_actor_id"), nullable=True
    )
    actor_label: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
