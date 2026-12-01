"""Warehouse offers: one product card, a price and delivery time per warehouse (set at goods receipt)."""
from database import db, client_product

PRICE_FIELDS = ("price", "wholesale_price", "purchase_price", "min_price")
WH_FIELDS = {"_id": 0, "id": 1, "name": 1, "region": 1, "days_own_min": 1, "days_own_max": 1, "days_other_min": 1, "days_other_max": 1}
DEFAULT_DAYS = {"days_own_min": 1, "days_own_max": 2, "days_other_min": 3, "days_other_max": 7}


def delivery(wh: dict, region) -> dict:
    own = bool(region) and (wh.get("region") or "") == region
    k = "own" if own else "other"
    lo = int(wh.get(f"days_{k}_min") if wh.get(f"days_{k}_min") is not None else DEFAULT_DAYS[f"days_{k}_min"])
    hi = int(wh.get(f"days_{k}_max") if wh.get(f"days_{k}_max") is not None else DEFAULT_DAYS[f"days_{k}_max"])
    return {"in_region": own, "days_min": lo, "days_max": max(lo, hi)}


async def load_offers(product_ids, in_stock_only=True) -> dict:
    """{product_id: [offer]} — offer = stock level + its warehouse."""
    if not product_ids:
        return {}
    q = {"product_id": {"$in": list(product_ids)}}
    if in_stock_only:
        q["quantity"] = {"$gt": 0}
    levels = await db.stock_levels.find(q, {"_id": 0}).to_list(20000)
    whs = {w["id"]: w for w in await db.warehouses.find({"id": {"$in": list({l["warehouse_id"] for l in levels})}}, WH_FIELDS).to_list(2000)}
    out = {}
    for lvl in levels:
        wh = whs.get(lvl["warehouse_id"])
        if wh:
            out.setdefault(lvl["product_id"], []).append({**lvl, "warehouse": wh})
    return out


def apply_offer(product: dict, offer) -> dict:
    """Product as sold from this warehouse: its prices, quantity and warehouse."""
    if not offer:
        return product
    p = {**product, "stock": int(offer.get("quantity") or 0), "warehouse_id": offer["warehouse_id"]}
    for f in PRICE_FIELDS:
        if offer.get(f) is not None:
            p[f] = offer[f]
    return p


def ranked(offers, region):
    return sorted(offers or [], key=lambda o: (0 if delivery(o["warehouse"], region)["in_region"] else 1,
                                               delivery(o["warehouse"], region)["days_min"], float(o.get("price") or 0)))


def pick(offers, region, warehouse_id=None):
    if warehouse_id:
        hit = next((o for o in offers or [] if o["warehouse_id"] == warehouse_id), None)
        if hit:
            return hit
    r = ranked(offers, region)
    return r[0] if r else None


def summary(product: dict, offer, user) -> dict:
    """What the client sees for one warehouse variant (his own price)."""
    p = client_product(apply_offer(product, offer), user)
    wh = offer["warehouse"]
    return {"warehouse_id": offer["warehouse_id"], "warehouse_name": wh.get("name", ""), "region": wh.get("region", ""),
            "quantity": int(offer.get("quantity") or 0), "price": p.get("price"),
            **delivery(wh, (user or {}).get("region"))}


async def with_offers(products, user) -> list:
    """Main card = the variant closest to the client; the other warehouses go to product['offers']."""
    if not products:
        return products
    region = (user or {}).get("region")
    offers = await load_offers([p["id"] for p in products])
    out = []
    for p in products:
        variants = ranked(offers.get(p["id"]), region)
        if not variants:
            out.append({**p, "stock": 0, "offers": [], "delivery": None, "warehouse_id": None})
            continue
        main = variants[0]
        q = apply_offer(p, main)
        q["delivery"] = delivery(main["warehouse"], region)
        q["warehouse_name"] = main["warehouse"].get("name", "")
        q["warehouse_region"] = main["warehouse"].get("region", "")
        q["offers"] = [summary(p, o, user) for o in variants[1:]]
        out.append(q)
    return out


async def line_products(cart_items, products_map: dict, user) -> dict:
    """Adds 'pid@warehouse' keys: the product priced from the warehouse chosen for that cart line."""
    offers = await load_offers({i["product_id"] for i in cart_items})
    region = (user or {}).get("region")
    out = dict(products_map)
    for i in cart_items:
        base = products_map.get(i["product_id"])
        if not base:
            continue
        o = pick(offers.get(i["product_id"]), region, i.get("warehouse_id"))
        out[line_key(i)] = _priced(base, o, user)
    return out


def _priced(base: dict, offer, user) -> dict:
    p = apply_offer(base, offer)
    if offer:
        # base is already the client's view; re-apply wholesale on top of the warehouse prices
        p = client_product({**p, "discount_active": base.get("discount_active"), "discount_tiers": base.get("discount_tiers")}, user)
        p["warehouse_name"] = offer["warehouse"].get("name", "")
        p["delivery"] = delivery(offer["warehouse"], (user or {}).get("region"))
    return p


def line_key(item) -> str:
    return f'{item["product_id"]}@{item.get("warehouse_id") or ""}'
