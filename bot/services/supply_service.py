"""Ta'minot moduli F1 — zakaz sinxroni, ta'minot rollari, narx katalogi, audit.
Reja: docs/superpowers/plans/2026-12-12-taminot-f1-poydevor.md. Sof qoidalar — `supply_logic`.

Har funksiya o'z sessiyasini ochadi va commit qiladi. `actor` = `(employee_id | None, label)`:
Mini App'dan — xodim, web paneldan — login nomi, sinxrondan — `(None, "tizim")`."""

import logging
import re
from datetime import datetime
from decimal import Decimal

from sqlalchemy import delete, func, select

from core.database import async_session
from db.models import CatalogItem, CatalogPriceHistory, Employee, OrderTopic, SupplyAudit, SupplyOrder, SupplyRole
from services.supply_logic import KINDS, ROLES, UNITS, can_see_order, match_seller, parse_catalog_csv, parse_price
from utils.enums import Role

logger = logging.getLogger(__name__)

SYSTEM = (None, "tizim")
FULL_ROLES = (Role.ADMIN, Role.SUPERVISOR)
CATALOG_FIELDS = ("kind", "code", "name", "unit", "price", "supplier", "is_active", "note")
_SYNCED = ("title", "client", "seller_name", "stage", "card_ids", "finished_at")


def _plain(value):
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat()
    return value


def _audit(session, actor, entity, entity_id, action, before=None, after=None, reason=None):
    session.add(SupplyAudit(
        actor_id=actor[0], actor_label=actor[1], entity=entity, entity_id=entity_id, action=action,
        before={k: _plain(v) for k, v in before.items()} if before is not None else None,
        after={k: _plain(v) for k, v in after.items()} if after is not None else None,
        reason=reason,
    ))


# --- zakazlar ---------------------------------------------------------------------------------------------------


async def _seller_candidates(session) -> list[tuple[int, str]]:
    role_owners = select(SupplyRole.employee_id).where(SupplyRole.role == "seller")
    rows = await session.execute(
        select(Employee.id, Employee.full_name).where(
            Employee.is_active.is_(True), (Employee.role == Role.SELLER) | Employee.id.in_(role_owners)
        )
    )
    return [tuple(r) for r in rows]


def _client(title: str | None) -> str | None:
    # "2684 Abduqodir aka Qozirobod kuxnya  (+FASAD)" -> "Abduqodir aka Qozirobod" (order_template'dagi mijoz kaliti)
    return " ".join(re.sub(r"\(.*", "", title or "").split()[1:4]) or None


async def sync_orders() -> int:
    """`order_topics` -> `supply_orders`, raqam bo'yicha bitta qator. Qaytaradi: nechta qator o'zgardi."""
    async with async_session() as session:
        topics = (await session.execute(
            select(OrderTopic).where(OrderTopic.order_number.is_not(None)).order_by(OrderTopic.updated_at)
        )).scalars().all()
        groups: dict[str, list[OrderTopic]] = {}
        for t in topics:
            groups.setdefault(t.order_number, []).append(t)
        existing = {o.number: o for o in (await session.execute(select(SupplyOrder))).scalars()}
        sellers = await _seller_candidates(session)
        changed = 0
        for number, cards in groups.items():
            view = next((c.view for c in reversed(cards) if c.view), None) or {}
            title = (view.get("title") or "")[:255] or None
            fields = {
                "title": title,
                "client": (_client(title) or "")[:200] or None,
                "seller_name": (view.get("seller") or "")[:100] or None,
                "stage": view.get("current"),
                "card_ids": sorted(c.card_id for c in cards),
                "finished_at": max(c.finished_at for c in cards) if all(c.finished_at for c in cards) else None,
            }
            order = existing.get(number)
            if order is None or not order.seller_manual:
                fields["seller_id"] = match_seller(fields["seller_name"], sellers)
            if order is None:
                order = SupplyOrder(number=number, **fields)
                session.add(order)
                await session.flush()
                _audit(session, SYSTEM, "order", order.id, "create", after=fields)
                changed += 1
                continue
            diff = {k: v for k, v in fields.items() if getattr(order, k) != v}
            if diff:
                for k, v in diff.items():
                    setattr(order, k, v)
                changed += 1
        await session.commit()
    return changed


async def _names(session, ids) -> dict[int, str]:
    ids = {i for i in ids if i}
    if not ids:
        return {}
    return dict((await session.execute(select(Employee.id, Employee.full_name).where(Employee.id.in_(ids)))).all())


def _order_dict(o: SupplyOrder, names: dict[int, str]) -> dict:
    return {
        "id": o.id, "number": o.number, "title": o.title, "client": o.client, "seller_name": o.seller_name,
        "seller_id": o.seller_id, "seller": names.get(o.seller_id), "seller_manual": o.seller_manual,
        "stage": o.stage, "card_ids": o.card_ids, "finished_at": _plain(o.finished_at),
    }


def _visible(viewer: Employee, roles: set[str], order: SupplyOrder) -> bool:
    if viewer.role == Role.SELLER:  # asosiy roli sotuvchi — ta'minot rolisiz ham sotuvchi
        roles = roles | {"seller"}
    return can_see_order(full=viewer.role in FULL_ROLES, roles=roles, employee_id=viewer.id,
                         seller_id=order.seller_id)


async def list_orders(viewer: Employee, state: str = "open") -> list[dict]:
    """state: open (tugamagan) / done / all."""
    async with async_session() as session:
        q = select(SupplyOrder).order_by(SupplyOrder.number.desc())
        if state == "open":
            q = q.where(SupplyOrder.finished_at.is_(None))
        elif state == "done":
            q = q.where(SupplyOrder.finished_at.is_not(None))
        roles = await _roles(session, viewer.id)
        # ponytail: hamma zakaz Python'da filtrlanadi — yuzlab zakazda yetadi, minglab bo'lsa SQL'ga o'tkazish
        orders = [o for o in (await session.execute(q)).scalars() if _visible(viewer, roles, o)]
        names = await _names(session, (o.seller_id for o in orders))
    return [_order_dict(o, names) for o in orders]


async def order_detail(viewer: Employee, order_id: int) -> dict | None:
    async with async_session() as session:
        order = await session.get(SupplyOrder, order_id)
        if order is None or not _visible(viewer, await _roles(session, viewer.id), order):
            return None
        return _order_dict(order, await _names(session, [order.seller_id]))


async def set_order_seller(order_id: int, seller_id: int | None, actor) -> None:
    """Sotuvchini qo'lda qo'yadi (sinxron endi qayta yozmaydi). `None` — avtomatik topishga qaytaradi."""
    async with async_session() as session:
        order = await session.get(SupplyOrder, order_id)
        if order is None:
            raise LookupError(order_id)
        before = {"seller_id": order.seller_id, "seller_manual": order.seller_manual}
        if seller_id is None:
            order.seller_manual = False
            order.seller_id = match_seller(order.seller_name, await _seller_candidates(session))
        else:
            seller = await session.get(Employee, seller_id)
            if seller is None or not seller.is_active:
                raise ValueError("Bunday faol xodim yo'q")
            order.seller_manual, order.seller_id = True, seller_id
        _audit(session, actor, "order", order.id, "seller", before,
               {"seller_id": order.seller_id, "seller_manual": order.seller_manual})
        await session.commit()


# --- rollar -----------------------------------------------------------------------------------------------------


async def _roles(session, employee_id: int) -> set[str]:
    rows = await session.execute(select(SupplyRole.role).where(SupplyRole.employee_id == employee_id))
    return set(rows.scalars())


async def roles_of(employee_id: int) -> set[str]:
    async with async_session() as session:
        return await _roles(session, employee_id)


async def set_roles(employee_id: int, roles: list[str], actor) -> set[str]:
    new = set(roles)
    unknown = new - set(ROLES)
    if unknown:
        raise ValueError(f"Noma'lum rol: {', '.join(sorted(unknown))}")
    async with async_session() as session:
        if await session.get(Employee, employee_id) is None:
            raise LookupError(employee_id)
        old = await _roles(session, employee_id)
        if old != new:
            await session.execute(delete(SupplyRole).where(
                SupplyRole.employee_id == employee_id, SupplyRole.role.in_(old - new)))
            session.add_all(SupplyRole(employee_id=employee_id, role=r) for r in new - old)
            _audit(session, actor, "employee", employee_id, "roles", {"roles": sorted(old)}, {"roles": sorted(new)})
            await session.commit()
    return new


# --- katalog ----------------------------------------------------------------------------------------------------


def _item_dict(item: CatalogItem) -> dict:
    return {"id": item.id, **{f: _plain(getattr(item, f)) for f in CATALOG_FIELDS}}


def _clean_item(data: dict) -> dict:
    out = {}
    for field in CATALOG_FIELDS:
        if field not in data:
            continue
        value = data[field]
        if field == "price":
            try:
                value = parse_price(None if value is None else str(value))
            except ValueError:
                raise ValueError("Narx noto'g'ri") from None
        elif field == "is_active":
            value = bool(value)
        else:
            value = (str(value).strip() if value is not None else "") or None
        out[field] = value
    if "kind" in out and out["kind"] not in KINDS:
        raise ValueError("Noma'lum tur")
    if "unit" in out and out["unit"] not in UNITS:
        raise ValueError("Noma'lum birlik")
    if "name" in out and not out["name"]:
        raise ValueError("Nomi bo'sh")
    return out


async def _duplicate(session, kind, name, unit, item_id) -> bool:
    q = select(CatalogItem.id).where(
        CatalogItem.kind == kind, func.lower(CatalogItem.name) == name.lower(), CatalogItem.unit == unit)
    if item_id is not None:
        q = q.where(CatalogItem.id != item_id)
    return (await session.execute(q)).first() is not None


def _set_price(session, item: CatalogItem, price, actor) -> None:
    session.add(CatalogPriceHistory(item_id=item.id, old_price=item.price, new_price=price,
                                    actor_id=actor[0], actor_label=actor[1]))
    item.price = price


async def save_catalog_item(data: dict, actor, item_id: int | None = None) -> dict:
    fields = _clean_item(data)
    async with async_session() as session:
        if item_id is None:
            if not all(fields.get(f) for f in ("kind", "name", "unit")):
                raise ValueError("Tur, nom va birlik kerak")
            item = CatalogItem(**fields)
            if await _duplicate(session, item.kind, item.name, item.unit, None):
                raise ValueError("Bu nom katalogda bor")
            session.add(item)
            await session.flush()
            _audit(session, actor, "catalog", item.id, "create", after=fields)
        else:
            item = await session.get(CatalogItem, item_id)
            if item is None:
                raise LookupError(item_id)
            diff = {k: v for k, v in fields.items() if getattr(item, k) != v}
            if not diff:
                return _item_dict(item)
            merged = {f: diff.get(f, getattr(item, f)) for f in ("kind", "name", "unit")}
            if diff.keys() & {"kind", "name", "unit"} and await _duplicate(session, *merged.values(), item.id):
                raise ValueError("Bu nom katalogda bor")
            before = {k: getattr(item, k) for k in diff}
            if "price" in diff:
                _set_price(session, item, diff.pop("price"), actor)
            for k, v in diff.items():
                setattr(item, k, v)
            _audit(session, actor, "catalog", item.id, "edit", before, {k: getattr(item, k) for k in before})
        await session.commit()
        return _item_dict(item)


async def import_catalog(text: str, actor) -> dict:
    """CSV -> katalog, bitta tranzaksiyada. Bor element (tur+nom+birlik) — narxi yangilanadi
    (bo'sh narx eskisini o'chirmaydi), yo'q — qo'shiladi."""
    rows, errors = parse_catalog_csv(text)
    added = updated = 0
    async with async_session() as session:
        items = {(i.kind, i.name.lower(), i.unit): i for i in (await session.execute(select(CatalogItem))).scalars()}
        for row in rows:
            item = items.get((row["kind"], row["name"].lower(), row["unit"]))
            if item is None:
                item = CatalogItem(**row)
                session.add(item)
                await session.flush()
                _audit(session, actor, "catalog", item.id, "create", after=row, reason="import")
                added += 1
            elif row["price"] is not None and row["price"] != item.price:
                before = {"price": item.price}
                _set_price(session, item, row["price"], actor)
                _audit(session, actor, "catalog", item.id, "edit", before, {"price": item.price}, reason="import")
                updated += 1
        await session.commit()
    return {"added": added, "updated": updated, "errors": errors}

