"""Products and Categories routes"""
import re
from fastapi import APIRouter, HTTPException, Depends, UploadFile, File, Query
from fastapi.responses import StreamingResponse
from typing import List, Optional
from pydantic import BaseModel
from datetime import datetime, timedelta, timezone
import uuid

from database import db, get_current_user, optional_store_user, live_price_query
from routes.action_logs import log_action
from models import (
    ProductCreate, ProductUpdate, ProductResponse,
    CategoryCreate, CategoryUpdate, CategoryResponse, CategoryReorder
)

router = APIRouter(tags=["products"])


NEW_BADGE_DAYS = 14


def _ensure_new_status(product: dict) -> dict:
    """Auto-expire 'is_new' if new_until passed. Mutates and returns dict."""
    if not product:
        return product
    if product.get("is_new"):
        new_until = product.get("new_until")
        if new_until:
            try:
                until_dt = datetime.fromisoformat(str(new_until).replace("Z", "+00:00"))
                if until_dt.tzinfo is None:
                    until_dt = until_dt.replace(tzinfo=timezone.utc)
                if until_dt <= datetime.now(timezone.utc):
                    product["is_new"] = False
            except Exception:
                pass
    return product


async def _global_stock_sync() -> bool:
    s = await db.settings.find_one({"key": "stock_sync_settings"})
    return (s.get("value", {}) if s else {}).get("stock_sync_enabled", True)


def _apply_availability(product: dict, global_sync: bool) -> dict:
    """Effective in_stock: global sync ON -> by warehouse stock (bypasses manual flag);
    OFF -> by manual_available flag set on the product card."""
    if not product:
        return product
    from routes.features import is_on
    if not is_on("discounts"):
        product["discount_active"] = False
        product["discount_tiers"] = []
    if global_sync:
        product["in_stock"] = (product.get("stock", 0) or 0) > 0
    else:
        product["in_stock"] = bool(product.get("manual_available", True))
    return product


def _public_product(product: dict) -> dict:
    """Strip the internal cost field before a product reaches an unauthenticated or
    non-staff visitor (SEC-02). min_price stays: the storefront already clamps and charges
    at that floor, so it is not confidential; purchase_price (supplier cost / margin) is."""
    if not product:
        return product
    product.pop("purchase_price", None)
    return product


async def storefront_products(products, user):
    from offers import with_offers
    products = await with_offers(products, user)
    if not user or user.get("role") != "admin":
        # the wholesale price is shown only to wholesale clients, as their price
        from database import client_product
        # purchase_price (supplier cost) comes back from the warehouse offer: never show it (SEC-02)
        products = [{k: v for k, v in client_product(p, user).items() if k not in ("wholesale_price", "purchase_price")} for p in products]
    if not products or not user or user.get("role", "user") != "user":
        return products
    member = await db.partner_members.find_one({"_id":user["id"], "partner_enabled":True}, {"_id":1})
    if not member:
        return products
    from partner_service import unit_terms, get_member
    from routes.orders import partner_base_lines
    prices = await partner_base_lines(user, [{"product_id":p["id"],"quantity":1} for p in {p["id"]:p for p in products}.values()])
    member = await get_member(user["id"])
    final = {i["product_id"]:unit_terms(member,i["product_id"],i["price"])["final_price"] for i in prices}
    public = []
    for p in products:
        if p["id"] not in final:
            continue
        clean = {k:v for k,v in p.items() if k not in ("purchase_price","min_price","original_price",
                 "individual_price","base_price","wholesale_price","retail_price","promo_price","percent",
                 "discount_value","discount_label","discount_type","discount_description")}
        public.append({**clean, "price":final[p["id"]], "final_prices":True, "discount_active":False,"discount_tiers":[]})
    return public


@router.post("/shop/prices")
async def shop_prices(body: dict, user=Depends(get_current_user)):
    ids = body.get("product_ids")
    if not isinstance(ids,list) or len(ids)>1000 or any(not isinstance(key,str) for key in ids):
        raise HTTPException(422,"Некорректные товары")
    products=await db.products.find({"id":{"$in":ids}},{"_id":0,"id":1,"price":1,"wholesale_price":1,"min_price":1}).to_list(len(ids) or 1)
    return {"prices":{p["id"]:p["price"] for p in await storefront_products(products,user)}}


# ==================== CATEGORIES ====================

@router.get("/categories", response_model=List[CategoryResponse])
async def get_categories():
    categories = await db.categories.find({}, {"_id": 0}).to_list(200)
    # Sort by display_order, fallback to name for those without
    categories.sort(key=lambda c: (c.get("display_order", 9999), c.get("name", "")))
    return categories


@router.get("/categories/display-settings")
async def get_categories_display_settings():
    """Public endpoint: returns columns_count for the catalog page categories grid."""
    s = await db.settings.find_one({"key": "categories_display"}, {"_id": 0})
    return {"columns_count": (s or {}).get("value", {}).get("columns_count", 4)}


@router.put("/categories/display-settings")
async def update_categories_display_settings(data: dict, user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    columns = int(data.get("columns_count", 4))
    columns = max(2, min(6, columns))
    await db.settings.update_one(
        {"key": "categories_display"},
        {"$set": {"value": {"columns_count": columns}}},
        upsert=True,
    )
    return {"columns_count": columns}


@router.post("/categories/reorder")
async def reorder_categories(data: CategoryReorder, user=Depends(get_current_user)):
    """Bulk reorder: ordered_ids = full list of category IDs in the desired order."""
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    for idx, cat_id in enumerate(data.ordered_ids):
        await db.categories.update_one({"id": cat_id}, {"$set": {"display_order": idx}})
    if data.columns_count is not None:
        columns = max(2, min(6, int(data.columns_count)))
        await db.settings.update_one(
            {"key": "categories_display"},
            {"$set": {"value": {"columns_count": columns}}},
            upsert=True,
        )
    return {"success": True, "count": len(data.ordered_ids)}


@router.post("/categories", response_model=CategoryResponse)
async def create_category(data: CategoryCreate, user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    category_id = str(uuid.uuid4())
    category = {
        "id": category_id,
        **data.model_dump()
    }
    await db.categories.insert_one(category)
    return category


@router.put("/categories/{category_id}", response_model=CategoryResponse)
async def update_category(category_id: str, data: CategoryUpdate, user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    update_data = {k: v for k, v in data.model_dump().items() if v is not None}
    if not update_data:
        raise HTTPException(status_code=400, detail="No data to update")
    
    result = await db.categories.update_one({"id": category_id}, {"$set": update_data})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Category not found")
    
    category = await db.categories.find_one({"id": category_id}, {"_id": 0})
    return category


@router.delete("/categories/{category_id}")
async def delete_category(category_id: str, user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    category = await db.categories.find_one({"id": category_id}, {"_id": 0})
    if not category:
        raise HTTPException(status_code=404, detail="Category not found")
    
    await db.categories.delete_one({"id": category_id})
    await db.products.update_many({"category_id": category_id}, {"$set": {"category_id": None}})

    # Log for revert (re-insert on revert)
    await log_action(
        action=f"Удаление категории: {category.get('name', '')}",
        user_id=user["id"],
        user_name=user.get("name", user.get("email")),
        user_role=user.get("role"),
        method="DELETE",
        path=f"/categories/{category_id}",
        status_code=200,
        details={"category_name": category.get("name")},
        before_state={**category},
        collection_name="categories",
        document_id=category_id,
    )

    return {"message": "Category deleted"}


# ==================== PRODUCTS ====================

@router.get("/products/popular", response_model=List[ProductResponse], response_model_exclude_unset=True)
async def get_popular_products(limit: int = 6, user=Depends(optional_store_user)):
    """Get popular products based on order count.

    Pulls top product IDs by total ordered quantity, then filters by those
    that still exist in the catalog. Oversamples (×5) so that deleted
    products don't reduce the result set below `limit`.
    """
    oversample = max(limit * 5, 30)
    pipeline = [
        {"$unwind": "$items"},
        {"$group": {"_id": "$items.product_id", "order_count": {"$sum": "$items.quantity"}}},
        {"$sort": {"order_count": -1}},
        {"$limit": oversample},
    ]
    popular_ids = await db.orders.aggregate(pipeline).to_list(oversample)

    products: List[dict] = []
    if popular_ids:
        product_ids = [p["_id"] for p in popular_ids]
        existing = await db.products.find({"id": {"$in": product_ids}}, {"_id": 0}).to_list(len(product_ids))
        id_to_count = {p["_id"]: p["order_count"] for p in popular_ids}
        existing.sort(key=lambda x: id_to_count.get(x["id"], 0), reverse=True)
        products = existing[:limit]

    # Top up with newest products if we still don't have enough (e.g. brand-new store, few orders)
    if len(products) < limit:
        already = {p["id"] for p in products}
        extra_needed = limit - len(products)
        # Prefer newer products as a fallback
        extras = await db.products.find(
            {"id": {"$nin": list(already)}}, {"_id": 0}
        ).sort("created_at", -1).limit(extra_needed).to_list(extra_needed)
        products.extend(extras)

    gsync = await _global_stock_sync()
    return await storefront_products([_public_product(_apply_availability(p, gsync)) for p in products], user)



@router.get("/products/filters")
async def get_product_filters():
    """Get unique manufacturers and warehouses for filter dropdowns"""
    manufacturers = await db.products.distinct("manufacturer")
    warehouses = await db.products.distinct("warehouse")
    manufacturers = sorted([m for m in manufacturers if m])
    warehouses = sorted([w for w in warehouses if w])
    regions = sorted([r for r in await db.warehouses.distinct("region") if r])
    return {"manufacturers": manufacturers, "warehouses": warehouses, "regions": regions}



@router.get("/products/new-summary")
async def get_new_summary(user=Depends(optional_store_user)):
    """Public endpoint: returns aggregate info about active 'Новинки' products for the catalog banner.

    Returns:
      - total_count: number of products with is_new=true and (new_until None OR > now)
      - earliest_until: closest new_until ISO datetime
      - featured: up to 10 newest products (sorted by created_at descending) with id/name/image/price/manufacturer/article/stock
    """
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()
    query = {
        "is_new": True,
        "$or": [
            {"new_until": None},
            {"new_until": {"$gt": now_iso}},
        ],
    }
    products = await db.products.find(query, {"_id": 0}).to_list(500)
    total_count = len(products)
    earliest_until: Optional[str] = None
    for p in products:
        nu = p.get("new_until")
        if nu and (earliest_until is None or str(nu) < str(earliest_until)):
            earliest_until = nu

    # Sort by created_at descending so newest first; fall back to no-key
    def _created_at(p):
        ca = p.get("created_at")
        return str(ca) if ca else ""
    products_sorted = sorted(products, key=_created_at, reverse=True)

    featured = []
    for p in products_sorted[:10]:
        featured.append({
            "id": p.get("id"),
            "name": p.get("name"),
            "image_url": p.get("image_url"),
            "price": p.get("price"),
            "manufacturer": p.get("manufacturer"),
            "article": p.get("article"),
            "stock": p.get("stock", 0),
            "new_until": p.get("new_until"),
        })
    return {
        "total_count": total_count,
        "earliest_until": earliest_until,
        "featured": await storefront_products(featured,user),
    }


@router.get("/products/discount-summary")
async def get_discount_summary(user=Depends(optional_store_user)):
    """Public endpoint: returns aggregate info about active discounts for the catalog promo banner.

    Returns:
      - total_count: number of products on sale (active promo OR tier discount)
      - max_percent: highest percent across active promos and tiers
      - earliest_until: closest discount_until ISO datetime (only for time-bound promos)
      - featured: up to 3 sample products (id, name, image_url, price, percent)
    """
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()
    query = {
        "$or": [
            {
                "$and": [
                    {"discount_active": True},
                    {"$or": [
                        {"discount_until": None},
                        {"discount_until": ""},
                        {"discount_until": {"$gt": now_iso}}
                    ]}
                ]
            },
            {"discount_tiers": {"$exists": True, "$type": "array", "$ne": []}}
        ]
    }
    products = await db.products.find(query, {"_id": 0}).to_list(500)
    total_count = len(products)
    max_percent = 0.0
    earliest_until: Optional[str] = None
    featured = []
    for p in products:
        # Highest percent from active promo
        if p.get("discount_active") and p.get("discount_type") == "percent":
            val = float(p.get("discount_value") or 0)
            if val > max_percent:
                max_percent = val
        # Highest percent from tiers
        for t in (p.get("discount_tiers") or []):
            if isinstance(t, dict) and t.get("type") == "percent":
                val = float(t.get("value") or 0)
                if val > max_percent:
                    max_percent = val
        # Earliest expiration
        du = p.get("discount_until")
        if du:
            if earliest_until is None or str(du) < str(earliest_until):
                earliest_until = du
    # Featured: top 3 by discount percent
    def _percent_of(p):
        candidates = [0.0]
        if p.get("discount_active") and p.get("discount_type") == "percent":
            candidates.append(float(p.get("discount_value") or 0))
        for t in (p.get("discount_tiers") or []):
            if isinstance(t, dict) and t.get("type") == "percent":
                candidates.append(float(t.get("value") or 0))
        return max(candidates)
    products_sorted = sorted(products, key=_percent_of, reverse=True)
    for p in products_sorted[:10]:
        featured.append({
            "id": p.get("id"),
            "name": p.get("name"),
            "image_url": p.get("image_url"),
            "price": p.get("price"),
            "percent": _percent_of(p),
            "manufacturer": p.get("manufacturer"),
            "article": p.get("article"),
            "stock": p.get("stock", 0),
        })
    return {
        "total_count": total_count,
        "max_percent": max_percent,
        "earliest_until": earliest_until,
        "featured": await storefront_products(featured,user),
    }


@router.get("/products", response_model=List[ProductResponse], response_model_exclude_unset=True)
async def get_products(
    search: Optional[str] = None,
    category_id: Optional[str] = None,
    manufacturer: Optional[str] = None,
    warehouse: Optional[str] = None,
    region: Optional[str] = None,
    in_stock: Optional[bool] = None,
    price_min: Optional[float] = None,
    price_max: Optional[float] = None,
    virtual_category: Optional[str] = None,  # "assortment" | "new" | "discounted"
    limit: int = Query(1000, ge=1, le=1000),
    skip: int = Query(0, ge=0),
    user=Depends(optional_store_user)
):
    query = {}
    if search:
        query["$or"] = [
            {"name": {"$regex": re.escape(search), "$options": "i"}},
            {"article": {"$regex": re.escape(search), "$options": "i"}},
            {"cross_articles": {"$regex": re.escape(search), "$options": "i"}},
            {"manufacturer": {"$regex": re.escape(search), "$options": "i"}},
            {"description": {"$regex": re.escape(search), "$options": "i"}}
        ]
    if category_id:
        query["category_id"] = category_id
    if manufacturer:
        query["manufacturer"] = manufacturer
    if warehouse:
        query["warehouse"] = warehouse
    if region:
        query["stock_regions"] = region
    if in_stock:
        query["stock"] = {"$gt": 0}
    if price_min is not None or price_max is not None:
        price_q = {}
        if price_min is not None:
            price_q["$gte"] = price_min
        if price_max is not None:
            price_q["$lte"] = price_max
        query["price"] = price_q

    # Virtual category filters
    if virtual_category == "new":
        now_iso = datetime.now(timezone.utc).isoformat()
        query["is_new"] = True
        query["$and"] = query.get("$and", []) + [{
            "$or": [
                {"new_until": None},
                {"new_until": {"$gt": now_iso}}
            ]
        }]
    elif virtual_category == "discounted":
        now_iso = datetime.now(timezone.utc).isoformat()
        # Include products with either an active promo discount OR non-empty tiered discounts
        query["$and"] = query.get("$and", []) + [{
            "$or": [
                {
                    "$and": [
                        {"discount_active": True},
                        {"$or": [
                            {"discount_until": None},
                            {"discount_until": ""},
                            {"discount_until": {"$gt": now_iso}}
                        ]}
                    ]
                },
                {"discount_tiers": {"$exists": True, "$type": "array", "$ne": []}}
            ]
        }]
    # "assortment" or no virtual category — no filter

    products = await db.products.find(query, {"_id": 0}).sort([("created_at", -1), ("id", 1)]).skip(skip).limit(min(limit, 1000)).to_list(min(limit, 1000))
    gsync = await _global_stock_sync()
    return await storefront_products([_public_product(_apply_availability(_ensure_new_status(p), gsync)) for p in products], user)


@router.get("/products/search")
async def search_products_autocomplete(q: str, limit: int = 8, user=Depends(optional_store_user)):
    """Quick search for autocomplete dropdown - searches by name and article"""
    if not q or len(q) < 2:
        return {"products": []}
    
    query = {
        "$or": [
            {"name": {"$regex": re.escape(q), "$options": "i"}},
            {"article": {"$regex": re.escape(q), "$options": "i"}},
            {"cross_articles": {"$regex": re.escape(q), "$options": "i"}}
        ]
    }
    
    products = await db.products.find(query, {"_id": 0}).limit(min(limit, 20)).to_list(20)
    gsync = await _global_stock_sync()
    return {"products": await storefront_products([_public_product(_apply_availability(p, gsync)) for p in products], user)}


@router.get("/products/search-with-alternatives")
async def search_products_with_alternatives(search: str, limit: int = 50, user=Depends(optional_store_user)):
    """Search products with exact matches first, then alternatives from cross_articles"""
    if not search:
        return {"exact": [], "alternatives": []}
    
    search_upper = search.upper().strip()
    
    exact_match = await db.products.find_one(
        {"article": {"$regex": f"^{re.escape(search)}$", "$options": "i"}},
        {"_id": 0}
    )
    
    alternatives = []
    if search_upper:
        alt_query = {
            "$and": [
                {"cross_articles": {"$regex": re.escape(search), "$options": "i"}},
                {"article": {"$not": {"$regex": f"^{re.escape(search)}$", "$options": "i"}}}
            ]
        }
        alternatives = await db.products.find(alt_query, {"_id": 0}).limit(limit).to_list(limit)
    
    name_matches = []
    if not exact_match:
        name_query = {"name": {"$regex": re.escape(search), "$options": "i"}}
        name_matches = await db.products.find(name_query, {"_id": 0}).limit(limit).to_list(limit)

    gsync = await _global_stock_sync()
    exact_out = [exact_match] if exact_match else name_matches
    return {
        "exact": await storefront_products([_public_product(_apply_availability(p, gsync)) for p in exact_out], user),
        "alternatives": await storefront_products([_public_product(_apply_availability(p, gsync)) for p in alternatives], user)
    }


@router.get("/products/my-individual-prices")
async def get_my_individual_prices(user=Depends(get_current_user)):
    """Return the authenticated user's approved individual (negotiated) prices."""
    if await db.partner_members.find_one({"_id":user["id"],"partner_enabled":True},{"_id":1}):
        return {"prices":{}}
    rows = await db.individual_prices.find(
        live_price_query(user_id=user["id"]), {"_id": 0, "product_id": 1, "price": 1, "expires_at": 1}
    ).to_list(1000)
    return {"prices": {r["product_id"]: r["price"] for r in rows},
            "expires": {r["product_id"]: r["expires_at"] for r in rows}}



@router.get("/products/{product_id}", response_model=ProductResponse, response_model_exclude_unset=True)
async def get_product(product_id: str, user=Depends(optional_store_user)):
    product = await db.products.find_one({"id": product_id}, {"_id": 0})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    gsync = await _global_stock_sync()
    return (await storefront_products([_public_product(_apply_availability(_ensure_new_status(product), gsync))], user))[0]


@router.post("/products", response_model=ProductResponse)
async def create_product(data: ProductCreate, user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    product_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    payload = data.model_dump()
    # Auto-set is_new / new_until on creation if not explicitly provided
    if payload.get("is_new") is None:
        payload["is_new"] = True
    if payload.get("new_until") is None:
        payload["new_until"] = (now + timedelta(days=NEW_BADGE_DAYS)).isoformat()

    # If discount is being activated without a type, default to 'percent'
    if payload.get("discount_active") is True and payload.get("discount_type") in (None, ""):
        payload["discount_type"] = "percent"

    # Initialize promo remaining stock from allocation
    if payload.get("promo_allocated_stock") is not None and payload.get("promo_remaining_stock") is None:
        payload["promo_remaining_stock"] = payload["promo_allocated_stock"]

    # Floor price: default to purchase_price + 30% if not provided
    if payload.get("min_price") in (None, 0):
        pp = payload.get("purchase_price") or 0
        if pp:
            payload["min_price"] = round(pp * 1.3, 2)

    product = {
        "id": product_id,
        "created_at": now.isoformat(),
        **payload
    }
    await db.products.insert_one(product)
    if product.get("stock"):
        from routes.warehouse import set_total_stock
        await set_total_stock(product_id, product["stock"], user.get("name", user.get("email", "")), "Начальный остаток при создании товара")
    gsync = await _global_stock_sync()
    return _apply_availability(_ensure_new_status(product), gsync)


@router.put("/products/{product_id}", response_model=ProductResponse)
async def update_product(product_id: str, data: ProductUpdate, user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    update_data = {k: v for k, v in data.model_dump().items() if v is not None}
    from routes.features import is_on
    if not is_on("discounts"):
        # discounts are hidden while the feature is off: never overwrite the saved ones
        update_data = {k: v for k, v in update_data.items() if not k.startswith(("discount_", "promo_"))}
    if not update_data:
        raise HTTPException(status_code=400, detail="No data to update")

    # If is_new is explicitly toggled to True and no new_until was provided,
    # extend it for another 14 days from now (manual "renew newness")
    if update_data.get("is_new") is True and "new_until" not in update_data:
        update_data["new_until"] = (datetime.now(timezone.utc) + timedelta(days=NEW_BADGE_DAYS)).isoformat()
    # If is_new=False, clear new_until
    if update_data.get("is_new") is False:
        update_data["new_until"] = None

    # If discount is being activated without a type, default to 'percent' (server-side safety net)
    if update_data.get("discount_active") is True and update_data.get("discount_type") in (None, ""):
        update_data["discount_type"] = "percent"

    # When admin sets/changes promo allocation, reset the remaining counter to match
    if "promo_allocated_stock" in update_data and "promo_remaining_stock" not in update_data:
        update_data["promo_remaining_stock"] = update_data["promo_allocated_stock"]

    before = await db.products.find_one({"id": product_id}, {"_id": 0, "price": 1, "stock": 1})
    if not before:
        raise HTTPException(status_code=404, detail="Product not found")
    # stock lives on warehouses: a number typed in the card is booked as an adjustment
    new_stock = update_data.pop("stock", None)
    if update_data:
        await db.products.update_one({"id": product_id}, {"$set": update_data})
    if new_stock is not None and new_stock != (before.get("stock") or 0):
        from routes.warehouse import set_total_stock
        await set_total_stock(product_id, new_stock, user.get("name", user.get("email", "")), "Изменение остатка в карточке товара")
    
    product = await db.products.find_one({"id": product_id}, {"_id": 0})
    from notify import notify_favorites_change
    await notify_favorites_change(product_id, before, product)
    gsync = await _global_stock_sync()
    return _apply_availability(_ensure_new_status(product), gsync)


@router.delete("/products/{product_id}")
async def delete_product(product_id: str, user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    result = await db.products.delete_one({"id": product_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Product not found")
    await db.stock_levels.delete_many({"product_id": product_id})
    return {"message": "Product deleted"}


# ==================== ADMIN: catalog listing (search/sort/paginate) ====================

SORT_FIELDS = {"name", "price", "stock", "created_at", "manufacturer", "article"}


def _build_admin_query(search, category_id, manufacturer, in_stock, discounted):
    query = {}
    if search:
        query["$or"] = [
            {"name": {"$regex": re.escape(search), "$options": "i"}},
            {"article": {"$regex": re.escape(search), "$options": "i"}},
            {"cross_articles": {"$regex": re.escape(search), "$options": "i"}},
            {"manufacturer": {"$regex": re.escape(search), "$options": "i"}},
            {"description": {"$regex": re.escape(search), "$options": "i"}},
        ]
    if category_id:
        query["category_id"] = category_id
    if manufacturer:
        query["manufacturer"] = manufacturer
    if in_stock is True:
        query["stock"] = {"$gt": 0}
    elif in_stock is False:
        query["stock"] = {"$lte": 0}
    if discounted is True:
        query["discount_active"] = True
    return query


@router.get("/admin/products")
async def admin_list_products(
    search: Optional[str] = None,
    category_id: Optional[str] = None,
    manufacturer: Optional[str] = None,
    in_stock: Optional[bool] = None,
    discounted: Optional[bool] = None,
    sort_by: str = "created_at",
    sort_order: str = "desc",
    page: int = 1,
    page_size: int = 50,
    user=Depends(get_current_user),
):
    """Admin product listing: search by article/manufacturer/description/name, sort & paginate."""
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")

    query = _build_admin_query(search, category_id, manufacturer, in_stock, discounted)
    sort_field = sort_by if sort_by in SORT_FIELDS else "created_at"
    direction = -1 if sort_order == "desc" else 1
    page = max(1, page)
    page_size = min(max(1, page_size), 200)

    total = await db.products.count_documents(query)
    cursor = db.products.find(query, {"_id": 0}).sort(sort_field, direction).skip((page - 1) * page_size).limit(page_size)
    items = await cursor.to_list(page_size)
    gsync = await _global_stock_sync()
    return {
        "items": [_apply_availability(_ensure_new_status(p), gsync) for p in items],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/admin/products/ids")
async def admin_product_ids(
    search: Optional[str] = None,
    category_id: Optional[str] = None,
    manufacturer: Optional[str] = None,
    in_stock: Optional[bool] = None,
    discounted: Optional[bool] = None,
    user=Depends(get_current_user),
):
    """Return all product IDs matching the current filter (for 'select all matching')."""
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    query = _build_admin_query(search, category_id, manufacturer, in_stock, discounted)
    docs = await db.products.find(query, {"_id": 0, "id": 1}).to_list(100000)
    return {"ids": [d["id"] for d in docs], "total": len(docs)}


class CategoryDiscountIn(BaseModel):
    category_id: str
    action: str = "apply"              # 'apply' | 'clear'
    discount_type: str = "percent"     # 'percent' | 'amount'
    discount_value: float = 0
    discount_until: Optional[str] = None
    discount_label: Optional[str] = ""


@router.post("/admin/products/category-discount")
async def admin_category_discount(data: CategoryDiscountIn, user=Depends(get_current_user)):
    """Apply (or clear) one discount for every product of a category, including its subcategories."""
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    if not await db.categories.find_one({"id": data.category_id}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Категория не найдена")
    cat_ids, frontier = [data.category_id], [data.category_id]
    while frontier:
        children = [c["id"] for c in await db.categories.find({"parent_id": {"$in": frontier}}, {"_id": 0, "id": 1}).to_list(1000)]
        frontier = [c for c in children if c not in cat_ids]
        cat_ids.extend(frontier)
    match = {"category_id": {"$in": cat_ids}}
    if data.action == "clear":
        res = await db.products.update_many(match, {"$set": {
            "discount_active": False, "discount_value": 0, "discount_until": None, "discount_label": "", "discount_type": None,
        }})
        return {"success": True, "matched_count": res.matched_count}
    if data.action != "apply":
        raise HTTPException(status_code=400, detail="Неизвестное действие")
    if data.discount_type not in ("percent", "amount"):
        raise HTTPException(status_code=400, detail="Неверный тип скидки")
    if data.discount_value <= 0 or (data.discount_type == "percent" and data.discount_value > 90):
        raise HTTPException(status_code=400, detail="Скидка: от 1 до 90% или сумма больше 0")
    if not data.discount_until:
        raise HTTPException(status_code=400, detail="Укажите дату окончания акции")
    try:
        if datetime.fromisoformat(str(data.discount_until)[:10]).date() < datetime.now(timezone.utc).date():
            raise HTTPException(status_code=400, detail="Дата окончания уже прошла")
    except ValueError:
        raise HTTPException(status_code=400, detail="Неверная дата окончания")
    res = await db.products.update_many(match, {"$set": {
        "discount_active": True, "discount_type": data.discount_type, "discount_value": round(float(data.discount_value), 2),
        "discount_until": str(data.discount_until)[:10], "discount_label": (data.discount_label or "").strip()[:60],
    }})
    return {"success": True, "matched_count": res.matched_count}


ALLOWED_BULK_FIELDS = {
    "is_original", "has_guarantee", "is_new", "bonus_eligible",
    "discount_active", "discount_type", "discount_value", "discount_label", "discount_until",
    "stock", "delivery_days", "category_id", "manufacturer", "warehouse",
}


@router.post("/admin/products/bulk")
async def admin_bulk_products(payload: dict, user=Depends(get_current_user)):
    """Bulk operations on products.

    Body: {
      product_ids?: [...],            # explicit selection
      apply_all?: bool,               # apply to ALL products matching the filter below
      search?, category_id?, manufacturer?, in_stock?, discounted?,   # filter (when apply_all)
      action: "set_fields"|"clear_discount"|"extend_discount"|"adjust_price"|"delete",
      payload: {...}
    }
    """
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")

    action = payload.get("action")
    data = payload.get("payload") or {}

    if payload.get("apply_all"):
        match = _build_admin_query(
            payload.get("search"), payload.get("category_id"), payload.get("manufacturer"),
            payload.get("in_stock"), payload.get("discounted"),
        )
    else:
        ids = payload.get("product_ids") or []
        if not isinstance(ids, list) or not ids:
            raise HTTPException(status_code=400, detail="product_ids required")
        match = {"id": {"$in": ids}}

    if action == "delete":
        if payload.get("apply_all") and not data.get("confirm_all"):
            raise HTTPException(status_code=400, detail="confirm_all required for delete-all")
        ids = await db.products.distinct("id", match)
        res = await db.products.delete_many(match)
        await db.stock_levels.delete_many({"product_id": {"$in": ids}})
        return {"success": True, "modified_count": res.deleted_count}

    if action == "set_fields":
        set_data = {k: v for k, v in data.items() if k in ALLOWED_BULK_FIELDS}
        if not set_data:
            raise HTTPException(status_code=400, detail="No valid fields")
        # New-badge handling
        if set_data.get("is_new") is True and "new_until" not in set_data:
            set_data["new_until"] = (datetime.now(timezone.utc) + timedelta(days=NEW_BADGE_DAYS)).isoformat()
        if set_data.get("is_new") is False:
            set_data["new_until"] = None
        if set_data.get("discount_active") is True and set_data.get("discount_type") in (None, ""):
            set_data["discount_type"] = "percent"
        new_stock = set_data.pop("stock", None)
        if new_stock is not None:
            from routes.warehouse import set_total_stock
            ids = await db.products.distinct("id", match)
            for pid in ids:
                await set_total_stock(pid, new_stock, user.get("name", user.get("email", "")), "Массовое изменение остатка")
            if not set_data:
                return {"success": True, "modified_count": len(ids)}
        res = await db.products.update_many(match, {"$set": set_data})
        return {"success": True, "modified_count": res.modified_count}

    if action == "clear_discount":
        res = await db.products.update_many(match, {"$set": {
            "discount_active": False, "discount_value": 0, "discount_until": None,
            "discount_label": "", "discount_type": None, "discount_tiers": [],
        }})
        return {"success": True, "modified_count": res.modified_count}

    if action == "extend_discount":
        until = data.get("discount_until")
        if not until:
            raise HTTPException(status_code=400, detail="discount_until required")
        res = await db.products.update_many(match, {"$set": {"discount_until": until, "discount_active": True}})
        return {"success": True, "modified_count": res.modified_count}

    if action == "adjust_price":
        mode = data.get("mode", "percent")
        value = float(data.get("value", 0) or 0)
        direction = data.get("direction", "inc")
        sign = 1 if direction == "inc" else -1
        if mode == "percent":
            factor = 1 + sign * (value / 100)
            expr = {"$round": [{"$max": [0, {"$multiply": ["$price", factor]}]}, 2]}
        else:
            expr = {"$round": [{"$max": [0, {"$add": ["$price", sign * value]}]}, 2]}
        res = await db.products.update_many(match, [{"$set": {"price": expr}}])
        return {"success": True, "modified_count": res.modified_count}

    raise HTTPException(status_code=400, detail="Unknown action")


@router.get("/products/{product_id}/related", response_model=List[ProductResponse], response_model_exclude_unset=True)
async def get_related_products(product_id: str, limit: int = 4, user=Depends(optional_store_user)):
    """Get related products from same category"""
    product = await db.products.find_one({"id": product_id}, {"_id": 0})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    
    query = {"id": {"$ne": product_id}}
    
    if product.get("category_id"):
        query["category_id"] = product["category_id"]
    
    related = await db.products.find(query, {"_id": 0}).limit(limit).to_list(limit)
    
    if len(related) < limit:
        additional_query = {"id": {"$nin": [product_id] + [r["id"] for r in related]}}
        additional = await db.products.find(additional_query, {"_id": 0}).limit(limit - len(related)).to_list(limit)
        related.extend(additional)
    
    return await storefront_products([_public_product(r) for r in related], user)



# ==================== PRODUCT IMPORT/EXPORT ====================

@router.post("/admin/products/import")
async def import_products(file: UploadFile = File(...), user=Depends(get_current_user)):
    """Import products from CSV file"""
    import csv
    import io
    
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    if not file.filename.endswith('.csv'):
        raise HTTPException(status_code=400, detail="File must be CSV")
    
    content = await file.read()
    try:
        text = content.decode('utf-8-sig')
    except UnicodeDecodeError:
        text = content.decode('cp1251')
    
    reader = csv.DictReader(io.StringIO(text), delimiter=';')
    
    imported = 0
    errors = []
    
    for row in reader:
        try:
            article = row.get('Артикул', '').strip()
            if not article:
                continue
            
            existing = await db.products.find_one({"article": article})
            
            product_data = {
                "name": row.get('Наименование', '').strip(),
                "article": article,
                "manufacturer": row.get('Производитель', '').strip(),
                "price": float(row.get('Цена', '0').replace(',', '.').replace(' ', '') or '0'),
                "stock": int(float(row.get('Остаток', '0').replace(',', '.').replace(' ', '') or '0')),
                "description": row.get('Описание', '').strip(),
                "cross_articles": row.get('Кросс-артикулы', '').strip(),
                "delivery_days": int(row.get('Срок доставки', '3') or '3'),
            }
            
            from routes.warehouse import set_total_stock
            new_stock = product_data.pop("stock")
            if existing:
                await db.products.update_one({"article": article}, {"$set": product_data})
                pid = existing["id"]
            else:
                pid = product_data["id"] = str(uuid.uuid4())
                product_data["image_url"] = ""
                product_data["images"] = []
                product_data["category_id"] = None
                await db.products.insert_one({**product_data, "stock": 0})
            await set_total_stock(pid, new_stock, user.get("name", user.get("email", "")), "Импорт товаров из файла")
            
            imported += 1
        except Exception as e:
            errors.append(f"Row error: {str(e)}")
    
    return {
        "success": True,
        "imported": imported,
        "errors": errors[:10]
    }


@router.get("/admin/products/export")
async def export_products(user=Depends(get_current_user)):
    """Export products to CSV"""
    import csv
    import io
    
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    products = await db.products.find({}, {"_id": 0}).to_list(10000)
    
    output = io.StringIO()
    writer = csv.writer(output, delimiter=';')
    
    writer.writerow(['Артикул', 'Наименование', 'Производитель', 'Цена', 'Остаток', 'Описание', 'Кросс-артикулы', 'Срок доставки', 'Категория'])
    
    categories = await db.categories.find({}, {"_id": 0}).to_list(100)
    cat_map = {c["id"]: c["name"] for c in categories}
    
    for p in products:
        writer.writerow([
            p.get('article', ''),
            p.get('name', ''),
            p.get('manufacturer', ''),
            p.get('price', 0),
            p.get('stock', 0),
            p.get('description', ''),
            p.get('cross_articles', ''),
            p.get('delivery_days', 3),
            cat_map.get(p.get('category_id'), '')
        ])
    
    output.seek(0)
    
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=products.csv"}
    )
