"""Warehouse & accounting routes: stock, movements (receipt/writeoff), finance."""
import re
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime, timezone
import uuid

from database import db, get_current_user

router = APIRouter(tags=["warehouse"])


async def _ensure_admin(user):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")


def _month_range():
    now = datetime.now(timezone.utc)
    start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return start.isoformat(), now.isoformat()


class MovementCreate(BaseModel):
    product_id: str
    type: str  # 'receipt' | 'writeoff'
    quantity: int
    warehouse_id: str
    purchase_price: Optional[float] = None  # receipt: optional, updates product purchase_price
    supplier: Optional[str] = ""  # receipt
    reason: Optional[str] = ""  # writeoff
    comment: Optional[str] = ""


class FinanceEntryCreate(BaseModel):
    type: str  # 'income' | 'expense'
    amount: float
    category: Optional[str] = ""
    comment: Optional[str] = ""
    date: Optional[str] = None  # ISO


# --- Stock ---

# Order states considered as "reserving" stock (placed but not paid / not finalized)
RESERVE_PAYMENT_STATUSES = ["unpaid", "deferred", "awaiting_payment", "awaiting_confirmation"]
RESERVE_EXCLUDE_STATUSES = ["cancelled", "completed", "delivered"]


async def _reserved_by_product():
    """Sum of item quantities across open unpaid/deferred orders, grouped by product."""
    pipeline = [
        {"$match": {
            "payment_status": {"$in": RESERVE_PAYMENT_STATUSES},
            "status": {"$nin": RESERVE_EXCLUDE_STATUSES},
        }},
        {"$unwind": "$items"},
        {"$group": {"_id": "$items.product_id", "qty": {"$sum": "$items.quantity"}}},
    ]
    reserved = {}
    async for row in db.orders.aggregate(pipeline):
        if row.get("_id"):
            reserved[row["_id"]] = int(row.get("qty", 0) or 0)
    return reserved


# ==================== Warehouses & per-warehouse stock ====================

DEFAULT_DELIVERY_SETTINGS = {
    "in_region": {"label": "В наличии в вашем регионе", "color": "#16a34a", "days_min": 1, "days_max": 1},
    "other_region": {"label": "В наличии на другом складе", "color": "#eab308", "days_min": 3, "days_max": 7},
    "out_of_stock": {"label": "Под заказ", "color": "#dc2626", "days_min": 7, "days_max": 21},
}


async def stock_sync_enabled() -> bool:
    doc = await db.settings.find_one({"key": "stock_sync_settings"})
    return ((doc or {}).get("value") or {}).get("stock_sync_enabled", True)


async def default_min_stock() -> int:
    doc = await db.settings.find_one({"key": "warehouse_settings"})
    return int(((doc or {}).get("value") or {}).get("default_min_stock", 5))


def min_threshold(product: dict, default: int) -> int:
    """Per-product minimum, else the shop default. 0 = the product is not tracked."""
    ms = product.get("min_stock")
    return default if ms is None else int(ms)


def low_stock_query(default: int) -> dict:
    own = {"min_stock": {"$gt": 0}, "$expr": {"$lte": ["$stock", "$min_stock"]}}
    return {"$or": [own, {"min_stock": None, "stock": {"$lte": default}}]} if default > 0 else own


async def default_warehouse_id() -> str:
    wh = await db.warehouses.find_one({}, {"_id": 0, "id": 1}, sort=[("created_at", 1)])
    if wh:
        return wh["id"]
    wh = {"id": str(uuid.uuid4()), "name": "Основной склад", "region": "Москва", "address": "", "created_at": datetime.now(timezone.utc).isoformat()}
    await db.warehouses.insert_one(dict(wh))
    return wh["id"]


async def log_movement(product_id: str, mtype: str, quantity: int, stock_before: int, stock_after: int, by: str, **extra):
    product = await db.products.find_one({"id": product_id}, {"_id": 0, "name": 1, "article": 1, "purchase_price": 1}) or {}
    unit_cost = product.get("purchase_price", 0) or 0
    await db.stock_movements.insert_one({
        "id": str(uuid.uuid4()), "product_id": product_id,
        "product_name": product.get("name", ""), "product_article": product.get("article", ""),
        "type": mtype, "quantity": quantity, "delta": stock_after - stock_before,
        "unit_cost": unit_cost, "total_cost": round(quantity * unit_cost, 2),
        "supplier": "", "reason": "", "comment": "",
        "stock_before": stock_before, "stock_after": stock_after,
        "created_at": datetime.now(timezone.utc).isoformat(), "created_by": by,
        **extra,
    })


async def recompute_product_stock(product_id: str):
    """product.stock = sum of per-warehouse quantities; product.stock_regions = regions with qty>0."""
    levels = await db.stock_levels.find({"product_id": product_id}, {"_id": 0}).to_list(2000)
    total = sum(int(l.get("quantity", 0) or 0) for l in levels)
    # card-level prices mirror the cheapest warehouse in stock (sorting, filters, reports)
    priced = sorted((l for l in levels if (l.get("quantity") or 0) > 0 and l.get("price") is not None), key=lambda l: float(l["price"]))
    price_set = {f: priced[0].get(f) for f in ("price", "wholesale_price", "purchase_price", "min_price") if priced[0].get(f) is not None} if priced else {}
    wh_ids = [l["warehouse_id"] for l in levels if (l.get("quantity", 0) or 0) > 0]
    regions: List[str] = []
    if wh_ids:
        whs = await db.warehouses.find({"id": {"$in": wh_ids}}, {"_id": 0, "id": 1, "region": 1}).to_list(2000)
        regions = sorted({(w.get("region") or "").strip() for w in whs if (w.get("region") or "").strip()})
    before = await db.products.find_one({"id": product_id}, {"_id": 0, "price": 1, "stock": 1, "name": 1, "min_stock": 1})
    await db.products.update_one({"id": product_id}, {"$set": {"stock": total, "stock_regions": regions, **price_set}})
    if before and (before.get("stock") or 0) <= 0 < total:
        from notify import notify_favorites_change
        await notify_favorites_change(product_id, before, {**before, "stock": total})
    if before:
        threshold = min_threshold(before, await default_min_stock())
        if threshold > 0 and total <= threshold < (before.get("stock") or 0):
            from notify import notify_admin
            await notify_admin("low_stock", "Товар заканчивается", f"{before.get('name', '')}: осталось {total} шт. (минимум {threshold})", "/admin?tab=warehouse")
    return total


async def add_stock(product_id: str, warehouse_id: str, qty: int):
    await db.stock_levels.update_one(
        {"product_id": product_id, "warehouse_id": warehouse_id},
        {"$inc": {"quantity": qty}, "$setOnInsert": {"id": str(uuid.uuid4())}},
        upsert=True,
    )
    await recompute_product_stock(product_id)


async def warehouse_qty(product_id: str, warehouse_id: str) -> int:
    lvl = await db.stock_levels.find_one({"product_id": product_id, "warehouse_id": warehouse_id}, {"_id": 0, "quantity": 1})
    return int((lvl or {}).get("quantity", 0) or 0)


async def allocate_stock(product_id: str, qty: int, region: Optional[str] = None, warehouse_id: Optional[str] = None):
    """Decrement qty from stock_levels, preferring the client's region. Returns allocations list or None if insufficient.
    With warehouse_id the goods come only from that warehouse (its price was quoted to the client)."""
    q = {"product_id": product_id, "quantity": {"$gt": 0}}
    if warehouse_id:
        q["warehouse_id"] = warehouse_id
    levels = await db.stock_levels.find(q, {"_id": 0, "warehouse_id": 1, "quantity": 1}).to_list(2000)
    if sum(int(l["quantity"]) for l in levels) < qty:
        return None
    wh_ids = [l["warehouse_id"] for l in levels]
    whs = await db.warehouses.find({"id": {"$in": wh_ids}}, {"_id": 0, "id": 1, "region": 1}).to_list(2000)
    wh_region = {w["id"]: (w.get("region") or "") for w in whs}
    levels.sort(key=lambda l: (0 if region and wh_region.get(l["warehouse_id"]) == region else 1, -int(l["quantity"])))
    allocations = []
    remaining = qty
    for l in levels:
        if remaining <= 0:
            break
        take = min(remaining, int(l["quantity"]))
        res = await db.stock_levels.update_one(
            {"product_id": product_id, "warehouse_id": l["warehouse_id"], "quantity": {"$gte": take}},
            {"$inc": {"quantity": -take}},
        )
        if res.modified_count == 0:  # someone else took it meanwhile
            continue
        allocations.append({"warehouse_id": l["warehouse_id"], "quantity": take})
        remaining -= take
    if remaining > 0:
        await restore_stock(product_id, allocations)
        return None
    await recompute_product_stock(product_id)
    return allocations


async def ensure_available(items):
    """Selling only from stock: every {product_id, quantity} must be covered (when stock tracking is on)."""
    if not await stock_sync_enabled():
        return
    for item in items:
        p = await db.products.find_one({"id": item["product_id"]}, {"_id": 0, "name": 1, "stock": 1})
        if not p:
            continue
        have = max(0, int(p.get("stock", 0) or 0))
        if item.get("warehouse_id"):
            have = await warehouse_qty(item["product_id"], item["warehouse_id"])
        if item["quantity"] > have:
            detail = f"«{p.get('name', '')}»: в наличии только {have} шт." if have else f"«{p.get('name', '')}»: нет в наличии"
            raise HTTPException(status_code=400, detail=detail)


async def set_total_stock(product_id: str, new_total: int, by: str, comment: str):
    """Stock typed in a product card / import: the difference goes to (or is taken from) warehouses."""
    new_total = max(0, int(new_total or 0))
    levels = await db.stock_levels.find({"product_id": product_id}, {"_id": 0, "quantity": 1}).to_list(2000)
    current = sum(int(l.get("quantity", 0) or 0) for l in levels)
    if new_total > current:
        await add_stock(product_id, await default_warehouse_id(), new_total - current)
    elif new_total < current:
        await allocate_stock(product_id, current - new_total)
    else:
        await recompute_product_stock(product_id)
        return
    await log_movement(product_id, "adjustment", abs(new_total - current), current, new_total, by, comment=comment)


async def find_stock_mismatches():
    sums = {}
    async for row in db.stock_levels.aggregate([{"$group": {"_id": "$product_id", "qty": {"$sum": "$quantity"}}}]):
        sums[row["_id"]] = int(row.get("qty", 0) or 0)
    items = []
    async for p in db.products.find({}, {"_id": 0, "id": 1, "name": 1, "article": 1, "stock": 1}):
        total = sums.pop(p["id"], 0)
        if int(p.get("stock", 0) or 0) != total:
            items.append({"product_id": p["id"], "name": p.get("name", ""), "article": p.get("article", ""), "stock": int(p.get("stock", 0) or 0), "warehouses_total": total})
    return items, list(sums.keys())


async def reconcile_all_stock(by: str = "Система"):
    """The sum over warehouses is the truth: fix product totals, drop levels of deleted products."""
    items, orphans = await find_stock_mismatches()
    for m in items:
        await recompute_product_stock(m["product_id"])
        await log_movement(m["product_id"], "correction", abs(m["warehouses_total"] - m["stock"]), m["stock"], m["warehouses_total"], by,
                           comment="Сверка остатков: общий остаток приведён к сумме по складам")
    if orphans:
        await db.stock_levels.delete_many({"product_id": {"$in": orphans}})
    return len(items)


async def restore_stock(product_id: str, allocations):
    for a in (allocations or []):
        await db.stock_levels.update_one(
            {"product_id": product_id, "warehouse_id": a["warehouse_id"]},
            {"$inc": {"quantity": int(a.get("quantity", 0) or 0)}, "$setOnInsert": {"id": str(uuid.uuid4())}},
            upsert=True,
        )
    await recompute_product_stock(product_id)


async def restore_order_stock(order):
    """Restore stock for a cancelled/returned order (per-warehouse when allocations exist).
    Idempotent: a repeated call for the same order (e.g. rollback-then-cancel-again, or
    cancel-then-delete) is a no-op instead of crediting the stock a second time (B06)."""
    order_id = order.get("id")
    if order_id:
        claimed = await db.orders.update_one(
            {"id": order_id, "stock_restored_at": {"$exists": False}},
            {"$set": {"stock_restored_at": datetime.now(timezone.utc).isoformat()}},
        )
        if claimed.modified_count == 0:
            return
    from routes.rewards import refund_order_cashback
    await refund_order_cashback(order)
    allocs = order.get("stock_allocations")
    if not allocs and not order.get("stock_settled"):  # orders placed before per-warehouse stock: goods go back to the main warehouse
        wh_id = await default_warehouse_id()
        allocs = [{"product_id": i.get("product_id"), "allocations": [{"warehouse_id": wh_id, "quantity": i.get("quantity", 0)}]} for i in order.get("items", [])]
    for a in allocs:
        product = await db.products.find_one({"id": a.get("product_id")}, {"_id": 0, "stock": 1})
        qty = sum(int(x.get("quantity", 0) or 0) for x in a.get("allocations", []))
        if not product or qty <= 0:
            continue
        await restore_stock(a["product_id"], a["allocations"])
        before = int(product.get("stock", 0) or 0)
        await log_movement(a["product_id"], "cancel", qty, before, before + qty, "Система",
                           comment=f"Отмена заказа #{order.get('id', '')[:8]}", order_id=order.get("id"), warehouse_allocations=a["allocations"])


def _take_units(allocations: list, qty: int) -> list:
    """Removes qty units from the end of an allocation list and returns them."""
    taken = []
    while qty > 0 and allocations:
        last = allocations[-1]
        n = min(qty, int(last.get("quantity", 0) or 0))
        taken.append({"warehouse_id": last["warehouse_id"], "quantity": n})
        last["quantity"] = int(last.get("quantity", 0) or 0) - n
        if last["quantity"] <= 0:
            allocations.pop()
        qty -= n
    return taken


async def settle_fulfilment_stock(order: dict, items: list, partial: bool, by: str) -> dict:
    """Partial shipment: the order keeps only shipped goods, the rest goes back to the shelves.
    A later change of shipped quantities takes goods from stock again (or returns them)."""
    held: dict = {}
    for key in ("stock_allocations", "shipped_allocations"):
        for entry in (order.get(key) or []):
            held.setdefault(entry["product_id"], []).extend(dict(a) for a in (entry.get("allocations") or []))
    if not held and not order.get("stock_settled"):
        wh_id = await default_warehouse_id()
        held = {i["product_id"]: [{"warehouse_id": wh_id, "quantity": int(i.get("quantity", 0) or 0)}] for i in order.get("items", [])}
    wanted = {i["product_id"]: int(i.get("quantity_fulfilled") or 0) if partial else int(i.get("quantity") or 0) for i in items}
    have = {pid: sum(int(a.get("quantity", 0) or 0) for a in held.get(pid, [])) for pid in wanted}
    label = f"заказу #{order['id'][:8]}"
    client = await db.users.find_one({"id": order.get("user_id")}, {"_id": 0, "region": 1}) or {}
    strict = await stock_sync_enabled()

    taken = []
    for pid, qty in wanted.items():
        need = qty - have[pid]
        if need <= 0:
            continue
        product = await db.products.find_one({"id": pid}, {"_id": 0, "stock": 1, "name": 1}) or {}
        allocations = await allocate_stock(pid, need, client.get("region") or "")
        if allocations is None:
            if not strict:
                continue
            for done_pid, done in taken:
                await restore_stock(done_pid, done)
            raise HTTPException(status_code=400, detail=f"«{product.get('name', '')}»: на складе недостаточно товара для догрузки ({need} шт.)")
        taken.append((pid, allocations))
        held.setdefault(pid, []).extend(allocations)
        before = int(product.get("stock", 0) or 0)
        await log_movement(pid, "sale", need, before, before - need, by, comment=f"Догрузка по {label}", order_id=order["id"], warehouse_allocations=allocations)

    for pid, qty in wanted.items():
        extra = have[pid] - qty
        if extra <= 0:
            continue
        released = _take_units(held[pid], extra)
        product = await db.products.find_one({"id": pid}, {"_id": 0, "stock": 1}) or {}
        await restore_stock(pid, released)
        before = int(product.get("stock", 0) or 0)
        await log_movement(pid, "cancel", extra, before, before + extra, by, comment=f"Возврат неотгруженного остатка по {label}", order_id=order["id"], warehouse_allocations=released)

    allocs = [{"product_id": pid, "allocations": a} for pid, a in held.items() if a]
    return {"stock_allocations": [] if partial else allocs, "shipped_allocations": allocs if partial else [], "stock_settled": True}


async def migrate_legacy_stock():
    """Idempotent: seed stock_levels from legacy products.stock onto a default warehouse.
    Runs once per product (skips products that already have any stock_levels rows)."""
    products = await db.products.find({"stock": {"$gt": 0}}, {"_id": 0, "id": 1, "stock": 1}).to_list(100000)
    if not products:
        return 0
    wh_id = await default_warehouse_id()
    migrated = 0
    for p in products:
        has_levels = await db.stock_levels.find_one({"product_id": p["id"]}, {"_id": 1})
        if has_levels:
            continue
        await db.stock_levels.insert_one({"id": str(uuid.uuid4()), "product_id": p["id"], "warehouse_id": wh_id, "quantity": int(p.get("stock", 0) or 0)})
        await recompute_product_stock(p["id"])
        migrated += 1
    return migrated


class WarehouseIn(BaseModel):
    name: str
    region: str
    days_own_min: Optional[int] = 1
    days_own_max: Optional[int] = 2
    days_other_min: Optional[int] = 3
    days_other_max: Optional[int] = 7
    address: Optional[str] = ""
    phone: Optional[str] = ""
    hours: Optional[str] = ""
    lat: Optional[float] = None
    lng: Optional[float] = None
    is_public: Optional[bool] = True


class RegionIn(BaseModel):
    name: str


async def _wh_fields(data: WarehouseIn):
    name, region = data.name.strip(), data.region.strip()
    if not name or not region:
        raise HTTPException(status_code=400, detail="Название и регион обязательны")
    if not await db.regions.find_one({"name": region}, {"_id": 1}):
        raise HTTPException(status_code=400, detail="Выберите регион из справочника регионов")
    if (data.lat is None) != (data.lng is None):
        raise HTTPException(status_code=400, detail="Укажите обе координаты точки на карте")
    if data.lat is not None and not (-90 <= data.lat <= 90 and -180 <= data.lng <= 180):
        raise HTTPException(status_code=400, detail="Некорректные координаты")
    return {
        "name": name, "region": region,
        "address": (data.address or "").strip(),
        "phone": (data.phone or "").strip()[:60],
        "hours": (data.hours or "").strip()[:120],
        "lat": data.lat, "lng": data.lng,
        "is_public": data.is_public is not False,
        **{k: max(0, min(365, int(getattr(data, k) or 0))) for k in ("days_own_min", "days_own_max", "days_other_min", "days_other_max")},
    }


async def migrate_offer_prices():
    """Idempotent: card prices move to the warehouse where the goods lie; stock is not changed."""
    fields = {"_id": 0, "id": 1, "price": 1, "wholesale_price": 1, "purchase_price": 1, "min_price": 1}
    wh_id = None
    moved = 0
    async for p in db.products.find({}, fields):
        prices = {f: p.get(f) for f in ("price", "wholesale_price", "purchase_price", "min_price") if p.get(f) is not None}
        res = await db.stock_levels.update_many({"product_id": p["id"], "price": {"$exists": False}}, {"$set": prices})
        moved += res.modified_count
        if prices.get("price") and not await db.stock_levels.find_one({"product_id": p["id"]}, {"_id": 1}):
            wh_id = wh_id or await default_warehouse_id()
            await db.stock_levels.insert_one({"id": str(uuid.uuid4()), "product_id": p["id"], "warehouse_id": wh_id, "quantity": 0, **prices})
            moved += 1
    return moved


async def migrate_regions():
    """Idempotent: make sure every region used by a warehouse exists in the regions directory."""
    added = 0
    for name in await db.warehouses.distinct("region"):
        name = (name or "").strip()
        if name and not await db.regions.find_one({"name": name}, {"_id": 1}):
            await db.regions.insert_one({"id": str(uuid.uuid4()), "name": name, "created_at": datetime.now(timezone.utc).isoformat()})
            added += 1
    return added


@router.get("/admin/regions")
async def list_regions(user=Depends(get_current_user)):
    await _ensure_admin(user)
    regions = await db.regions.find({}, {"_id": 0}).sort("name", 1).to_list(1000)
    for r in regions:
        r["warehouses_count"] = await db.warehouses.count_documents({"region": r["name"]})
    return regions


@router.post("/admin/regions")
async def create_region(data: RegionIn, user=Depends(get_current_user)):
    await _ensure_admin(user)
    name = data.name.strip()[:60]
    if not name:
        raise HTTPException(status_code=400, detail="Введите название региона")
    existing = await db.regions.find({}, {"_id": 0, "name": 1}).to_list(1000)
    if any(r["name"].lower() == name.lower() for r in existing):
        raise HTTPException(status_code=400, detail="Такой регион уже есть в справочнике")
    region = {"id": str(uuid.uuid4()), "name": name, "created_at": datetime.now(timezone.utc).isoformat()}
    await db.regions.insert_one(dict(region))
    return region


@router.put("/admin/regions/{region_id}")
async def rename_region(region_id: str, data: RegionIn, user=Depends(get_current_user)):
    await _ensure_admin(user)
    name = data.name.strip()[:60]
    if not name:
        raise HTTPException(status_code=400, detail="Введите название региона")
    region = await db.regions.find_one({"id": region_id}, {"_id": 0})
    if not region:
        raise HTTPException(status_code=404, detail="Регион не найден")
    others = await db.regions.find({"id": {"$ne": region_id}}, {"_id": 0, "name": 1}).to_list(1000)
    if any(r["name"].lower() == name.lower() for r in others):
        raise HTTPException(status_code=400, detail="Такой регион уже есть в справочнике")
    old = region["name"]
    await db.regions.update_one({"id": region_id}, {"$set": {"name": name}})
    if old != name:
        wh_ids = [w["id"] for w in await db.warehouses.find({"region": old}, {"_id": 0, "id": 1}).to_list(2000)]
        await db.warehouses.update_many({"region": old}, {"$set": {"region": name}})
        await db.users.update_many({"region": old}, {"$set": {"region": name}})
        if wh_ids:
            for pid in await db.stock_levels.distinct("product_id", {"warehouse_id": {"$in": wh_ids}}):
                await recompute_product_stock(pid)
    return {"success": True}


@router.delete("/admin/regions/{region_id}")
async def delete_region(region_id: str, user=Depends(get_current_user)):
    await _ensure_admin(user)
    region = await db.regions.find_one({"id": region_id}, {"_id": 0})
    if not region:
        raise HTTPException(status_code=404, detail="Регион не найден")
    if await db.warehouses.count_documents({"region": region["name"]}) > 0:
        raise HTTPException(status_code=400, detail="Нельзя удалить регион, к которому привязаны склады")
    await db.regions.delete_one({"id": region_id})
    return {"success": True}


@router.get("/warehouses/public")
async def public_warehouses():
    """Public: warehouses / pickup points for the client map."""
    return await db.warehouses.find(
        {"is_public": {"$ne": False}},
        {"_id": 0, "id": 1, "name": 1, "region": 1, "address": 1, "phone": 1, "hours": 1, "lat": 1, "lng": 1},
    ).sort("region", 1).to_list(500)


@router.get("/admin/warehouses")
async def list_warehouses(user=Depends(get_current_user)):
    await _ensure_admin(user)
    whs = await db.warehouses.find({}, {"_id": 0}).sort("created_at", 1).to_list(500)
    # attach total units per warehouse
    for w in whs:
        agg = await db.stock_levels.aggregate([
            {"$match": {"warehouse_id": w["id"], "quantity": {"$gt": 0}}},
            {"$group": {"_id": None, "units": {"$sum": "$quantity"}, "skus": {"$sum": 1}}},
        ]).to_list(1)
        w["total_units"] = int(agg[0]["units"]) if agg else 0
        w["total_skus"] = int(agg[0]["skus"]) if agg else 0
    return whs


@router.post("/admin/warehouses")
async def create_warehouse(data: WarehouseIn, user=Depends(get_current_user)):
    await _ensure_admin(user)
    wh = {
        "id": str(uuid.uuid4()),
        **(await _wh_fields(data)),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.warehouses.insert_one(wh)
    wh.pop("_id", None)
    return wh


@router.put("/admin/warehouses/{wh_id}")
async def update_warehouse(wh_id: str, data: WarehouseIn, user=Depends(get_current_user)):
    await _ensure_admin(user)
    res = await db.warehouses.update_one({"id": wh_id}, {"$set": await _wh_fields(data)})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Склад не найден")
    # regions may have changed -> recompute affected products' stock_regions
    pids = await db.stock_levels.distinct("product_id", {"warehouse_id": wh_id})
    for pid in pids:
        await recompute_product_stock(pid)
    return {"success": True}


@router.delete("/admin/warehouses/{wh_id}")
async def delete_warehouse(wh_id: str, user=Depends(get_current_user)):
    await _ensure_admin(user)
    wh = await db.warehouses.find_one({"id": wh_id}, {"_id": 1})
    if not wh:
        raise HTTPException(status_code=404, detail="Склад не найден")
    units = await db.stock_levels.aggregate([
        {"$match": {"warehouse_id": wh_id, "quantity": {"$gt": 0}}},
        {"$group": {"_id": None, "units": {"$sum": "$quantity"}}},
    ]).to_list(1)
    if units and int(units[0]["units"]) > 0:
        raise HTTPException(status_code=400, detail="Нельзя удалить склад с остатками. Сначала переместите или спишите товар.")
    await db.stock_levels.delete_many({"warehouse_id": wh_id})
    await db.warehouses.delete_one({"id": wh_id})
    return {"success": True}


@router.get("/regions")
async def public_regions():
    """Public: distinct warehouse regions for the client region selector."""
    regions = await db.warehouses.distinct("region")
    return {"regions": sorted([r for r in regions if r])}


@router.put("/me/region")
async def set_my_region(payload: dict, user=Depends(get_current_user)):
    region = (payload.get("region") or "").strip()
    await db.users.update_one({"id": user["id"]}, {"$set": {"region": region}})
    return {"success": True, "region": region}


@router.get("/delivery-display")
async def get_delivery_display():
    """Public: 3-state delivery display configuration (region-based badges)."""
    s = await db.settings.find_one({"key": "delivery_display_settings"}, {"_id": 0})
    val = (s or {}).get("value") or {}
    out = {}
    for k, default in DEFAULT_DELIVERY_SETTINGS.items():
        out[k] = {**default, **(val.get(k) or {})}
    return out


@router.put("/admin/delivery-display")
async def update_delivery_display(payload: dict, user=Depends(get_current_user)):
    await _ensure_admin(user)
    clean = {}
    for k in DEFAULT_DELIVERY_SETTINGS:
        src = payload.get(k) or {}
        try:
            dmin = max(0, int(src.get("days_min", DEFAULT_DELIVERY_SETTINGS[k]["days_min"]) or 0))
        except (ValueError, TypeError):
            dmin = DEFAULT_DELIVERY_SETTINGS[k]["days_min"]
        try:
            dmax = max(0, int(src.get("days_max", DEFAULT_DELIVERY_SETTINGS[k]["days_max"]) or 0))
        except (ValueError, TypeError):
            dmax = DEFAULT_DELIVERY_SETTINGS[k]["days_max"]
        if dmax < dmin:
            dmax = dmin
        clean[k] = {
            "label": str(src.get("label", DEFAULT_DELIVERY_SETTINGS[k]["label"]))[:120],
            "color": str(src.get("color", DEFAULT_DELIVERY_SETTINGS[k]["color"]))[:32],
            "days_min": dmin,
            "days_max": dmax,
        }
    await db.settings.update_one({"key": "delivery_display_settings"}, {"$set": {"value": clean}}, upsert=True)
    return clean


class TransferIn(BaseModel):
    product_id: str
    from_warehouse_id: str
    to_warehouse_id: str
    quantity: int


@router.post("/admin/warehouse/transfer")
async def transfer_stock(data: TransferIn, user=Depends(get_current_user)):
    await _ensure_admin(user)
    if data.quantity <= 0:
        raise HTTPException(status_code=400, detail="Количество должно быть больше 0")
    if data.from_warehouse_id == data.to_warehouse_id:
        raise HTTPException(status_code=400, detail="Склады должны отличаться")
    if not await db.products.find_one({"id": data.product_id}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Товар не найден")
    if not await db.warehouses.find_one({"id": data.from_warehouse_id}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Склад-источник не найден")
    if not await db.warehouses.find_one({"id": data.to_warehouse_id}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Склад-получатель не найден")
    res = await db.stock_levels.update_one(
        {"product_id": data.product_id, "warehouse_id": data.from_warehouse_id, "quantity": {"$gte": data.quantity}},
        {"$inc": {"quantity": -data.quantity}},
    )
    if res.modified_count == 0:
        have = await warehouse_qty(data.product_id, data.from_warehouse_id)
        raise HTTPException(status_code=400, detail=f"На складе-источнике только {have} шт.")
    await add_stock(data.product_id, data.to_warehouse_id, data.quantity)
    names = {w["id"]: w.get("name", "") async for w in db.warehouses.find({"id": {"$in": [data.from_warehouse_id, data.to_warehouse_id]}}, {"_id": 0, "id": 1, "name": 1})}
    total = int((await db.products.find_one({"id": data.product_id}, {"_id": 0, "stock": 1}) or {}).get("stock", 0) or 0)
    await log_movement(data.product_id, "transfer", data.quantity, total, total, user.get("name", user.get("email", "")),
                       comment=f"{names.get(data.from_warehouse_id, '')} → {names.get(data.to_warehouse_id, '')}",
                       warehouse_id=data.from_warehouse_id, to_warehouse_id=data.to_warehouse_id)
    return {"success": True}


@router.get("/admin/warehouse/stock")
async def warehouse_stock(search: Optional[str] = None, low_stock: Optional[int] = None, user=Depends(get_current_user)):
    await _ensure_admin(user)
    q = {}
    if search:
        q["$or"] = [
            {"name": {"$regex": re.escape(search), "$options": "i"}},
            {"article": {"$regex": re.escape(search), "$options": "i"}},
            {"manufacturer": {"$regex": re.escape(search), "$options": "i"}},
        ]
    products = await db.products.find(q, {
        "_id": 0, "id": 1, "name": 1, "article": 1, "manufacturer": 1,
        "stock": 1, "price": 1, "purchase_price": 1, "min_stock": 1,
    }).to_list(5000)

    reserved_map = await _reserved_by_product()

    # per-warehouse stock levels for listed products
    pids = [p["id"] for p in products]
    levels = await db.stock_levels.find({"product_id": {"$in": pids}, "quantity": {"$gt": 0}}, {"_id": 0, "product_id": 1, "warehouse_id": 1, "quantity": 1}).to_list(20000)
    whs = await db.warehouses.find({}, {"_id": 0, "id": 1, "name": 1, "region": 1}).to_list(500)
    wh_map = {w["id"]: w for w in whs}
    levels_by_product = {}
    for l in levels:
        wh = wh_map.get(l["warehouse_id"])
        if not wh:
            continue
        levels_by_product.setdefault(l["product_id"], []).append({
            "warehouse_id": l["warehouse_id"],
            "warehouse_name": wh.get("name", ""),
            "region": wh.get("region", ""),
            "quantity": int(l["quantity"]),
        })

    items = []
    total_units = 0
    total_cost = 0.0
    total_revenue = 0.0
    total_reserved = 0
    low_count = 0
    default_min = low_stock if low_stock is not None else await default_min_stock()
    for p in products:
        threshold = min_threshold(p, default_min)
        stock = p.get("stock", 0) or 0
        pp = p.get("purchase_price", 0) or 0
        price = p.get("price", 0) or 0
        reserved = reserved_map.get(p.get("id"), 0)
        available = stock  # goods of open orders are already taken off the stock when the order is placed
        cost_value = round(stock * pp, 2)
        revenue_value = round(stock * price, 2)
        total_units += stock
        total_cost += cost_value
        total_revenue += revenue_value
        total_reserved += reserved
        is_low = threshold > 0 and stock <= threshold
        if is_low:
            low_count += 1
        wh_breakdown = levels_by_product.get(p.get("id"), [])
        items.append({
            **p,
            "purchase_price": pp,
            "reserved": reserved,
            "available": available,
            "stock_cost_value": cost_value,
            "stock_revenue_value": revenue_value,
            "margin": round(price - pp, 2),
            "is_low": is_low,
            "min_stock": p.get("min_stock"),
            "threshold": threshold,
            "warehouses": wh_breakdown,
            "regions": sorted({w["region"] for w in wh_breakdown if w.get("region")}),
        })
    # sort low stock first then by name
    items.sort(key=lambda x: (not x["is_low"], x.get("name", "")))
    return {
        "items": items,
        "summary": {
            "total_products": len(items),
            "total_units": total_units,
            "total_cost_value": round(total_cost, 2),
            "total_revenue_value": round(total_revenue, 2),
            "potential_profit": round(total_revenue - total_cost, 2),
            "total_reserved": total_reserved,
            "low_stock_count": low_count,
            "low_stock_threshold": default_min,
        },
    }


class MinStockIn(BaseModel):
    product_ids: List[str]
    min_stock: Optional[int] = None  # None = use the shop default, 0 = do not track


@router.put("/admin/warehouse/min-stock")
async def set_min_stock(data: MinStockIn, user=Depends(get_current_user)):
    await _ensure_admin(user)
    if data.min_stock is not None and data.min_stock < 0:
        raise HTTPException(status_code=400, detail="Минимальный остаток не может быть отрицательным")
    res = await db.products.update_many({"id": {"$in": data.product_ids}}, {"$set": {"min_stock": data.min_stock}})
    return {"modified": res.matched_count}


@router.put("/admin/warehouse/settings")
async def update_warehouse_settings(data: dict, user=Depends(get_current_user)):
    await _ensure_admin(user)
    try:
        value = int(data.get("default_min_stock"))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Укажите число")
    if value < 0:
        raise HTTPException(status_code=400, detail="Минимальный остаток не может быть отрицательным")
    await db.settings.update_one({"key": "warehouse_settings"}, {"$set": {"value": {"default_min_stock": value}}}, upsert=True)
    return {"default_min_stock": value}


@router.get("/admin/warehouse/reconcile")
async def stock_mismatches(user=Depends(get_current_user)):
    await _ensure_admin(user)
    items, orphans = await find_stock_mismatches()
    return {"items": items, "orphan_levels": len(orphans)}


@router.post("/admin/warehouse/reconcile")
async def fix_stock_mismatches(user=Depends(get_current_user)):
    await _ensure_admin(user)
    return {"fixed": await reconcile_all_stock(user.get("name", user.get("email", "")))}


# --- Inventory (stock count) ---

class InventoryIn(BaseModel):
    warehouse_id: str
    comment: Optional[str] = ""
    items: List[dict]  # [{product_id, actual}]


@router.post("/admin/warehouse/inventory")
async def create_inventory(data: InventoryIn, user=Depends(get_current_user)):
    await _ensure_admin(user)
    wh = await db.warehouses.find_one({"id": data.warehouse_id}, {"_id": 0, "id": 1, "name": 1, "region": 1})
    if not wh:
        raise HTTPException(status_code=404, detail="Склад не найден")
    counted = {}
    for it in data.items:
        try:
            actual = int(it.get("actual"))
        except (TypeError, ValueError):
            continue
        if actual < 0:
            raise HTTPException(status_code=400, detail="Фактическое количество не может быть отрицательным")
        counted[it.get("product_id")] = actual
    if not counted:
        raise HTTPException(status_code=400, detail="Введите фактическое количество хотя бы по одному товару")

    by = user.get("name", user.get("email", ""))
    number = f"И-{await db.stock_inventories.count_documents({}) + 1:06d}"
    inventory_id = str(uuid.uuid4())
    lines, surplus, shortage, cost_diff = [], 0, 0, 0.0
    for pid, actual in counted.items():
        product = await db.products.find_one({"id": pid}, {"_id": 0, "name": 1, "article": 1, "stock": 1, "purchase_price": 1})
        if not product:
            continue
        expected = await warehouse_qty(pid, data.warehouse_id)
        diff = actual - expected
        if diff:
            total_before = int(product.get("stock", 0) or 0)
            await add_stock(pid, data.warehouse_id, diff)
            await log_movement(pid, "inventory", abs(diff), total_before, total_before + diff, by,
                               comment=f"Инвентаризация {number}: {'излишек' if diff > 0 else 'недостача'}",
                               inventory_id=inventory_id, warehouse_id=wh["id"], warehouse_name=wh.get("name", ""), warehouse_region=wh.get("region", ""))
        surplus += max(diff, 0)
        shortage += max(-diff, 0)
        cost_diff += diff * (product.get("purchase_price", 0) or 0)
        lines.append({"product_id": pid, "product_name": product.get("name", ""), "product_article": product.get("article", ""),
                      "expected": expected, "actual": actual, "diff": diff})
    if not lines:
        raise HTTPException(status_code=404, detail="Товары не найдены")
    doc = {
        "id": inventory_id, "number": number, "warehouse_id": wh["id"], "warehouse_name": wh.get("name", ""),
        "comment": (data.comment or "").strip()[:300], "items": lines, "positions": len(lines),
        "surplus": surplus, "shortage": shortage, "cost_diff": round(cost_diff, 2),
        "created_at": datetime.now(timezone.utc).isoformat(), "created_by": by,
    }
    await db.stock_inventories.insert_one(dict(doc))
    return doc


@router.get("/admin/warehouse/inventory")
async def list_inventories(limit: int = 100, user=Depends(get_current_user)):
    await _ensure_admin(user)
    return await db.stock_inventories.find({}, {"_id": 0}).sort("created_at", -1).to_list(limit)


# --- Movements ---

@router.post("/admin/warehouse/movement")
async def create_movement(data: MovementCreate, user=Depends(get_current_user)):
    await _ensure_admin(user)
    if data.type not in ("receipt", "writeoff"):
        raise HTTPException(status_code=400, detail="Тип операции должен быть receipt или writeoff")
    if data.quantity <= 0:
        raise HTTPException(status_code=400, detail="Количество должно быть больше 0")
    product = await db.products.find_one({"id": data.product_id}, {"_id": 0, "id": 1, "name": 1, "article": 1, "stock": 1, "purchase_price": 1})
    if not product:
        raise HTTPException(status_code=404, detail="Товар не найден")
    wh = await db.warehouses.find_one({"id": data.warehouse_id}, {"_id": 0, "id": 1, "name": 1, "region": 1})
    if not wh:
        raise HTTPException(status_code=404, detail="Склад не найден")

    stock_before = product.get("stock", 0) or 0
    unit_cost = product.get("purchase_price", 0) or 0
    set_fields = {}
    if data.type == "receipt" and data.purchase_price is not None and data.purchase_price >= 0:
        unit_cost = data.purchase_price
        set_fields["purchase_price"] = data.purchase_price

    if data.type == "receipt":
        if set_fields:
            await db.products.update_one({"id": data.product_id}, {"$set": set_fields})
        await add_stock(data.product_id, data.warehouse_id, data.quantity)
    else:  # writeoff
        here = await warehouse_qty(data.product_id, data.warehouse_id)
        if data.quantity > here:
            raise HTTPException(status_code=400, detail=f"На складе «{wh.get('name')}» только {here} шт.")
        await db.stock_levels.update_one({"product_id": data.product_id, "warehouse_id": data.warehouse_id}, {"$inc": {"quantity": -data.quantity}})
        await recompute_product_stock(data.product_id)

    delta = data.quantity if data.type == "receipt" else -data.quantity
    total_cost = round(data.quantity * unit_cost, 2)
    now = datetime.now(timezone.utc).isoformat()
    movement = {
        "id": str(uuid.uuid4()),
        "product_id": data.product_id,
        "product_name": product.get("name", ""),
        "product_article": product.get("article", ""),
        "type": data.type,
        "quantity": data.quantity,
        "unit_cost": unit_cost,
        "total_cost": total_cost,
        "supplier": data.supplier or "",
        "reason": data.reason or "",
        "comment": data.comment or "",
        "warehouse_id": data.warehouse_id,
        "warehouse_name": wh.get("name", ""),
        "warehouse_region": wh.get("region", ""),
        "stock_before": stock_before,
        "stock_after": stock_before + delta,
        "created_at": now,
        "created_by": user.get("name", user.get("email", "")),
    }
    await db.stock_movements.insert_one(movement)
    movement.pop("_id", None)
    return movement


class BulkMovementCreate(BaseModel):
    product_ids: list
    type: str  # 'receipt' | 'writeoff'
    quantity: int
    warehouse_id: str
    purchase_price: Optional[float] = None
    supplier: Optional[str] = ""
    reason: Optional[str] = ""
    comment: Optional[str] = ""


@router.post("/admin/warehouse/movements/bulk")
async def create_bulk_movement(data: BulkMovementCreate, user=Depends(get_current_user)):
    await _ensure_admin(user)
    if data.type not in ("receipt", "writeoff"):
        raise HTTPException(status_code=400, detail="Тип операции должен быть receipt или writeoff")
    if data.quantity <= 0:
        raise HTTPException(status_code=400, detail="Количество должно быть больше 0")
    if not data.product_ids:
        raise HTTPException(status_code=400, detail="Не выбраны товары")
    wh = await db.warehouses.find_one({"id": data.warehouse_id}, {"_id": 0, "id": 1, "name": 1, "region": 1})
    if not wh:
        raise HTTPException(status_code=404, detail="Склад не найден")

    now = datetime.now(timezone.utc).isoformat()
    processed = 0
    skipped = []
    for pid in data.product_ids:
        product = await db.products.find_one({"id": pid}, {"_id": 0, "id": 1, "name": 1, "article": 1, "stock": 1, "purchase_price": 1})
        if not product:
            skipped.append({"id": pid, "reason": "не найден"})
            continue
        stock_before = product.get("stock", 0) or 0
        unit_cost = product.get("purchase_price", 0) or 0
        if data.type == "receipt":
            if data.purchase_price is not None and data.purchase_price >= 0:
                unit_cost = data.purchase_price
                await db.products.update_one({"id": pid}, {"$set": {"purchase_price": data.purchase_price}})
            await add_stock(pid, data.warehouse_id, data.quantity)
        else:  # writeoff
            here = await warehouse_qty(pid, data.warehouse_id)
            if data.quantity > here:
                skipped.append({"id": pid, "name": product.get("name", ""), "reason": f"на складе {here}"})
                continue
            await db.stock_levels.update_one({"product_id": pid, "warehouse_id": data.warehouse_id}, {"$inc": {"quantity": -data.quantity}})
            await recompute_product_stock(pid)
        delta = data.quantity if data.type == "receipt" else -data.quantity
        await db.stock_movements.insert_one({
            "id": str(uuid.uuid4()),
            "product_id": pid,
            "product_name": product.get("name", ""),
            "product_article": product.get("article", ""),
            "type": data.type,
            "quantity": data.quantity,
            "unit_cost": unit_cost,
            "total_cost": round(data.quantity * unit_cost, 2),
            "supplier": data.supplier or "",
            "reason": data.reason or "",
            "comment": (data.comment or "") + " (массовая операция)",
            "warehouse_id": data.warehouse_id,
            "warehouse_name": wh.get("name", ""),
            "warehouse_region": wh.get("region", ""),
            "stock_before": stock_before,
            "stock_after": stock_before + delta,
            "created_at": now,
            "created_by": user.get("name", user.get("email", "")),
        })
        processed += 1
    return {"processed": processed, "skipped": skipped}


@router.get("/admin/warehouse/movements")
async def list_movements(type: Optional[str] = None, product_id: Optional[str] = None, limit: int = 200, user=Depends(get_current_user)):
    await _ensure_admin(user)
    q = {}
    if type:
        q["type"] = type
    if product_id:
        q["product_id"] = product_id
    movements = await db.stock_movements.find(q, {"_id": 0}).sort("created_at", -1).to_list(limit)
    return movements


# --- Finance ---

@router.get("/admin/finance")
async def finance_summary(start: Optional[str] = None, end: Optional[str] = None, user=Depends(get_current_user)):
    await _ensure_admin(user)
    if not start or not end:
        start, end = _month_range()

    # Auto income: paid orders within period
    paid_orders = await db.orders.find(
        {"payment_status": "paid", "created_at": {"$gte": start, "$lte": end}},
        {"_id": 0, "total": 1},
    ).to_list(20000)
    auto_income = round(sum(o.get("total", 0) or 0 for o in paid_orders), 2)

    # Auto expense: receipts within period
    receipts = await db.stock_movements.find(
        {"type": "receipt", "created_at": {"$gte": start, "$lte": end}},
        {"_id": 0, "total_cost": 1},
    ).to_list(20000)
    auto_expense = round(sum(m.get("total_cost", 0) or 0 for m in receipts), 2)

    # Manual entries
    entries = await db.finance_entries.find(
        {"date": {"$gte": start, "$lte": end}}, {"_id": 0},
    ).sort("date", -1).to_list(5000)
    manual_income = round(sum(e.get("amount", 0) or 0 for e in entries if e.get("type") == "income"), 2)
    manual_expense = round(sum(e.get("amount", 0) or 0 for e in entries if e.get("type") == "expense"), 2)

    total_income = round(auto_income + manual_income, 2)
    total_expense = round(auto_expense + manual_expense, 2)
    return {
        "period": {"start": start, "end": end},
        "auto_income": auto_income,
        "auto_expense": auto_expense,
        "manual_income": manual_income,
        "manual_expense": manual_expense,
        "total_income": total_income,
        "total_expense": total_expense,
        "profit": round(total_income - total_expense, 2),
        "paid_orders_count": len(paid_orders),
        "receipts_count": len(receipts),
        "entries": entries,
    }


@router.post("/admin/finance/entry")
async def create_finance_entry(data: FinanceEntryCreate, user=Depends(get_current_user)):
    await _ensure_admin(user)
    if data.type not in ("income", "expense"):
        raise HTTPException(status_code=400, detail="Тип должен быть income или expense")
    if data.amount <= 0:
        raise HTTPException(status_code=400, detail="Сумма должна быть больше 0")
    entry = {
        "id": str(uuid.uuid4()),
        "type": data.type,
        "amount": round(data.amount, 2),
        "category": data.category or "",
        "comment": data.comment or "",
        "date": data.date or datetime.now(timezone.utc).isoformat(),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "created_by": user.get("name", user.get("email", "")),
    }
    await db.finance_entries.insert_one(entry)
    entry.pop("_id", None)
    return entry


@router.delete("/admin/finance/entry/{entry_id}")
async def delete_finance_entry(entry_id: str, user=Depends(get_current_user)):
    await _ensure_admin(user)
    res = await db.finance_entries.delete_one({"id": entry_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Запись не найдена")
    return {"success": True}


# --- Receipt documents (приёмки: одна поставка = много товаров) ---

class ReceiptItemIn(BaseModel):
    product_id: str
    quantity: int
    purchase_price: Optional[float] = None
    min_price: Optional[float] = None


class ReceiptCreate(BaseModel):
    supplier: Optional[str] = ""
    comment: Optional[str] = ""
    date: Optional[str] = None  # ISO
    warehouse_id: str
    items: list  # list[ReceiptItemIn]


@router.post("/admin/warehouse/receipts")
async def create_receipt(data: ReceiptCreate, user=Depends(get_current_user)):
    await _ensure_admin(user)
    raw_items = data.items or []
    if not raw_items:
        raise HTTPException(status_code=400, detail="Добавьте хотя бы один товар")
    wh = await db.warehouses.find_one({"id": data.warehouse_id}, {"_id": 0, "id": 1, "name": 1, "region": 1})
    if not wh:
        raise HTTPException(status_code=400, detail="Выберите склад приёмки")

    parsed = []
    for it in raw_items:
        pid = it.get("product_id")
        qty = int(it.get("quantity") or 0)
        pp = it.get("purchase_price")
        if not pid or qty <= 0:
            continue
        def num(key):
            v = it.get(key)
            return round(float(v), 2) if v not in (None, "") and float(v) >= 0 else None
        price = num("price")
        if price is None or price <= 0:
            raise HTTPException(status_code=400, detail="Укажите розничную цену для каждой позиции приёмки")
        parsed.append({"product_id": pid, "quantity": qty, "purchase_price": pp, "min_price": it.get("min_price"),
                       "price": price, "wholesale_price": num("wholesale_price") or None})
    if not parsed:
        raise HTTPException(status_code=400, detail="Нет корректных позиций (количество должно быть > 0)")

    now = datetime.now(timezone.utc).isoformat()
    date = data.date or now
    seq = await db.stock_receipts.count_documents({}) + 1
    number = f"П-{seq:06d}"
    receipt_id = str(uuid.uuid4())
    by = user.get("name", user.get("email", ""))

    doc_items = []
    total_cost = 0.0
    total_units = 0
    for it in parsed:
        product = await db.products.find_one(
            {"id": it["product_id"]},
            {"_id": 0, "id": 1, "name": 1, "article": 1, "stock": 1, "purchase_price": 1, "min_price": 1},
        )
        if not product:
            continue
        stock_before = product.get("stock", 0) or 0
        unit_cost = product.get("purchase_price", 0) or 0
        prod_set = {}
        if it["purchase_price"] is not None and it["purchase_price"] >= 0:
            unit_cost = float(it["purchase_price"])
            prod_set["purchase_price"] = unit_cost
        # Floor price: explicit value, else default to purchase+30% when product has none
        if it.get("min_price") is not None and it["min_price"] >= 0:
            prod_set["min_price"] = round(float(it["min_price"]), 2)
        elif not (product.get("min_price") or 0) and unit_cost:
            prod_set["min_price"] = round(unit_cost * 1.3, 2)
        # prices of this warehouse's variant (one card, a price per warehouse)
        level_set = {"price": it["price"], "wholesale_price": it["wholesale_price"], "purchase_price": unit_cost,
                     "min_price": prod_set.get("min_price", product.get("min_price"))}
        await db.stock_levels.update_one({"product_id": it["product_id"], "warehouse_id": data.warehouse_id},
                                         {"$set": level_set, "$setOnInsert": {"id": str(uuid.uuid4()), "quantity": 0}}, upsert=True)
        await add_stock(it["product_id"], data.warehouse_id, it["quantity"])
        line_cost = round(it["quantity"] * unit_cost, 2)
        total_cost += line_cost
        total_units += it["quantity"]
        doc_items.append({
            "product_id": it["product_id"],
            "product_name": product.get("name", ""),
            "product_article": product.get("article", ""),
            "quantity": it["quantity"],
            "unit_cost": unit_cost,
            "line_cost": line_cost,
            "price": it["price"],
            "wholesale_price": it["wholesale_price"],
            "min_price": level_set["min_price"],
            "stock_before": stock_before,
            "stock_after": stock_before + it["quantity"],
        })
        await db.stock_movements.insert_one({
            "id": str(uuid.uuid4()),
            "product_id": it["product_id"],
            "product_name": product.get("name", ""),
            "product_article": product.get("article", ""),
            "type": "receipt",
            "quantity": it["quantity"],
            "unit_cost": unit_cost,
            "total_cost": line_cost,
            "supplier": data.supplier or "",
            "reason": "",
            "comment": f"Приёмка {number}",
            "receipt_id": receipt_id,
            "warehouse_id": data.warehouse_id,
            "warehouse_name": wh.get("name", ""),
            "warehouse_region": wh.get("region", ""),
            "stock_before": stock_before,
            "stock_after": stock_before + it["quantity"],
            "created_at": now,
            "created_by": by,
        })

    if not doc_items:
        raise HTTPException(status_code=404, detail="Товары не найдены")

    receipt = {
        "id": receipt_id,
        "number": number,
        "supplier": data.supplier or "",
        "comment": data.comment or "",
        "date": date,
        "warehouse_id": data.warehouse_id,
        "warehouse_name": wh.get("name", ""),
        "warehouse_region": wh.get("region", ""),
        "items": doc_items,
        "total_cost": round(total_cost, 2),
        "total_units": total_units,
        "positions": len(doc_items),
        "created_at": now,
        "created_by": by,
    }
    await db.stock_receipts.insert_one(receipt)
    receipt.pop("_id", None)
    return receipt


@router.get("/admin/products/{product_id}/offers")
async def product_offers(product_id: str, user=Depends(get_current_user)):
    """Admin card: price and stock of the product on every warehouse (set at goods receipt)."""
    await _ensure_admin(user)
    from offers import load_offers, delivery
    rows = (await load_offers([product_id], in_stock_only=False)).get(product_id, [])
    return [{"warehouse_id": o["warehouse_id"], "warehouse_name": o["warehouse"].get("name", ""), "region": o["warehouse"].get("region", ""),
             "quantity": int(o.get("quantity") or 0), "price": o.get("price"), "wholesale_price": o.get("wholesale_price"),
             "purchase_price": o.get("purchase_price"), "min_price": o.get("min_price"),
             "delivery_own": delivery(o["warehouse"], o["warehouse"].get("region")), "delivery_other": delivery(o["warehouse"], None)}
            for o in sorted(rows, key=lambda o: -int(o.get("quantity") or 0))]


@router.get("/admin/warehouse/receipts")
async def list_receipts(limit: int = 100, user=Depends(get_current_user)):
    await _ensure_admin(user)
    docs = await db.stock_receipts.find(
        {}, {"_id": 0, "items": 0}
    ).sort("created_at", -1).to_list(limit)
    return docs


@router.get("/admin/warehouse/receipts/{receipt_id}")
async def get_receipt(receipt_id: str, user=Depends(get_current_user)):
    await _ensure_admin(user)
    doc = await db.stock_receipts.find_one({"id": receipt_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Документ не найден")
    return doc


# --- Profit / COGS report (по проданным товарам) ---

@router.get("/admin/warehouse/cogs-report")
async def cogs_report(start: Optional[str] = None, end: Optional[str] = None, user=Depends(get_current_user)):
    await _ensure_admin(user)
    if not start or not end:
        start, end = _month_range()

    sales = await db.stock_movements.find(
        {"type": "sale", "created_at": {"$gte": start, "$lte": end}}, {"_id": 0},
    ).to_list(50000)

    # Cache orders to backfill revenue for legacy movements lacking line_revenue
    order_price_cache = {}

    async def _line_revenue(mv):
        lr = mv.get("line_revenue")
        if lr is not None:
            return float(lr)
        up = mv.get("unit_price")
        if up is not None:
            return round(float(up) * (mv.get("quantity", 0) or 0), 2)
        oid = mv.get("order_id")
        if oid:
            if oid not in order_price_cache:
                o = await db.orders.find_one({"id": oid}, {"_id": 0, "items": 1})
                order_price_cache[oid] = {i.get("product_id"): i.get("price", 0) for i in (o.get("items", []) if o else [])}
            price = order_price_cache[oid].get(mv.get("product_id"), 0) or 0
            return round(float(price) * (mv.get("quantity", 0) or 0), 2)
        return 0.0

    total_revenue = 0.0
    total_cogs = 0.0
    total_units = 0
    per_product = {}
    for mv in sales:
        rev = await _line_revenue(mv)
        cogs = float(mv.get("total_cost", 0) or 0)
        qty = int(mv.get("quantity", 0) or 0)
        total_revenue += rev
        total_cogs += cogs
        total_units += qty
        pid = mv.get("product_id")
        if pid not in per_product:
            per_product[pid] = {
                "product_id": pid,
                "product_name": mv.get("product_name", ""),
                "product_article": mv.get("product_article", ""),
                "quantity": 0, "revenue": 0.0, "cogs": 0.0,
            }
        pp = per_product[pid]
        pp["quantity"] += qty
        pp["revenue"] += rev
        pp["cogs"] += cogs

    products_list = []
    for pp in per_product.values():
        pp["revenue"] = round(pp["revenue"], 2)
        pp["cogs"] = round(pp["cogs"], 2)
        pp["profit"] = round(pp["revenue"] - pp["cogs"], 2)
        pp["margin_percent"] = round((pp["profit"] / pp["revenue"] * 100), 1) if pp["revenue"] > 0 else 0
        products_list.append(pp)
    products_list.sort(key=lambda x: x["profit"], reverse=True)

    profit = round(total_revenue - total_cogs, 2)
    return {
        "period": {"start": start, "end": end},
        "total_revenue": round(total_revenue, 2),
        "total_cogs": round(total_cogs, 2),
        "profit": profit,
        "margin_percent": round((profit / total_revenue * 100), 1) if total_revenue > 0 else 0,
        "total_units": total_units,
        "sales_count": len(sales),
        "products": products_list,
    }
