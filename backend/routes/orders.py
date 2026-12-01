"""Cart, Orders, and Favorites routes"""
import contextvars
import hashlib
import json
from checkout_lines import base_unit, private_lines, finalize_lines, safe_line
from partner_service import get_member, require, rub, kopecks, save_snapshot
from purchase_transaction import run_purchase, after_purchase
from fastapi import APIRouter, HTTPException, Depends
from typing import List, Optional
from pydantic import BaseModel
from datetime import datetime, timezone, timedelta
from collections import defaultdict
import uuid

from database import db, get_current_user, client
from database import manager_commission_percent, live_price_query
from offers import line_products, line_key, load_offers, pick
from models import CartItem, OrderCreate, OrderResponse, FavoriteItem
from notify import notify_user, notify_admin
from routes.telegram import send_telegram_order_notification
from routes.credit import has_overdue_deferral, sync_deferral_debt
from routes.balance import refund_cancelled_order, settle_order_refund, unshipped_refund_target
from routes.warehouse import allocate_stock, restore_stock, stock_sync_enabled, restore_order_stock, ensure_available, settle_fulfilment_stock, low_stock_query, default_min_stock

router = APIRouter(tags=["orders"])


# set by the manager cabinet while it places an order on behalf of a client
manager_order = contextvars.ContextVar("manager_order", default=False)


_restore_order_stock = restore_order_stock


def compute_promo_discount(product: dict, base_price: float, quantity: int = 1) -> tuple:
    """Compute promo discount for a product, considering quantity tiers.
    Returns (discounted_price, discount_amount, is_active).
    
    Tier logic:
    - If product.discount_tiers exists and matches quantity → use that tier's value/type
    - Else → fall back to product.discount_type/discount_value (base discount)
    
    Promo applies on top of any base_price (which may already be individual_price or payment-adjusted).
    """
    from routes.features import is_on
    if not is_on("discounts"):
        return base_price, 0, False
    if not product or not product.get("discount_active"):
        return base_price, 0.0, False

    # Promo limited stock exhausted?
    alloc = product.get("promo_allocated_stock")
    if alloc is not None and alloc > 0:
        remaining = product.get("promo_remaining_stock")
        if remaining is None:
            remaining = alloc
        if remaining <= 0:
            return base_price, 0.0, False

    # Check expiry
    until = product.get("discount_until")
    if until:
        try:
            until_dt = datetime.fromisoformat(str(until).replace("Z", "+00:00")) if "T" in str(until) else datetime.fromisoformat(f"{until}T23:59:59+00:00")
            if until_dt <= datetime.now(timezone.utc):
                return base_price, 0.0, False
        except Exception:
            pass

    # Determine effective tier
    dtype = product.get("discount_type")
    dval = float(product.get("discount_value") or 0)

    tiers = product.get("discount_tiers") or []
    if tiers:
        # Sort tiers ascending by min_qty, pick the highest matching
        try:
            sorted_tiers = sorted(
                [t for t in tiers if isinstance(t, dict) and t.get("min_qty") is not None],
                key=lambda t: int(t.get("min_qty", 0))
            )
            best = None
            for t in sorted_tiers:
                if int(t.get("min_qty", 0)) <= quantity:
                    best = t
            if best is not None:
                dtype = best.get("type") or dtype
                dval = float(best.get("value") or 0)
        except Exception:
            pass

    if dval <= 0:
        return base_price, 0.0, False

    if dtype == "percent":
        pct = min(99.0, max(0.0, dval))
        amount = round(base_price * pct / 100, 2)
    elif dtype == "amount":
        amount = max(0.0, dval)
    else:
        return base_price, 0.0, False

    final_price = max(0.0, round(base_price - amount, 2))
    return final_price, round(amount, 2), True



# Helper functions
async def create_admin_activity(user_id: str, user_name: str, activity_type: str, message: str):
    """Create admin activity notification"""
    activity = {
        "id": str(uuid.uuid4()),
        "user_id": user_id,
        "user_name": user_name,
        "type": activity_type,
        "message": message,
        "is_admin_notification": True,
        "read": False,
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    await db.activities.insert_one(activity)


async def create_notification(user_id: str, notif_type: str, title: str, message: str, link: str = None):
    """Create user notification (checks if client notifications enabled)"""
    if user_id != "ADMIN":
        settings = await db.settings.find_one({"type": "notification_settings"}, {"_id": 0})
        if settings and not settings.get("client_notifications_enabled", True):
            return
    notification = {
        "id": str(uuid.uuid4()),
        "user_id": user_id,
        "type": notif_type,
        "title": title,
        "message": message,
        "link": link,
        "read": False,
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    await db.notifications.insert_one(notification)


# ==================== CART ====================

@router.get("/cart")
async def get_cart(user=Depends(get_current_user)):
    return await _build_cart(user)


async def _build_cart(user):
    cart = await db.carts.find_one({"user_id": user["id"]}, {"_id": 0})
    if not cart:
        cart = {"user_id": user["id"], "items": []}
        await db.carts.insert_one(cart)
    
    product_ids = [item["product_id"] for item in cart.get("items", [])]
    if not product_ids:
        return {"items": []}
    
    products = await db.products.find({"id": {"$in": product_ids}}, {"_id": 0}).to_list(len(product_ids))
    from database import client_products_map
    products_map = await line_products(cart.get("items", []), client_products_map(products, user), user)
    
    # Fetch active individual prices for this user
    ind_prices = await db.individual_prices.find(
        live_price_query(user_id=user["id"], product_id={"$in": product_ids}),
        {"_id": 0}
    ).to_list(len(product_ids))
    ind_prices_map = {ip["product_id"]: ip["price"] for ip in ind_prices}
    from routes.features import is_on as _feature_on
    if not _feature_on("price_requests", user):
        ind_prices_map = {}
    
    # Active approved (unused) cart-wide discount for this user
    active_cd = await db.cart_discount_requests.find_one(
        {"user_id": user["id"], "status": "approved"}, {"_id": 0}
    )
    if not _feature_on("cart_discounts", user):
        active_cd = None
    cart_discount_pct = float(active_cd.get("admin_percent") or 0) if active_cd else 0.0

    items_with_details = []
    for item in cart.get("items", []):
        product = products_map.get(line_key(item))
        if product:
            ind_price = ind_prices_map.get(item["product_id"])
            base_price = ind_price if ind_price is not None else product["price"]
            # Apply promo discount on top of base price (with tier-aware quantity)
            promo_final, promo_amount, promo_active = compute_promo_discount(product, base_price, item["quantity"])
            final_unit_price = promo_final if promo_active else base_price
            # Cart-wide discount (evenly per item), shown alongside the pre-discount price
            unit_before_cart_discount = final_unit_price
            if cart_discount_pct > 0:
                final_unit_price = round(final_unit_price * (1 - cart_discount_pct / 100), 2)
            # Floor price: never below product's min_price
            floor = product.get("min_price")
            if floor is not None and floor >= 0 and final_unit_price < floor:
                final_unit_price = round(floor, 2)
            items_with_details.append({
                "product_id": item["product_id"],
                "warehouse_id": item.get("warehouse_id"),
                "warehouse_name": product.get("warehouse_name"),
                "delivery": product.get("delivery"),
                "stock": product.get("stock"),
                "name": product["name"],
                "article": product["article"],
                "manufacturer": product.get("manufacturer"),
                "price": final_unit_price,
                "price_before_cart_discount": unit_before_cart_discount,
                "cart_discount_percent": cart_discount_pct,
                "original_price": product["price"],
                "individual_price": ind_price,
                "promo_active": promo_active,
                "promo_amount": promo_amount,
                "promo_discount_type": product.get("discount_type") if promo_active else None,
                "promo_discount_value": product.get("discount_value") if promo_active else None,
                "promo_label": product.get("discount_label") if promo_active else None,
                "promo_until": product.get("discount_until") if promo_active else None,
                "base_price_before_promo": base_price,
                "quantity": item["quantity"],
                "image_url": product.get("image_url"),
                "discount_active": product.get("discount_active", False),
                "discount_until": product.get("discount_until"),
                "discount_tiers": product.get("discount_tiers") or [],
                "stock_regions": product.get("stock_regions") or [],
                "min_price": product.get("min_price"),
            })

    try:
        ind_delivery = float(user.get("delivery_cost")) if user.get("delivery_cost") not in (None, "") else None
    except (TypeError, ValueError):
        ind_delivery = None
    if (await db.partner_members.find_one({"_id": user["id"], "partner_enabled": True}, {"_id":1})):
        priced = await _compute_order_pricing(CartPreviewIn(), user, cart)
        return {"items": priced["items"], "final_prices": True, "delivery_cost": ind_delivery}
    return {"items": items_with_details, "cart_discount": active_cd, "delivery_cost": ind_delivery}


@router.post("/cart/add")
async def add_to_cart(item: CartItem, user=Depends(get_current_user)):
    cart = await db.carts.find_one({"user_id": user["id"]})
    if not item.warehouse_id:
        # no variant chosen: the warehouse closest to the client
        main = pick((await load_offers([item.product_id])).get(item.product_id), user.get("region"))
        item.warehouse_id = main["warehouse_id"] if main else None
    same = lambda i: i["product_id"] == item.product_id and (i.get("warehouse_id") or None) == item.warehouse_id  # noqa: E731
    in_cart = next((i["quantity"] for i in (cart or {}).get("items", []) if same(i)), 0)
    await ensure_available([{"product_id": item.product_id, "warehouse_id": item.warehouse_id, "quantity": in_cart + item.quantity}])
    if not cart:
        await db.carts.insert_one({"user_id": user["id"], "items": [item.model_dump()]})
    else:
        items = cart.get("items", [])
        existing = next((i for i in items if same(i)), None)
        if existing:
            existing["quantity"] += item.quantity
        else:
            items.append(item.model_dump())
        await db.carts.update_one({"user_id": user["id"]}, {"$set": {"items": items}})
    
    return {"message": "Added to cart"}


@router.post("/cart/update")
async def update_cart_item(item: CartItem, user=Depends(get_current_user)):
    await ensure_available([item.model_dump()])
    cart = await db.carts.find_one({"user_id": user["id"]})
    if cart:
        items = cart.get("items", [])
        for i in items:
            if i["product_id"] == item.product_id and (not item.warehouse_id or i.get("warehouse_id") == item.warehouse_id):
                i["quantity"] = item.quantity
                break
        await db.carts.update_one({"user_id": user["id"]}, {"$set": {"items": items}})
    return await _build_cart(user)


@router.delete("/cart/{product_id}")
async def remove_from_cart(product_id: str, warehouse_id: Optional[str] = None, user=Depends(get_current_user)):
    match = {"product_id": product_id, **({"warehouse_id": warehouse_id} if warehouse_id else {})}
    await db.carts.update_one(
        {"user_id": user["id"]},
        {"$pull": {"items": match}}
    )
    return {"message": "Removed from cart"}


@router.delete("/cart")
async def clear_cart(user=Depends(get_current_user)):
    await db.carts.update_one({"user_id": user["id"]}, {"$set": {"items": []}})
    return {"message": "Cart cleared"}


# ==================== ORDERS ====================

def _price_cart_lines(cart, products_map, ind_prices_map, cart_discount_pct, payment_adjustment):
    """Per-item pricing shared by create_order and the cart quote (floor = min_price)."""
    cart_discount_amount = 0.0
    items = []
    subtotal = 0
    sum_floors = 0.0  # Σ min_price × qty — hard floor the order total can never go below
    used_individual_price_product_ids = []
    
    # Calculate price multiplier based on payment adjustment
    price_multiplier = 1 + (payment_adjustment / 100) if payment_adjustment != 0 else 1
    
    for cart_item in cart["items"]:
        product = products_map.get(line_key(cart_item)) or products_map.get(cart_item["product_id"])
        if product:
            original_price = product["price"]
            
            # Determine base price (individual_price > original) and track flag.
            # The payment-method adjustment (discount/surcharge) applies to the individual
            # price too — same as for regular items. For mixed payment price_multiplier=1
            # and the adjustment is applied per payment part below.
            ind_price = ind_prices_map.get(cart_item["product_id"])
            if ind_price is not None:
                base_price = round(ind_price * price_multiplier, 2)
                used_individual_price_product_ids.append(cart_item["product_id"])
            else:
                base_price = round(original_price * price_multiplier, 2)

            # Apply product promo discount on top of base price (tier-aware)
            promo_final, promo_amount, promo_active = compute_promo_discount(product, base_price, cart_item["quantity"])
            final_price = promo_final if promo_active else base_price

            # Cart-wide discount (evenly per item), stacks on top of everything
            price_before_cart_discount = final_price
            if cart_discount_pct > 0:
                final_price = round(final_price * (1 - cart_discount_pct / 100), 2)
                cart_discount_amount += round((price_before_cart_discount - final_price) * cart_item["quantity"], 2)

            # Floor price: never sell below product's min_price, whatever the discount
            floor = product.get("min_price")
            if floor is not None and floor >= 0 and final_price < floor:
                # recompute cart discount contribution against the clamped price
                if cart_discount_pct > 0 and price_before_cart_discount > floor:
                    cart_discount_amount -= round((price_before_cart_discount - final_price) * cart_item["quantity"], 2)
                    cart_discount_amount += round((price_before_cart_discount - floor) * cart_item["quantity"], 2)
                final_price = round(floor, 2)
            if floor is not None and floor >= 0:
                sum_floors += round(float(floor) * cart_item["quantity"], 2)
            
            item_data = {
                "product_id": cart_item["product_id"],
                "warehouse_id": cart_item.get("warehouse_id") or product.get("warehouse_id"),
                "warehouse_name": product.get("warehouse_name"),
                "delivery": product.get("delivery"),
                "name": product["name"],
                "article": product["article"],
                "manufacturer": product.get("manufacturer"),
                "price": final_price,
                "price_before_cart_discount": price_before_cart_discount,
                "cart_discount_percent": cart_discount_pct if cart_discount_pct > 0 else 0,
                "original_price": original_price,
                "base_price_before_promo": base_price,
                "promo_active": promo_active,
                "promo_amount": promo_amount,
                "promo_discount_type": product.get("discount_type") if promo_active else None,
                "promo_discount_value": product.get("discount_value") if promo_active else None,
                "promo_label": product.get("discount_label") if promo_active else None,
                "quantity": cart_item["quantity"],
                "image_url": product.get("image_url"),
                "warehouse": product.get("warehouse"),
                "delivery_days": product.get("delivery_days"),
                "has_individual_price": ind_price is not None
            }
            items.append(item_data)
            subtotal += final_price * cart_item["quantity"]
    return items, round(subtotal, 2), sum_floors, used_individual_price_product_ids, cart_discount_amount


async def _load_pricing_context(user, cart):
    product_ids = [item["product_id"] for item in cart["items"]]
    products = await db.products.find({"id": {"$in": product_ids}}, {"_id": 0}).to_list(1000)
    ind_prices = await db.individual_prices.find(
        live_price_query(user_id=user["id"], product_id={"$in": product_ids}), {"_id": 0}
    ).to_list(1000)
    cd = await db.cart_discount_requests.find_one({"user_id": user["id"], "status": "approved"}, {"_id": 0})
    from database import client_products_map
    products_map = await line_products(cart["items"], client_products_map(products, user), user)
    return products_map, {ip["product_id"]: ip["price"] for ip in ind_prices}, cd


def grouped_cart(cart_items):
    totals = defaultdict(int)
    for item in cart_items:
        totals[(item["product_id"], item.get("warehouse_id") or None)] += item["quantity"]
    return {"items": [{"product_id": pid, "warehouse_id": wh, "quantity": qty} for (pid, wh), qty in totals.items()]}


async def partner_base_lines(user, cart_items, payment_method="cash"):
    cart = grouped_cart(cart_items)
    products, negotiated, approved = await _load_pricing_context(user, cart)
    from routes.features import is_on
    config = await db.settings.find_one({"key": "payment_settings"}) or {}
    adjustment = (config.get("value") or {}).get(payment_method+"_adjustment", 0)
    discount = float((approved or {}).get("admin_percent") or 0) if is_on("cart_discounts", user) else 0
    if not is_on("price_requests", user):
        negotiated = {}
    lines = _price_cart_lines(cart, products, negotiated, discount, adjustment)[0]
    return [{**line, "price": base_unit(line, products[line["product_id"]], user.get("individual_discount") or 0)} for line in lines]


@router.get("/cart/quote")
async def cart_quote(payment_method: str = "cash", user=Depends(get_current_user)):
    """Goods total exactly as create_order would charge it for this payment method (before promo code / individual discount)."""
    cart = await db.carts.find_one({"user_id": user["id"]})
    if not cart or not cart.get("items"):
        return {"payment_method": payment_method, "goods_total": 0, "sum_floors": 0, "items": []}
    if (await db.partner_members.find_one({"_id": user["id"], "partner_enabled": True}, {"_id": 1})):
        p = await _compute_order_pricing(CartPreviewIn(payment_method=payment_method), user, cart)
        return {"payment_method":payment_method, "goods_total":p["goods_total"], "sum_floors":0,
                "items":[{k:i[k] for k in ("product_id","price","quantity")} for i in p["items"]]}
    ps = await db.settings.find_one({"key": "payment_settings"})
    adjustment = ((ps or {}).get("value", {}) or {}).get(f"{payment_method}_adjustment", 0) or 0
    products_map, ind_prices_map, cd = await _load_pricing_context(user, cart)
    cd_pct = float(cd.get("admin_percent") or 0) if cd else 0.0
    items, subtotal, sum_floors, _, _ = _price_cart_lines(cart, products_map, ind_prices_map, cd_pct, adjustment)
    return {
        "payment_method": payment_method,
        "goods_total": subtotal,
        "sum_floors": round(sum_floors, 2),
        "items": [{"product_id": i["product_id"], "price": i["price"], "quantity": i["quantity"]} for i in items],
    }


async def _compute_order_pricing(data, user, cart, private_context=None):
    """All order money math, shared by create_order and the cart preview (no side effects)."""
    # Only payment method discounts are used
    payment_settings = await db.settings.find_one({"key": "payment_settings"})
    payment_adjustments = payment_settings.get("value", {}) if payment_settings else {}
    payment_method = data.payment_method or "cash"
    if payment_method == "crypto" or any((p or {}).get("method") == "crypto" for p in (getattr(data, "payment_parts", None) or [])):
        raise HTTPException(status_code=400, detail="Способ оплаты недоступен")
    # Get payment adjustment (can be negative for discount or positive for surcharge)
    if getattr(data, 'payment_parts', None):
        payment_adjustment = 0  # mixed payment: no method surcharge/discount
    else:
        payment_adjustment = payment_adjustments.get(f"{payment_method}_adjustment", 0)
    
    product_ids = [item["product_id"] for item in cart["items"]]
    products = await db.products.find({"id": {"$in": product_ids}}, {"_id": 0}).to_list(len(product_ids))
    from database import client_products_map
    products_map = await line_products(cart["items"], client_products_map(products, user), user)
    
    # Fetch active individual prices for this user
    ind_prices = await db.individual_prices.find(
        live_price_query(user_id=user["id"], product_id={"$in": product_ids}),
        {"_id": 0}
    ).to_list(len(product_ids))
    ind_prices_map = {ip["product_id"]: ip["price"] for ip in ind_prices}
    from routes.features import is_on as _feature_on
    if not _feature_on("price_requests", user):
        ind_prices_map = {}
    
    # Active approved (unused) cart-wide discount — applies evenly per item, one-time
    active_cart_discount = await db.cart_discount_requests.find_one(
        {"user_id": user["id"], "status": "approved"}, {"_id": 0}
    )
    if not _feature_on("cart_discounts", user):
        active_cart_discount = None
    cart_discount_pct = float(active_cart_discount.get("admin_percent") or 0) if active_cart_discount else 0.0
    cart_discount_amount = 0.0
    
    items, subtotal, sum_floors, used_individual_price_product_ids, cart_discount_amount = _price_cart_lines(
        cart, products_map, ind_prices_map, cart_discount_pct, payment_adjustment)
    member = await get_member(user["id"])
    personal = bool(member.get("partner_enabled"))
    private_items = []
    if personal:
        inputs = (private_context or {}).get("lines") or cart["items"]
        private_items = private_lines(member, user, items, products_map, inputs)
        unit_map = {line["product_id"]: line["final_price"] for line in private_items}
        items = [safe_line(line, unit_map[line["product_id"]]) for line in items]
        subtotal = round(sum(line["price"] * line["quantity"] for line in items), 2)
    price_multiplier = 1 + (payment_adjustment / 100) if payment_adjustment != 0 else 1

    # Base goods subtotal. For a single method this already includes the per-item
    # payment adjustment (price_multiplier); for mixed payment the multiplier is 1
    # (base prices) and the adjustment is applied per payment part below.
    base_subtotal = round(subtotal, 2)

    # Delivery settings
    delivery_settings = await db.settings.find_one({"key": "delivery_settings"})
    delivery_vals = delivery_settings.get("value", {}) if delivery_settings else {}
    delivery_enabled = delivery_vals.get("delivery_enabled", True) and getattr(data, "delivery_method", "delivery") != "pickup"
    min_free = delivery_vals.get("min_free_delivery", 5000)
    delivery_price = delivery_vals.get("delivery_price", 500)
    # Individual delivery cost overrides site-wide price when set on the client
    _ind_delivery = user.get("delivery_cost")
    if _ind_delivery is not None and _ind_delivery != "":
        try:
            delivery_price = float(_ind_delivery)
        except (TypeError, ValueError):
            pass

    # ---- Payment intent ----
    is_deferral = (payment_method == "deferral")
    if is_deferral and not _feature_on("credit", user):
        raise HTTPException(status_code=400, detail="Отсрочка платежа сейчас недоступна")
    pay_with_balance = getattr(data, 'pay_with_balance', False) if hasattr(data, 'pay_with_balance') else False
    if is_deferral:
        pay_with_balance = False
    pay_later = bool(getattr(data, 'pay_later', False))
    paid_from_balance = 0

    parts = getattr(data, 'payment_parts', None)
    card_part = 0.0
    cash_part = 0.0
    is_mixed = False
    payment_parts_out = None
    balance_to_deduct = 0.0

    # Individual (account-wide) discount — applies with every payment method, floor-guarded
    individual_discount_pct = 0.0 if personal else float(user.get("individual_discount", 0) or 0)
    individual_discount_amount = 0.0

    # Cart-wide promo code (single-method payments only), respects the min_price floor
    promo_code_obj = None
    promo_code_amount = 0.0

    # Pay delivery with bonus points (1 point = 1 ₽)
    pay_delivery_with_points = bool(getattr(data, 'pay_delivery_with_points', False))
    delivery_points_used = 0
    cashback_used = 0.0

    if parts:
        # MIXED PAYMENT: amounts are in base-goods terms; each method's adjustment
        # (discount/surcharge) is applied to its own part.
        if is_deferral:
            raise HTTPException(status_code=400, detail="Отсрочка не поддерживает смешанную оплату")
        if getattr(data, 'promo_code', None):
            raise HTTPException(status_code=400, detail="Промокод недоступен при смешанной оплате")
        valid_methods = {"balance", "card", "cash"}
        norm = []
        for p in parts:
            m = p.get("method")
            try:
                a = round(float(p.get("amount", 0)), 2)
            except (TypeError, ValueError):
                a = 0
            if m in valid_methods and a > 0:
                norm.append([m, a])
        if len(norm) < 1 or len(norm) > 2:
            raise HTTPException(status_code=400, detail="Смешанная оплата: выберите 1–2 способа")
        if len({m for m, _ in norm}) != len(norm):
            raise HTTPException(status_code=400, detail="Способы оплаты не должны повторяться")
        base_sum = round(sum(a for _, a in norm), 2)
        if abs(base_sum - base_subtotal) > 1:
            raise HTTPException(status_code=400, detail=f"Сумма частей ({base_sum:.0f} ₽) должна равняться сумме товаров ({base_subtotal:.0f} ₽)")
        # Apply each method's adjustment to its part
        charged = []
        for m, a in norm:
            adj = payment_adjustments.get(f"{m}_adjustment", 0) or 0
            charged.append([m, round(a * (1 + adj / 100), 2)])
        goods_total = round(sum(c for _, c in charged), 2)
        # Never below the floor; the individual discount applies to every payment method
        target = max(goods_total, round(sum_floors, 2))
        if individual_discount_pct > 0:
            individual_discount_amount = min(round(target * individual_discount_pct / 100, 2), max(0.0, round(target - sum_floors, 2)))
            target = round(target - individual_discount_amount, 2)
        if goods_total > 0 and abs(target - goods_total) > 0.005:
            k = target / goods_total
            charged = [[m, round(a * k, 2)] for m, a in charged]
            charged[-1][1] = round(charged[-1][1] + target - sum(a for _, a in charged), 2)
            goods_total = target
        delivery_fee = delivery_price if (delivery_enabled and goods_total < min_free) else 0
        money_delivery = 0 if (pay_delivery_with_points and delivery_fee > 0) else delivery_fee
        total = round(goods_total + money_delivery, 2)
        # Allocate delivery fee to a non-balance part (so the balance deduction stays exact)
        if money_delivery:
            idx = next((i for i in range(len(charged) - 1, -1, -1) if charged[i][0] != "balance"), len(charged) - 1)
            charged[idx][1] = round(charged[idx][1] + money_delivery, 2)
        amounts = {m: a for m, a in charged}
        balance_to_deduct = amounts.get("balance", 0)
        card_part = amounts.get("card", 0)
        cash_part = amounts.get("cash", 0)
        payment_parts_out = [{"method": m, "amount": a} for m, a in charged]
        is_mixed = len(charged) == 2
        pay_with_balance = False
        ozon_base = goods_total
    else:
        # SINGLE METHOD: base_subtotal already includes this method's adjustment
        goods_total = base_subtotal
        # Cart-wide promo code (stacks on top of promos/tiers/cart-discount), floor-guarded
        if getattr(data, 'promo_code', None):
            from routes.promo_codes import validate_promo_code
            code_doc, disc, err = await validate_promo_code(data.promo_code, user["id"], goods_total, user)
            if err:
                raise HTTPException(status_code=400, detail=err)
            disc = min(disc, max(0.0, round(goods_total - sum_floors, 2)))
            if disc > 0:
                promo_code_obj = code_doc
                promo_code_amount = round(disc, 2)
                goods_total = max(0.0, round(goods_total - promo_code_amount, 2))
        # Individual discount stacks on top of promos/tiers, ONLY for balance prepayment
        if individual_discount_pct > 0:
            individual_discount_amount = round(goods_total * individual_discount_pct / 100, 2)
            individual_discount_amount = min(individual_discount_amount, max(0.0, round(goods_total - sum_floors, 2)))
            goods_total = max(0.0, round(goods_total - individual_discount_amount, 2))
        delivery_fee = delivery_price if (delivery_enabled and goods_total < min_free) else 0
        money_delivery = 0 if (pay_delivery_with_points and delivery_fee > 0) else delivery_fee
        if float(getattr(data, 'use_cashback', 0) or 0) > 0:
            from routes.rewards import cashback_spend_limit
            cashback_used = await cashback_spend_limit(user, goods_total, float(data.use_cashback))
        total = round(goods_total - cashback_used + money_delivery, 2)
        ozon_base = round(goods_total - cashback_used, 2)
        if pay_with_balance:
            balance_to_deduct = total
        elif payment_method == "card":
            card_part = total
        elif payment_method == "cash":
            cash_part = total
    if private_items:
        # A mixed-payment surcharge is a payment fee and does not earn margin.
        private_items = finalize_lines(private_items, min(goods_total, subtotal), products_map)
        line_totals = defaultdict(int)
        for line in private_items:
            line_totals[line["product_id"]] += kopecks(line["total"])
        for item in items:
            total = rub(line_totals[item["product_id"]])
            item.update(total=total, price=round(total/item["quantity"],2))
    return {"private_items": private_items, "cashback_used": cashback_used, "base_subtotal": base_subtotal, "sum_floors": sum_floors, "active_cart_discount": active_cart_discount, "balance_to_deduct": balance_to_deduct, "card_part": card_part, "cart_discount_amount": cart_discount_amount, "cart_discount_pct": cart_discount_pct, "cash_part": cash_part, "delivery_fee": delivery_fee, "delivery_points_used": delivery_points_used, "goods_total": goods_total, "individual_discount_amount": individual_discount_amount, "individual_discount_pct": individual_discount_pct, "is_deferral": is_deferral, "is_mixed": is_mixed, "items": items, "ozon_base": ozon_base, "paid_from_balance": paid_from_balance, "pay_delivery_with_points": pay_delivery_with_points, "pay_later": pay_later, "pay_with_balance": pay_with_balance, "payment_adjustment": payment_adjustment, "payment_adjustments": payment_adjustments, "payment_method": payment_method, "payment_parts_out": payment_parts_out, "products_map": products_map, "promo_code_amount": promo_code_amount, "promo_code_obj": promo_code_obj, "subtotal": subtotal, "total": total, "used_individual_price_product_ids": used_individual_price_product_ids}


class CartPreviewIn(BaseModel):
    delivery_method: str = "delivery"
    payment_method: Optional[str] = "cash"
    pay_with_balance: Optional[bool] = False
    payment_parts: Optional[List[dict]] = None
    pay_delivery_with_points: Optional[bool] = False
    promo_code: Optional[str] = None
    use_cashback: Optional[float] = 0


@router.post("/cart/preview")
async def cart_preview(data: CartPreviewIn, user=Depends(get_current_user)):
    """Exact totals create_order would charge for the current cart and payment choice."""
    cart = await db.carts.find_one({"user_id": user["id"]})
    if not cart or not cart.get("items"):
        raise HTTPException(status_code=400, detail="Cart is empty")
    p = await _compute_order_pricing(data, user, cart)
    return {
        "goods_before_discounts": p["base_subtotal"],
        "promo_code": p["promo_code_obj"]["code"] if p["promo_code_obj"] else None,
        "promo_code_amount": p["promo_code_amount"],
        "individual_discount_percent": p["individual_discount_pct"] if p["individual_discount_amount"] > 0 else 0,
        "individual_discount_amount": p["individual_discount_amount"],
        "goods_total": p["goods_total"],
        "sum_floors": round(p["sum_floors"], 2),
        "delivery_fee": p["delivery_fee"],
        "delivery_paid_with_points": bool(p["pay_delivery_with_points"] and p["delivery_fee"] > 0),
        "total": p["total"],
        "cashback_used": p["cashback_used"],
        "payment_parts": p["payment_parts_out"],
        "items": [{"product_id": i["product_id"], "price": i["price"], "quantity": i["quantity"]} for i in p["items"]],
    }



async def _release_cart_stock(cart_items, reserved):
    for it, allocations in zip(cart_items, reserved):
        if allocations:
            await restore_stock(it["product_id"], allocations)


async def _reserve_cart_stock(cart_items, region: str) -> list:
    """Takes the goods off the shelves first: an order is never created (or charged) for goods that are gone."""
    strict = await stock_sync_enabled()
    reserved = []
    for it in cart_items:
        allocations = await allocate_stock(it["product_id"], it["quantity"], region, it.get("warehouse_id"))
        if allocations is None and strict:
            await _release_cart_stock(cart_items, reserved)
            raise HTTPException(status_code=400, detail="Товар только что закончился на складе. Обновите корзину и попробуйте снова.")
        reserved.append(allocations)
    return reserved


def private_order_data(user, context):
    return OrderCreate(full_name=context.get("full_name") or user.get("name") or "",
                       address=context.get("address") or "", phone=context.get("phone") or user.get("phone") or "",
                       comment=context.get("note") or "", promo_code=context.get("promo_code") or None,
                       payment_method=context.get("payment_method") or "cash", delivery_method=context.get("delivery_method") or "delivery")


def quote_summary(p, data):
    items = p["private_items"]
    def total(key):
        return rub(sum(kopecks(row[key]) for row in items))
    return {"items":items,"delivery_method":data.delivery_method,"delivery_cost":p["delivery_fee"],
            "goods_total":p["goods_total"],"total":p["total"],"gross_total":total("gross_total"),
            "promo_discount":p["promo_code_amount"],"base_total":total("base_total"),"markup_total":total("actual_markup"),
            "partner_income":total("partner_income"),"base_reward":total("base_reward"),"reward_system":items[0]["reward_system"]}


async def partner_quote_lines(user, cart_items, context):
    cart = grouped_cart(cart_items)
    await ensure_available(cart["items"])
    data = private_order_data(user, context)
    pricing = await _compute_order_pricing(data, user, cart, {**context, "lines":cart_items})
    require(pricing["private_items"], "Доступ закрыт", 403)
    return quote_summary(pricing, data)


async def place_partner_order(user, cart_items, private_context, idempotency_key):
    data = private_order_data(user, private_context)
    return await _submit_purchase(data, user, grouped_cart(cart_items), {**private_context,"lines":cart_items}, idempotency_key)


@router.post("/orders", response_model=OrderResponse)
async def create_order(data: OrderCreate, user=Depends(get_current_user)):
    return await _submit_purchase(data, user, None, None, data.request_id)


def _request_digest(body):
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",",":"), default=str).encode()).hexdigest()


async def recover_partner_order(user_id, request_id, raw_body):
    record = await db.purchase_requests.find_one({"_id":"private:"+user_id+":"+str(request_id)})
    if record:
        require(record.get("raw_digest")==_request_digest(raw_body),"Номер запроса уже использован",409)
        return await db.orders.find_one({"id":record["order_id"],"user_id":user_id},{"_id":0})


async def _submit_purchase(data, user, supplied_cart, context, key):
    uid = user["id"]
    fingerprint = hashlib.sha256(json.dumps([data.model_dump(),supplied_cart,
        {k:v for k,v in (context or {}).items() if not k.startswith("_")}],
        sort_keys=True, default=str).encode()).hexdigest()
    from pymongo.errors import DuplicateKeyError
    key_id = ("private:" if context else "store:")+uid+":"+str(key)

    async def replay(found):
        require(found["fingerprint"]==fingerprint, "Изменились параметры заказа",409)
        if found.get("state")=="failed":
            raise HTTPException(found["status_code"],found["detail"])
        if found.get("state")=="processing":
            raise HTTPException(409,"Этот заказ уже обрабатывается. Проверьте историю заказов.")
        order = await db.orders.find_one({"id":found["order_id"],"user_id":uid},{"_id":0})
        require(order,"Проверьте историю заказов",409)
        return order

    async def execute(order_id=None):
        cart = supplied_cart if supplied_cart is not None else await db.carts.find_one({"user_id":uid})
        return await _create_order(data, user, cart, context,
                                   clear_cart_after=supplied_cart is None, order_id=order_id)

    async def place():
        if key:
            found = await db.purchase_requests.find_one({"_id":key_id})
            if found:
                return await replay(found)
        order = await execute()
        if key:
            await db.purchase_requests.insert_one({"_id":key_id,"fingerprint":fingerprint,
                "raw_digest":_request_digest((context or {}).get("_raw_body")),"order_id":order["id"]})
        return order

    membership = bool(context or await db.partner_members.find_one({"_id":uid,"partner_enabled":True},{"_id":1}))
    if not key and not membership:
        return await execute()
    if key and not membership:
        topology = await client.admin.command("hello")
        if not topology.get("setName") and topology.get("msg")!="isdbgrid":
            # Standalone Mongo retains the store's existing workflow. The unique claim
            # precedes any stock or money movement. An interrupted purchase is never repeated.
            order_id = str(uuid.uuid4())
            try:
                await db.purchase_requests.insert_one({"_id":key_id,"state":"processing","fingerprint":fingerprint,
                    "order_id":order_id,"created_at":datetime.now(timezone.utc).isoformat()})
            except DuplicateKeyError:
                return await replay(await db.purchase_requests.find_one({"_id":key_id}))
            try:
                order = await execute(order_id)
            except HTTPException as error:
                await db.purchase_requests.update_one({"_id":key_id},{"$set":{
                    "state":"failed","status_code":error.status_code,"detail":error.detail}})
                raise
            await db.purchase_requests.update_one({"_id":key_id},{"$set":{"state":"complete"}})
            return order
    try:
        return await run_purchase(client, place)
    except DuplicateKeyError:
        found = await db.purchase_requests.find_one({"_id":key_id}) if key else None
        if not found:
            raise
        return await replay(found)


async def _create_order(data, user, cart, private_context=None, clear_cart_after=True, order_id=None):
    if not cart or not cart.get("items"):
        raise HTTPException(status_code=400, detail="Cart is empty")
    if manager_order.get():
        for it in cart["items"]:
            product=await db.products.find_one({"id":it["product_id"]},{"stock":1,"name":1})
            require(product,"Товар не найден",404)
            require((product.get("stock") or 0)>=it["quantity"],"Недостаточно товара на складе",400)
    await ensure_available(cart["items"])
    reserved = await _reserve_cart_stock(cart["items"], user.get("region", "") or "")
    try:

        # Block new orders if user has overdue deferral debt
        if await has_overdue_deferral(user["id"]):
            raise HTTPException(status_code=403, detail="Есть просроченный долг по отсрочке. Погасите задолженность, чтобы оформлять новые заказы.")
    
        vehicle_id = None
        from routes.features import is_on as _f_on, fsettings as _f_settings
        vehicle_mode = _f_settings("garage")["checkout_mode"] if _f_on("garage", user) else "off"
        if data.vehicle_id and vehicle_mode != "off":
            from routes.garage import own_vehicle
            vehicle_id = (await own_vehicle(user["id"], data.vehicle_id))["id"]
        elif vehicle_mode == "required" and not private_context and not manager_order.get() \
                and await db.garage_vehicles.count_documents({"user_id": user["id"], "deleted_at": None}) > 0:
            raise HTTPException(status_code=400, detail="Укажите, для какой техники из гаража эта покупка")
        pricing = await _compute_order_pricing(data, user, cart, private_context)
        if pricing["private_items"]:
            from purchase_transaction import current_session
            require(current_session() is not None,"Обновились условия оформления. Обновите корзину.",409)
        if private_context:
            require(pricing["private_items"], "Доступ закрыт", 403)
            expected = private_context.get("_expected_quote")
            if expected is not None:
                actual = quote_summary(pricing,data)
                require(all(expected.get(k)==v for k,v in actual.items()), "Расчёт заказа изменился. Проверьте новую цену.", 409)
            if private_context.get("expected_total") is not None:
                require(kopecks(private_context["expected_total"])==kopecks(pricing["total"]), "Изменилась цена заказа", 409)
        active_cart_discount = pricing["active_cart_discount"]
        balance_to_deduct = pricing["balance_to_deduct"]
        card_part = pricing["card_part"]
        cart_discount_amount = pricing["cart_discount_amount"]
        cart_discount_pct = pricing["cart_discount_pct"]
        cash_part = pricing["cash_part"]
        delivery_fee = pricing["delivery_fee"]
        delivery_points_used = pricing["delivery_points_used"]
        goods_total = pricing["goods_total"]
        individual_discount_amount = pricing["individual_discount_amount"]
        individual_discount_pct = pricing["individual_discount_pct"]
        is_deferral = pricing["is_deferral"]
        is_mixed = pricing["is_mixed"]
        items = pricing["items"]
        ozon_base = pricing["ozon_base"]
        paid_from_balance = pricing["paid_from_balance"]
        pay_delivery_with_points = pricing["pay_delivery_with_points"]
        pay_later = pricing["pay_later"]
        pay_with_balance = pricing["pay_with_balance"]
        payment_adjustment = pricing["payment_adjustment"]
        payment_adjustments = pricing["payment_adjustments"]
        payment_method = pricing["payment_method"]
        payment_parts_out = pricing["payment_parts_out"]
        products_map = pricing["products_map"]
        promo_code_amount = pricing["promo_code_amount"]
        promo_code_obj = pricing["promo_code_obj"]
        subtotal = pricing["subtotal"]
        total = pricing["total"]
        used_individual_price_product_ids = pricing["used_individual_price_product_ids"]

        # Deduct bonus points for delivery if requested
        if pay_delivery_with_points and delivery_fee > 0:
            from routes.bonus import spend_bonus_points
            need = int(round(delivery_fee))
            ok = await spend_bonus_points(user["id"], need)
            if not ok:
                raise HTTPException(status_code=400, detail=f"Недостаточно баллов для оплаты доставки ({need} баллов)")
            delivery_points_used = need

        # Reward in the client's chosen system (points / Ozon certificate / cashback); accrued on fulfillment
        from routes.rewards import compute_order_reward
        cashback_used = pricing["cashback_used"]
        if pricing["private_items"]:
            reward = {"system":None, "amount":0, "rates":{}, "scale":1, "round_to":1}
        else:
            reward = await compute_order_reward(user, items, ozon_base, promo_code_obj["code"] if promo_code_obj else None)
        reward_system = reward["system"]
        reward_points = reward["amount"] if reward_system == "points" else 0

        # Deferred card: order is placed now, payment due within an admin-defined window
        payment_due_date = None
        if pay_later and not is_deferral and not pay_with_balance and not is_mixed and payment_method == "card":
            try:
                window_hours = int(payment_adjustments.get("deferred_payment_hours", 24) or 24)
            except (TypeError, ValueError):
                window_hours = 24
            payment_due_date = (datetime.now(timezone.utc) + timedelta(hours=window_hours)).isoformat()

        # Deferred payment (отсрочка): validate approved credit limit & availability
        deferral_due_date = None
        deferral_term = 0
        if is_deferral:
            from database import effective_credit
            ucred = await effective_credit(user["id"])
            if not ucred or ucred.get("credit_status") != "approved" or (ucred.get("credit_limit", 0) or 0) <= 0:
                raise HTTPException(status_code=400, detail="Отсрочка недоступна. Запросите кредитный лимит у администрации.")
            unpaid = await db.deferrals.find({"user_id": user["id"], "status": "unpaid"}, {"_id": 0, "amount": 1}).to_list(1000)
            debt = sum(d.get("amount", 0) for d in unpaid)
            available = (ucred.get("credit_limit", 0) or 0) - debt
            if total > available:
                raise HTTPException(status_code=400, detail=f"Превышен лимит отсрочки. Доступно: {available:.0f} ₽, сумма заказа: {total:.0f} ₽")
            deferral_term = int(ucred.get("credit_term_days", 30) or 30)
            deferral_due_date = (datetime.now(timezone.utc) + timedelta(days=deferral_term)).isoformat()

        # Deduct balance if needed (full or partial)
        if balance_to_deduct > 0:
            charged = await db.users.update_one({"id": user["id"], "balance": {"$gte": balance_to_deduct}}, {"$inc": {"balance": -balance_to_deduct}})
            if charged.modified_count == 0:
                user_data = await db.users.find_one({"id": user["id"]}, {"_id": 0, "balance": 1})
                user_balance = user_data.get("balance", 0) if user_data else 0
                raise HTTPException(status_code=400, detail=f"Недостаточно средств на балансе. Баланс: {user_balance}₽, требуется: {balance_to_deduct}₽")
            paid_from_balance = balance_to_deduct
            balance_transaction = {
                "id": str(uuid.uuid4()),
                "user_id": user["id"],
                "type": "payment",
                "amount": -balance_to_deduct,
                "method": "balance",
                "status": "completed",
                "created_at": datetime.now(timezone.utc).isoformat(),
                "description": "Оплата заказа"
            }
            await db.balance_transactions.insert_one(balance_transaction)

        # Card payment flow init
        has_card = card_part > 0
        card_status = None
        card_requisites = None
        if has_card:
            card_status = "awaiting_requisites"

        # Effective order payment_method label
        if is_mixed:
            order_payment_method = "mixed"
        elif pay_with_balance or (balance_to_deduct >= total and total > 0):
            order_payment_method = "balance"
        else:
            order_payment_method = payment_method

        # Compute payment_status
        if is_deferral:
            order_payment_status = "deferred"
        elif has_card:
            order_payment_status = "awaiting_confirmation"
        elif cash_part > 0:
            order_payment_status = "unpaid"
        elif paid_from_balance >= total and total > 0:
            order_payment_status = "paid"
        else:
            order_payment_status = "unpaid"

        order_id = order_id or str(uuid.uuid4())
        if cashback_used > 0:
            res = await db.users.update_one({"id": user["id"], "cashback_balance": {"$gte": cashback_used}}, {"$inc": {"cashback_balance": -cashback_used}})
            if not res.modified_count:
                raise HTTPException(status_code=400, detail="Недостаточно кэшбэка на счёте")
            await db.cashback_transactions.insert_one({
                "id": str(uuid.uuid4()), "user_id": user["id"], "amount": -cashback_used, "type": "payment",
                "description": f"Оплата заказа #{order_id[:8]}", "order_id": order_id,
                "created_at": datetime.now(timezone.utc).isoformat(),
            })
        order = {
            "id": order_id,
            "user_id": user["id"],
            "items": items,
            "total": total,
            "subtotal": round(subtotal, 2),
            "delivery_fee": delivery_fee,
            "delivery_method": data.delivery_method,
            "payment_adjustment": payment_adjustment,
            "individual_discount_percent": individual_discount_pct if individual_discount_amount > 0 else 0,
            "individual_discount_amount": individual_discount_amount,
            "cart_discount_percent": cart_discount_pct if cart_discount_pct > 0 else 0,
            "cart_discount_amount": round(cart_discount_amount, 2),
            "promo_code": promo_code_obj["code"] if promo_code_obj else None,
            "promo_code_amount": round(promo_code_amount, 2),
            "delivery_paid_with_points": bool(delivery_points_used > 0),
            "delivery_points_used": delivery_points_used,
            "status": "pending",
            "full_name": (user.get("name") or "") if private_context else data.full_name,
            "address": "" if private_context else data.address,
            "phone": "" if private_context else data.phone,
            "comment": None if private_context else data.comment,
            "payment_method": order_payment_method,
            "paid_from_balance": paid_from_balance,
            "is_deferral": is_deferral,
            "deferral_due_date": deferral_due_date,
            "payment_due_date": payment_due_date,
            "payment_status": order_payment_status,
            "card_status": card_status,
            "card_requisites": card_requisites,
            "card_receipt_url": None,
            "card_amount": round(card_part, 2) if has_card else None,
            "payment_parts": payment_parts_out,
            "ozon_certificate": 0,
            "ozon_certificate_issued": False,
            "reward_system": reward_system,
            "reward_expected": reward["amount"],
            "reward_rates": reward["rates"],
            "reward_scale": reward["scale"],
            "reward_round_to": reward["round_to"],
            "cashback_used": cashback_used,
            "reward_points": int(reward_points),
            "region": user.get("region", "") or "",
            "manager_id": None if private_context else user.get("manager_id"),
            "partner_order": bool(private_context),
            "vehicle_id": vehicle_id,
            "manager_commission_percent": None if private_context else await manager_commission_percent(user.get("manager_id")),
            "created_at": datetime.now(timezone.utc).isoformat()
        }
    
        # Link balance transaction to order
        if paid_from_balance > 0:
            await db.balance_transactions.update_one(
                {"id": balance_transaction["id"]},
                {"$set": {"order_id": order_id}}
            )
    
        await db.orders.insert_one(order)
        if pricing["private_items"]:
            context = private_context or {}
            await save_snapshot(order_id, user["id"], pricing["private_items"],
                client_id=context.get("client_id") or "", vehicle_id=context.get("vehicle_id") or "",
                delivery_cost=delivery_fee, delivery_method=data.delivery_method,
                promo_code=order.get("promo_code"), payment_method=order_payment_method,
                shipping={k:context.get(k,"") for k in ("full_name","address","phone","note")} if private_context else {})
    except BaseException:
        await _release_cart_stock(cart["items"], reserved)
        raise

    # Consume the one-time cart-wide discount (used up by this order)
    if cart_discount_pct > 0 and active_cart_discount:
        await db.cart_discount_requests.update_one(
            {"id": active_cart_discount["id"]},
            {"$set": {"status": "used", "used_at": datetime.now(timezone.utc).isoformat(), "order_id": order["id"]}}
        )

    # Count promo code usage
    if promo_code_obj:
        await db.promo_codes.update_one({"id": promo_code_obj["id"]}, {"$inc": {"used_count": 1}})

    # Decrement promo limited stock for items that used an active promo
    for it in items:
        if it.get("promo_active"):
            prod = products_map.get(it["product_id"])
            if prod and (prod.get("promo_allocated_stock") or 0) > 0:
                await db.products.update_one(
                    {"id": it["product_id"]},
                    {"$inc": {"promo_remaining_stock": -it["quantity"]}}
                )

    # Individual (requested) prices are one-time: deactivate those consumed by this order
    if used_individual_price_product_ids:
        await db.individual_prices.update_many(
            {"user_id": user["id"], "product_id": {"$in": used_individual_price_product_ids}, "active": True},
            {"$set": {"active": False, "used_in_order_id": order_id}},
        )

    # Record deferral debt entry
    if is_deferral:
        await db.deferrals.insert_one({
            "id": str(uuid.uuid4()),
            "user_id": user["id"],
            "order_id": order_id,
            "amount": total,
            "status": "unpaid",
            "term_days": deferral_term,
            "due_date": deferral_due_date,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "paid_at": None,
        })
        await notify_admin("deferral", "Заказ в отсрочку", f"Заказ #{order_id[:8]} оформлен в отсрочку на {total:.0f} ₽ (оплата до {(deferral_due_date or '')[:10]})", "/admin/credit")

    await create_admin_activity(user["id"], user.get("name", ""), "order", f"Новый заказ #{order_id[:8]} на {total} ₽")
    await create_notification(user["id"], "order", "Заказ оформлен", f"Ваш заказ #{order_id[:8]} принят в обработку", "/orders")
    await notify_admin("new_order", "Новый заказ", f"Заказ #{order_id[:8]} от {user.get('name', user.get('email', ''))} на {total:.2f} ₽", "/admin/orders")
    
    # Send Telegram notification about new order
    await after_purchase(send_telegram_order_notification, order, user)
    
    # Price map for COGS/profit report (revenue per product line)
    order_price_map = {line_key(it): it.get("price", 0) for it in items}
    order_region = user.get("region", "") or ""
    order_allocations = []  # [{product_id, allocations:[{warehouse_id, quantity}]}]
    for cart_item, allocations in zip(cart["items"], reserved):
        prod = await db.products.find_one(
            {"id": cart_item["product_id"]},
            {"_id": 0, "name": 1, "article": 1, "stock": 1, "purchase_price": 1}
        )
        if not prod:
            continue
        stock_before = (prod.get("stock", 0) or 0) + (cart_item["quantity"] if allocations is not None else 0)
        if allocations is not None:
            order_allocations.append({"product_id": cart_item["product_id"], "allocations": allocations})
            unit_cost = (products_map.get(line_key(cart_item)) or prod).get("purchase_price", 0) or 0
            unit_price = order_price_map.get(line_key(cart_item), 0) or 0
            stock_after = stock_before - cart_item["quantity"]
            await db.stock_movements.insert_one({
                "id": str(uuid.uuid4()),
                "product_id": cart_item["product_id"],
                "product_name": prod.get("name", ""),
                "product_article": prod.get("article", ""),
                "type": "sale",
                "quantity": cart_item["quantity"],
                "unit_cost": unit_cost,
                "total_cost": round(cart_item["quantity"] * unit_cost, 2),
                "unit_price": unit_price,
                "line_revenue": round(cart_item["quantity"] * unit_price, 2),
                "supplier": "",
                "reason": "",
                "comment": f"Заказ #{order_id[:8]}",
                "order_id": order_id,
                "warehouse_allocations": allocations,
                "stock_before": stock_before,
                "stock_after": stock_after,
                "created_at": datetime.now(timezone.utc).isoformat(),
                "created_by": user.get("name", user.get("email", "")),
            })
    if order_allocations:
        await db.orders.update_one({"id": order_id}, {"$set": {"stock_allocations": order_allocations}})
    
    if clear_cart_after:
        await db.carts.update_one({"user_id": user["id"]}, {"$set": {"items": []}})
    
    return order


# ==================== MANUAL CARD PAYMENT FLOW ====================

class CardRequisitesIn(BaseModel):
    card_number: Optional[str] = ""
    recipient_name: Optional[str] = ""
    bank: Optional[str] = ""
    comment: Optional[str] = ""
    qr_url: Optional[str] = ""


class CardReceiptIn(BaseModel):
    receipt_url: str


@router.post("/orders/{order_id}/card/issue-requisites")
async def issue_card_requisites(order_id: str, data: CardRequisitesIn, user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    order = await db.orders.find_one({"id": order_id}, {"_id": 0, "card_status": 1, "user_id": 1})
    if not order:
        raise HTTPException(status_code=404, detail="Заказ не найден")
    if not order.get("card_status"):
        raise HTTPException(status_code=400, detail="Заказ не оплачивается картой")
    requisites = {
        "card_number": data.card_number or "",
        "recipient_name": data.recipient_name or "",
        "bank": data.bank or "",
        "comment": data.comment or "",
        "qr_url": data.qr_url or "",
    }
    await db.orders.update_one({"id": order_id}, {"$set": {"card_requisites": requisites, "card_status": "awaiting_payment"}})
    await create_notification(order["user_id"], "order", "Реквизиты для оплаты выданы", f"По заказу #{order_id[:8]} выданы реквизиты для оплаты картой", "/orders")
    return {"success": True}


@router.post("/orders/{order_id}/card/upload-receipt")
async def upload_card_receipt(order_id: str, data: CardReceiptIn, user=Depends(get_current_user)):
    order = await db.orders.find_one({"id": order_id}, {"_id": 0, "user_id": 1, "card_status": 1})
    if not order or order.get("user_id") != user["id"]:
        raise HTTPException(status_code=404, detail="Заказ не найден")
    if order.get("card_status") not in ("awaiting_payment", "receipt_uploaded"):
        raise HTTPException(status_code=400, detail="Сейчас нельзя загрузить чек по этому заказу")
    await db.orders.update_one({"id": order_id}, {"$set": {"card_receipt_url": data.receipt_url, "card_status": "receipt_uploaded", "payment_due_date": None}})
    await notify_admin("card_payment", "Чек об оплате загружен", f"По заказу #{order_id[:8]} клиент загрузил чек — подтвердите оплату", "/admin/orders")
    return {"success": True}


@router.post("/orders/{order_id}/card/confirm")
async def confirm_card_payment(order_id: str, user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    order = await db.orders.find_one({"id": order_id}, {"_id": 0, "card_status": 1, "user_id": 1})
    if not order:
        raise HTTPException(status_code=404, detail="Заказ не найден")
    if not order.get("card_status"):
        raise HTTPException(status_code=400, detail="Заказ не оплачивается картой")
    await db.orders.update_one({"id": order_id}, {"$set": {"card_status": "confirmed", "payment_status": "paid"}})
    await create_notification(order["user_id"], "order", "Оплата подтверждена", f"Оплата по заказу #{order_id[:8]} подтверждена администрацией", "/orders")
    return {"success": True}



@router.get("/orders/check-expired")
async def check_expired_orders(user=Depends(get_current_user)):
    """Check and cancel orders with expired confirmation time"""
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    now = datetime.now(timezone.utc).isoformat()
    
    # Find orders awaiting confirmation with expired time
    expired_orders = await db.orders.find({
        "awaiting_confirmation": True,
        "changes_expire_at": {"$lt": now}
    }, {"_id": 0}).to_list(100)
    
    cancelled_count = 0
    for order in expired_orders:
        claimed = await db.orders.update_one(
            {"id": order["id"], "awaiting_confirmation": True, "status": {"$ne": "cancelled"}},
            {"$set": {
                "status": "cancelled",
                "awaiting_confirmation": False,
                "cancelled_by": "system",
                "cancelled_reason": "Изменения не подтверждены в течение 24 часов",
                "cancelled_at": now
            }}
        )
        if claimed.modified_count == 0:
            continue
        await _restore_order_stock(order)
        await refund_cancelled_order(order)
        await sync_deferral_debt({**order, "status": "cancelled"})
        
        # Notify user
        await create_notification(
            order["user_id"], 
            "order",
            f"Заказ #{order['id'][:8]} отменён",
            "Заказ отменён автоматически: изменения не были подтверждены в течение 24 часов",
            "/orders"
        )
        
        cancelled_count += 1
    
    return {"cancelled_count": cancelled_count}


@router.get("/orders", response_model=List[OrderResponse])
async def get_orders(user=Depends(get_current_user)):
    orders = await db.orders.find({"user_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return orders


@router.get("/orders/stats")
async def get_user_order_stats(user=Depends(get_current_user)):
    """Get extended order statistics for current user.
    Clients see only the CURRENT calendar month; admins see all-time (unchanged)."""
    orders = await db.orders.find({"user_id": user["id"]}, {"_id": 0}).to_list(1000)

    # Clients: restrict stats to the current calendar month
    if user.get("role") != "admin":
        current_month = datetime.now(timezone.utc).strftime("%Y-%m")
        orders = [o for o in orders if (o.get("created_at") or "")[:7] == current_month]
    
    if not orders:
        return {
            "total_orders": 0, "total_spent": 0, "avg_order_value": 0, "total_items": 0,
            "by_status": {}, "by_month": [], "delivered_total": 0, "pending_total": 0,
            "first_order_date": None, "last_order_date": None, "favorite_products": [], "total_products_types": 0
        }
    
    total_orders = len(orders)
    total_spent = sum(o.get("total", 0) for o in orders)
    total_items = sum(sum(item.get("quantity", 0) for item in o.get("items", [])) for o in orders)
    avg_order_value = total_spent / total_orders if total_orders > 0 else 0
    
    delivered_total = sum(o.get("total", 0) for o in orders if o.get("status") == "completed")
    pending_total = sum(o.get("total", 0) for o in orders if o.get("status") in ["pending", "processing"])
    
    by_status = {}
    for o in orders:
        status = o.get("status", "pending")
        by_status[status] = by_status.get(status, 0) + 1
    
    by_month_dict = defaultdict(lambda: {"orders": 0, "total": 0})
    for o in orders:
        created_at = o.get("created_at", "")
        if created_at:
            month_key = created_at[:7]
            by_month_dict[month_key]["orders"] += 1
            by_month_dict[month_key]["total"] += o.get("total", 0)
    
    by_month = sorted([{"month": k, **v} for k, v in by_month_dict.items()], key=lambda x: x["month"], reverse=True)[:12]
    by_month.reverse()
    
    order_dates = [o.get("created_at") for o in orders if o.get("created_at")]
    first_order_date = min(order_dates) if order_dates else None
    last_order_date = max(order_dates) if order_dates else None
    
    product_count = defaultdict(lambda: {"name": "", "article": "", "count": 0, "total_spent": 0})
    unique_products = set()
    for o in orders:
        for item in o.get("items", []):
            pid = item.get("product_id") or item.get("article", "")
            unique_products.add(pid)
            product_count[pid]["name"] = item.get("name", "")
            product_count[pid]["article"] = item.get("article", "")
            product_count[pid]["count"] += item.get("quantity", 1)
            product_count[pid]["total_spent"] += item.get("price", 0) * item.get("quantity", 1)
    
    favorite_products = sorted(
        [{"product_id": k, **v} for k, v in product_count.items()],
        key=lambda x: x["count"], reverse=True
    )[:5]
    
    return {
        "total_orders": total_orders, "total_spent": round(total_spent, 2),
        "avg_order_value": round(avg_order_value, 2), "total_items": total_items,
        "by_status": by_status, "by_month": by_month,
        "delivered_total": round(delivered_total, 2), "pending_total": round(pending_total, 2),
        "first_order_date": first_order_date, "last_order_date": last_order_date,
        "favorite_products": favorite_products, "total_products_types": len(unique_products)
    }


@router.get("/admin/dashboard")
async def get_admin_dashboard(user=Depends(get_current_user)):
    """Aggregated key metrics for the admin overview dashboard."""
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")

    now = datetime.now(timezone.utc)
    today_str = now.strftime("%Y-%m-%d")

    # Pull recent orders (last 60 days) for charts/top products
    cutoff_60 = (now - timedelta(days=60)).isoformat()
    recent = await db.orders.find(
        {"created_at": {"$gte": cutoff_60}}, {"_id": 0}
    ).to_list(5000)

    def is_revenue(o):
        return o.get("status") not in ("cancelled",)

    # Revenue per day, last 14 days
    days = [(now - timedelta(days=i)).strftime("%Y-%m-%d") for i in range(13, -1, -1)]
    rev_map = {d: {"date": d, "revenue": 0, "orders": 0} for d in days}
    for o in recent:
        d = (o.get("created_at") or "")[:10]
        if d in rev_map and is_revenue(o):
            rev_map[d]["revenue"] += o.get("total", 0)
            rev_map[d]["orders"] += 1
    revenue_by_day = [rev_map[d] for d in days]

    today = {"revenue": round(rev_map.get(today_str, {}).get("revenue", 0), 2),
             "orders": rev_map.get(today_str, {}).get("orders", 0)}

    # Top products (last 30 days by quantity)
    cutoff_30 = (now - timedelta(days=30)).isoformat()
    prod = {}
    for o in recent:
        if (o.get("created_at") or "") < cutoff_30 or not is_revenue(o):
            continue
        for item in o.get("items", []):
            pid = item.get("product_id") or item.get("article", "")
            if pid not in prod:
                prod[pid] = {"name": item.get("name", ""), "article": item.get("article", ""), "qty": 0, "revenue": 0}
            prod[pid]["qty"] += item.get("quantity", 1)
            prod[pid]["revenue"] += item.get("price", 0) * item.get("quantity", 1)
    top_products = sorted(prod.values(), key=lambda x: x["qty"], reverse=True)[:6]
    for p in top_products:
        p["revenue"] = round(p["revenue"], 2)

    # Low stock products (<= threshold)
    threshold = await default_min_stock()
    low_docs = await db.products.find(
        low_stock_query(threshold), {"_id": 0, "id": 1, "name": 1, "article": 1, "stock": 1}
    ).sort("stock", 1).limit(12).to_list(12)
    low_stock = [{"id": d.get("id"), "name": d.get("name", ""), "article": d.get("article", ""), "stock": d.get("stock", 0)} for d in low_docs]

    # Orders awaiting payment (card pending)
    awaiting_docs = await db.orders.find(
        {"payment_status": {"$in": ["awaiting_payment", "awaiting_confirmation"]},
         "status": {"$nin": ["cancelled", "completed", "delivered"]}},
        {"_id": 0, "id": 1, "total": 1, "payment_method": 1, "payment_status": 1,
         "created_at": 1, "full_name": 1, "payment_due_date": 1, "card_receipt_url": 1}
    ).sort("created_at", -1).limit(15).to_list(15)

    # Totals
    total_orders = await db.orders.count_documents({})
    pending_processing = await db.orders.count_documents({"status": {"$in": ["pending", "processing"]}})
    awaiting_count = await db.orders.count_documents(
        {"payment_status": {"$in": ["awaiting_payment", "awaiting_confirmation"]},
         "status": {"$nin": ["cancelled", "completed", "delivered"]}})
    revenue_30 = sum(o.get("total", 0) for o in recent if is_revenue(o) and (o.get("created_at") or "") >= cutoff_30)

    # All-time revenue + average order value (exclude cancelled) + total customers
    rev_agg = await db.orders.aggregate([
        {"$match": {"status": {"$ne": "cancelled"}}},
        {"$group": {"_id": None, "revenue": {"$sum": "$total"}, "count": {"$sum": 1}}}
    ]).to_list(1)
    total_revenue = round(rev_agg[0]["revenue"], 2) if rev_agg else 0
    revenue_order_count = rev_agg[0]["count"] if rev_agg else 0
    avg_order_value = round(total_revenue / revenue_order_count, 2) if revenue_order_count else 0
    total_customers = await db.users.count_documents({"role": {"$ne": "admin"}})

    return {
        "today": today,
        "revenue_by_day": revenue_by_day,
        "totals": {
            "orders_total": total_orders,
            "revenue_30d": round(revenue_30, 2),
            "total_revenue": total_revenue,
            "avg_order_value": avg_order_value,
            "total_customers": total_customers,
            "pending_processing": pending_processing,
            "awaiting_payment": awaiting_count,
        },
        "top_products": top_products,
        "low_stock": low_stock,
        "awaiting_payment_orders": awaiting_docs,
        "low_stock_threshold": threshold,
    }



@router.get("/orders/{order_id}", response_model=OrderResponse)
async def get_order(order_id: str, user=Depends(get_current_user)):
    order = await db.orders.find_one({"id": order_id, "user_id": user["id"]}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    return order


@router.post("/orders/{order_id}/accept-changes")
async def accept_order_changes(order_id: str, user=Depends(get_current_user)):
    """Customer accepts changes made by admin with payment handling"""
    order = await db.orders.find_one({"id": order_id, "user_id": user["id"]}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    
    if not order.get("awaiting_confirmation"):
        raise HTTPException(status_code=400, detail="No pending changes")
    
    payment_method = order.get("payment_method", "cash")
    current_total = order.get("total", 0)
    previous_total = order.get("previous_total", current_total)
    price_difference = current_total - previous_total
    
    response_data = {
        "message": "Changes accepted",
        "action": "none",
        "amount": 0
    }
    
    if price_difference > 0 and payment_method != "cash":
        # Surcharge needed — return amount, let client choose payment method
        current_user = await db.users.find_one({"id": user["id"]}, {"_id": 0, "balance": 1})
        user_balance = current_user.get("balance", 0) if current_user else 0
        
        await db.orders.update_one(
            {"id": order_id},
            {"$set": {
                "awaiting_additional_payment": True,
                "additional_payment_amount": price_difference
            }}
        )
        response_data["action"] = "payment_required"
        response_data["amount"] = price_difference
        response_data["user_balance"] = user_balance
        return response_data
    
    if price_difference < 0 and payment_method != "cash":
        # Refund to balance
        refund_amount = abs(price_difference)
        await db.users.update_one(
            {"id": user["id"]},
            {"$inc": {"balance": refund_amount}}
        )
        await db.orders.update_one(
            {"id": order_id},
            {"$set": {
                "awaiting_confirmation": False,
                "has_changes": False,
                "changes_accepted": True,
                "changes_accepted_at": datetime.now(timezone.utc).isoformat(),
                "refund_amount": refund_amount,
                "refund_to_balance": True
            }}
        )
        await create_notification(user["id"], "balance", "Возврат средств", 
            f"На ваш баланс начислено {refund_amount:.2f} ₽ (переплата по заказу #{order_id[:8]})", "/orders")
        response_data["action"] = "refund_to_balance"
        response_data["amount"] = refund_amount
    else:
        # No difference or cash — just accept
        await db.orders.update_one(
            {"id": order_id},
            {"$set": {
                "awaiting_confirmation": False,
                "has_changes": False,
                "changes_accepted": True,
                "changes_accepted_at": datetime.now(timezone.utc).isoformat()
            }}
        )
    
    await create_notification(user["id"], "order", "Изменения приняты", f"Вы приняли изменения в заказе #{order_id[:8]}", "/orders")
    await notify_admin("order_accepted", "Изменения приняты", f"Клиент {user.get('name', '')} принял изменения в заказе #{order_id[:8]}", "/admin/orders")
    return response_data


@router.get("/user/balance")
async def get_user_balance(user=Depends(get_current_user)):
    """Get current user balance"""
    current_user = await db.users.find_one({"id": user["id"]}, {"_id": 0, "balance": 1})
    return {"balance": current_user.get("balance", 0) if current_user else 0}


@router.post("/orders/{order_id}/pay-additional")
async def pay_additional_amount(order_id: str, payment_data: dict, user=Depends(get_current_user)):
    """Pay additional amount after admin increased order price"""
    order = await db.orders.find_one({"id": order_id, "user_id": user["id"]}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    
    if not order.get("awaiting_additional_payment"):
        raise HTTPException(status_code=400, detail="No additional payment required")
    
    additional_amount = order.get("additional_payment_amount", 0)
    payment_method = payment_data.get("payment_method", order.get("additional_payment_method"))
    
    # Handle different payment methods
    if payment_method == "balance":
        # Atomically claim the pending surcharge before touching the balance, so a repeated
        # or concurrent call for the same order cannot deduct the amount twice (B19).
        claimed = await db.orders.find_one_and_update(
            {"id": order_id, "user_id": user["id"], "awaiting_additional_payment": True},
            {"$set": {"awaiting_additional_payment": False}},
        )
        if not claimed:
            raise HTTPException(status_code=400, detail="No additional payment required")
        additional_amount = claimed.get("additional_payment_amount", 0)

        charged = await db.users.update_one(
            {"id": user["id"], "balance": {"$gte": additional_amount}},
            {"$inc": {"balance": -additional_amount}}
        )
        if charged.modified_count == 0:
            # Could not charge: release the claim so the customer can retry or pick another method.
            await db.orders.update_one({"id": order_id}, {"$set": {"awaiting_additional_payment": True}})
            raise HTTPException(status_code=400, detail="Недостаточно средств на балансе")

        await db.balance_transactions.insert_one({
            "id": str(uuid.uuid4()),
            "user_id": user["id"],
            "type": "payment",
            "amount": -additional_amount,
            "method": "balance",
            "status": "completed",
            "order_id": order_id,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "description": f"Доплата по заказу #{order_id[:8]}",
        })

        await db.orders.update_one(
            {"id": order_id},
            {"$set": {
                "awaiting_confirmation": False,
                "has_changes": False,
                "changes_accepted": True,
                "changes_accepted_at": datetime.now(timezone.utc).isoformat(),
                "additional_payment": additional_amount,
                "additional_payment_method": "balance",
                "additional_paid": True
            }}
        )
        
        await create_notification(user["id"], "order", "Доплата произведена", 
            f"С баланса списано {additional_amount:.2f} ₽ за доплату по заказу #{order_id[:8]}", "/orders")
        
        return {"message": "Payment successful", "method": "balance", "amount": additional_amount}
    
    elif payment_method == "card":
        # For card - return payment info, actual payment handled by checkout flow
        return {
            "message": "Redirect to payment",
            "action": "redirect_to_checkout",
            "order_id": order_id,
            "amount": additional_amount,
            "payment_method": payment_method
        }
    
    raise HTTPException(status_code=400, detail="Invalid payment method")


@router.post("/orders/{order_id}/cancel")
async def cancel_order_by_customer(order_id: str, user=Depends(get_current_user)):
    from purchase_transaction import private_transition
    return await private_transition(order_id, lambda: _cancel_order_by_customer(order_id,user))


async def _cancel_order_by_customer(order_id: str, user=Depends(get_current_user)):
    """Customer cancels order - allowed when awaiting confirmation or within 24h of processing"""
    order = await db.orders.find_one({"id": order_id, "user_id": user["id"]}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    
    # Check if order can be cancelled
    if order.get("status") in ["completed", "cancelled"]:
        raise HTTPException(status_code=400, detail="Заказ нельзя отменить")
    
    # Always allow cancellation when awaiting confirmation (admin made changes)
    is_awaiting = order.get("awaiting_confirmation", False)
    
    # Check 24 hour window for processing orders (skip if awaiting confirmation)
    if order.get("status") == "processing" and not is_awaiting:
        processing_started = order.get("processing_started_at")
        if processing_started:
            started = datetime.fromisoformat(processing_started.replace('Z', '+00:00'))
            hours_passed = (datetime.now(timezone.utc) - started).total_seconds() / 3600
            if hours_passed > 24:
                raise HTTPException(status_code=400, detail="Время для отмены заказа истекло (24 часа)")
    
    claimed = await db.orders.update_one(
        {"id": order_id, "user_id": user["id"], "status": {"$nin": ["completed", "cancelled"]}},
        {"$set": {"status": "cancelled"}},
    )
    if claimed.modified_count == 0:
        raise HTTPException(status_code=400, detail="Заказ нельзя отменить")

    # Restore stock
    await _restore_order_stock(order)
    
    refund_amount = await refund_cancelled_order(order, notify=False)
    await sync_deferral_debt({**order, "status": "cancelled"})
    
    await db.orders.update_one(
        {"id": order_id},
        {"$set": {
            "status": "cancelled",
            "cancelled_by": "customer",
            "cancelled_at": datetime.now(timezone.utc).isoformat(),
            "awaiting_confirmation": False,
            "refund_amount": refund_amount
        }}
    )
    
    notification_msg = f"Заказ #{order_id[:8]} отменён по вашему запросу"
    if refund_amount > 0:
        notification_msg += f". На ваш баланс возвращено {refund_amount:.2f} ₽"
    
    await create_notification(user["id"], "order", "Заказ отменён", notification_msg, "/orders")
    await notify_admin("order_cancelled", "Заказ отменён", f"Клиент {user.get('name', '')} отменил заказ #{order_id[:8]}", "/admin/orders")
    
    return {"message": "Order cancelled", "refund_amount": refund_amount}


# ==================== FAVORITES ====================

@router.get("/favorites")
async def get_favorites(user=Depends(get_current_user)):
    favorites = await db.favorites.find_one({"user_id": user["id"]}, {"_id": 0})
    if not favorites:
        return {"items": []}
    
    product_ids = favorites.get("items", [])
    if not product_ids:
        return {"items": []}
    
    products = await db.products.find({"id": {"$in": product_ids}}, {"_id": 0}).to_list(len(product_ids))
    from routes.products import storefront_products, _public_product
    return {"items": await storefront_products([_public_product(p) for p in products],user)}


@router.post("/favorites/add")
async def add_to_favorites(item: FavoriteItem, user=Depends(get_current_user)):
    favorites = await db.favorites.find_one({"user_id": user["id"]})
    from routes.features import fsettings
    limit = fsettings("favorites")["max_items"]
    current = (favorites or {}).get("items", [])
    if limit and item.product_id not in current and await db.products.count_documents({"id": {"$in": current}}) >= limit:
        raise HTTPException(status_code=400, detail=f"В избранном может быть не больше {limit} товаров")
    if not favorites:
        await db.favorites.insert_one({"user_id": user["id"], "items": [item.product_id]})
    else:
        if item.product_id not in favorites.get("items", []):
            await db.favorites.update_one(
                {"user_id": user["id"]},
                {"$push": {"items": item.product_id}}
            )
    return {"message": "Added to favorites"}


@router.delete("/favorites/{product_id}")
async def remove_from_favorites(product_id: str, user=Depends(get_current_user)):
    await db.favorites.update_one(
        {"user_id": user["id"]},
        {"$pull": {"items": product_id}}
    )
    return {"message": "Removed from favorites"}


@router.get("/favorites/check/{product_id}")
async def check_favorite(product_id: str, user=Depends(get_current_user)):
    favorites = await db.favorites.find_one({"user_id": user["id"]}, {"_id": 0})
    is_favorite = product_id in favorites.get("items", []) if favorites else False
    return {"is_favorite": is_favorite}


# ==================== USER HELPERS ====================

@router.get("/user/last-shipping")
async def get_last_shipping(user=Depends(get_current_user)):
    """Get user's shipping info from profile"""
    return {
        "full_name": user.get("name", "") or "",
        "address": user.get("address", "") or "",
        "phone": user.get("phone", "") or ""
    }



# ==================== USER NOTIFICATIONS ====================

@router.get("/my-notifications")
async def get_my_notifications(user=Depends(get_current_user)):
    """Get client notifications"""
    notifs = await db.notifications.find(
        {"user_id": user["id"]}, {"_id": 0}
    ).sort("created_at", -1).limit(50).to_list(50)
    unread = sum(1 for n in notifs if not n.get("read", False))
    return {"notifications": notifs, "unread_count": unread}


@router.put("/my-notifications/read-all")
async def mark_notifications_read(user=Depends(get_current_user)):
    await db.notifications.update_many(
        {"user_id": user["id"], "read": False},
        {"$set": {"read": True}}
    )
    return {"success": True}



@router.put("/my-notifications/{notification_id}/read")
async def mark_notification_read(notification_id: str, user=Depends(get_current_user)):
    """Mark single notification as read"""
    result = await db.notifications.update_one(
        {"id": notification_id, "user_id": user["id"]},
        {"$set": {"read": True}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Notification not found")
    return {"success": True}


@router.post("/orders/{order_id}/return-to-cart")
async def return_order_to_cart(order_id: str, user=Depends(get_current_user)):
    """Return order items to cart WITHOUT cancelling the order (for payment modal close)"""
    order = await db.orders.find_one({"id": order_id, "user_id": user["id"]}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    
    # Only allow for unpaid orders in pending status
    if order.get("payment_status") == "paid":
        raise HTTPException(status_code=400, detail="Cannot return paid order items")
    
    # Return items to cart
    cart = await db.carts.find_one({"user_id": user["id"]})
    if not cart:
        cart = {"user_id": user["id"], "items": []}
    
    existing_items = {item["product_id"]: item for item in cart.get("items", [])}
    
    for order_item in order.get("items", []):
        product_id = order_item.get("product_id")
        quantity = order_item.get("quantity", 1)
        
        if product_id in existing_items:
            existing_items[product_id]["quantity"] += quantity
        else:
            existing_items[product_id] = {"product_id": product_id, "quantity": quantity}
    
    # Restore stock (allocation-aware)
    await _restore_order_stock(order)
    
    # Update cart
    await db.carts.update_one(
        {"user_id": user["id"]},
        {"$set": {"items": list(existing_items.values())}},
        upsert=True
    )
    
    # Mark order as payment_pending but keep it active (not cancelled)
    await db.orders.update_one(
        {"id": order_id},
        {"$set": {"payment_status": "pending", "items_returned_to_cart": True}}
    )
    
    return {"success": True, "message": "Items returned to cart. Order is still active."}


# ==================== ADMIN: MERGE & PARTIAL FULFILLMENT ====================

@router.post("/admin/orders/merge")
async def merge_orders(payload: dict, user: dict = Depends(get_current_user)):
    """Admin merges multiple orders of the SAME user into one new order.

    Body: {"order_ids": ["...", "..."]}
    Rules:
      - All orders must belong to the same user
      - All statuses must be != 'completed' / 'выполнен' (any pre-completion status allowed)
      - Items with same product_id are aggregated (quantities summed)
      - Originals are DELETED
      - New order takes address/phone/full_name/payment_method from the most recent order
    """
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin only")

    order_ids = payload.get("order_ids") or []
    if not isinstance(order_ids, list) or len(order_ids) < 2:
        raise HTTPException(status_code=400, detail="Need at least 2 order_ids")

    if await db.partner_order_snapshots.find_one({"_id":{"$in":order_ids}},{"_id":1}):
        raise HTTPException(409, "Заказы с зафиксированным расчётом объединять нельзя")
    orders = await db.orders.find({"id": {"$in": order_ids}}, {"_id": 0}).to_list(len(order_ids))
    if len(orders) != len(order_ids):
        raise HTTPException(status_code=404, detail="Some orders not found")

    user_ids = {o.get("user_id") for o in orders}
    if len(user_ids) != 1:
        raise HTTPException(status_code=400, detail="Orders belong to different users")

    completed_statuses = {"completed", "выполнен", "delivered"}
    cancelled_statuses = {"cancelled", "отменён"}
    for o in orders:
        st = (o.get("status") or "").lower()
        if st in completed_statuses:
            raise HTTPException(status_code=400, detail=f"Order {o['id']} is already completed")
        if st in cancelled_statuses:
            raise HTTPException(status_code=400, detail=f"Заказ {o['id'][:8]} отменён и не может быть объединён")
        # An in-flight card payment is tied to a specific requisites/amount — merging
        # would silently drop it (only the newest order's payment fields survive the merge),
        # orphaning money the client may have already sent (B04).
        if o.get("card_status") in ("awaiting_payment", "receipt_uploaded"):
            raise HTTPException(status_code=400, detail=f"Заказ {o['id'][:8]}: дождитесь подтверждения оплаты картой перед объединением")
        if o.get("payment_status") in ("awaiting_payment", "awaiting_confirmation"):
            raise HTTPException(status_code=400, detail=f"Заказ {o['id'][:8]}: дождитесь завершения текущего платежа перед объединением")

    # Sort by created_at desc → newest first
    def _ts(o):
        try:
            return str(o.get("created_at") or "")
        except Exception:
            return ""
    orders_sorted = sorted(orders, key=_ts, reverse=True)
    newest = orders_sorted[0]

    # Aggregate items
    merged: dict = {}
    for o in orders_sorted:
        for it in (o.get("items") or []):
            pid = it.get("product_id")
            if not pid:
                continue
            if pid in merged:
                merged[pid]["quantity"] = int(merged[pid].get("quantity", 0)) + int(it.get("quantity", 0))
            else:
                merged[pid] = {**it, "quantity_fulfilled": 0}

    merged_items = list(merged.values())
    if any(o.get("shipped_allocations") or float(o.get("refunded_amount") or 0) > 0 for o in orders):
        raise HTTPException(status_code=400, detail="Заказ с частичной отгрузкой нельзя объединить: неотгруженный остаток уже возвращён на склад")
    new_total = round(sum(float(o.get("total") or 0) for o in orders), 2)
    goods_total = round(sum(float(o.get("original_total") or o.get("total") or 0) for o in orders), 2)
    stock_by_product: dict = {}
    for o in orders_sorted:
        for entry in (o.get("stock_allocations") or []):
            stock_by_product.setdefault(entry["product_id"], []).extend(entry.get("allocations") or [])
    all_paid = all(o.get("payment_status") == "paid" for o in orders)

    new_order = {
        "id": str(uuid.uuid4()),
        "user_id": newest["user_id"],
        "items": merged_items,
        "total": new_total,
        "original_total": goods_total,
        "order_discount_percent": 0,
        "paid_from_balance": round(sum(float(o.get("paid_from_balance") or 0) for o in orders), 2),
        "cashback_used": round(sum(float(o.get("cashback_used") or 0) for o in orders), 2),
        "delivery_fee": round(sum(float(o.get("delivery_fee") or 0) for o in orders), 2),
        "payment_status": "paid" if all_paid else newest.get("payment_status"),
        "card_status": newest.get("card_status"),
        "card_requisites": newest.get("card_requisites"),
        "stock_allocations": [{"product_id": pid, "allocations": a} for pid, a in stock_by_product.items()],
        "status": "pending",
        "full_name": newest.get("full_name"),
        "address": newest.get("address"),
        "phone": newest.get("phone"),
        "comment": (newest.get("comment") or "") + f"\n\n[Объединено из {len(orders)} заказов администратором]",
        "payment_method": newest.get("payment_method"),
        "paid": False,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "merged_from": [o["id"] for o in orders_sorted],
        "manager_id": newest.get("manager_id"),
        "manager_commission_percent": newest.get("manager_commission_percent"),
    }
    # Atomic: if the process dies mid-merge, either everything above lands (new order, links,
    # archive, delete of the originals) or nothing does — never a half-merged duplicate state (B05).
    async with await client.start_session() as txn:
        async with txn.start_transaction():
            await db.orders.insert_one(new_order, session=txn)
            await db.merged_orders_archive.insert_many([{**o, "merged_into": new_order["id"]} for o in orders], session=txn)
            for coll in (db.deferrals, db.balance_transactions, db.stock_movements):
                await coll.update_many({"order_id": {"$in": order_ids}}, {"$set": {"order_id": new_order["id"]}}, session=txn)
            # Narrowly filtered to exactly the order_ids the admin picked for this merge (explicit action).
            await db.orders.delete_many({"id": {"$in": order_ids}}, session=txn)

    # Notify the user
    await notify_user(
        newest["user_id"],
        "order",
        "Заказы объединены",
        f"Администратор объединил {len(orders)} ваших заказов в один (#{new_order['id'][:8]}). Итого: {int(new_total)} ₽",
        f"/orders/{new_order['id']}",
    )

    new_order.pop("_id", None)
    return {"success": True, "order": new_order}


@router.patch("/admin/orders/{order_id}/ozon-certificate")
async def toggle_ozon_certificate(order_id: str, payload: dict, user: dict = Depends(get_current_user)):
    """Admin marks an order's Ozon certificate as issued / not issued."""
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin only")
    issued = bool(payload.get("issued", True))
    result = await db.orders.update_one({"id": order_id}, {"$set": {"ozon_certificate_issued": issued}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Order not found")
    return {"success": True, "ozon_certificate_issued": issued}


@router.patch("/admin/orders/{order_id}/fulfill")
async def fulfill_order_partial(order_id: str, payload: dict, user: dict = Depends(get_current_user)):
    from purchase_transaction import private_transition
    return await private_transition(order_id, lambda: _fulfill_order_partial(order_id,payload,user))


async def _fulfill_order_partial(order_id: str, payload: dict, user: dict = Depends(get_current_user)):
    """Admin sets per-item quantity_fulfilled. Recalculates fulfilled total.
    If all items fully fulfilled → order.status = 'completed'; else 'partially_fulfilled'.

    Body: {"items": [{"product_id": "...", "quantity_fulfilled": N}, ...]}
    """
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin only")

    items_payload = payload.get("items") or []
    if not isinstance(items_payload, list) or not items_payload:
        raise HTTPException(status_code=400, detail="items required")

    order = await db.orders.find_one({"id": order_id}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.get("status") == "cancelled":
        raise HTTPException(status_code=400, detail="Заказ отменён: отгрузка невозможна")

    fulfill_map = {it.get("product_id"): int(it.get("quantity_fulfilled", 0)) for it in items_payload}
    updated_items = []
    all_fulfilled = True
    any_fulfilled = False
    fulfilled_total = 0.0

    for it in order.get("items", []):
        pid = it.get("product_id")
        qty = int(it.get("quantity", 0))
        qf = fulfill_map.get(pid, int(it.get("quantity_fulfilled", 0)))
        qf = max(0, min(qty, qf))
        new_it = {**it, "quantity_fulfilled": qf}
        updated_items.append(new_it)
        if qf < qty:
            all_fulfilled = False
        if qf > 0:
            any_fulfilled = True
        fulfilled_total += float(it.get("price", 0)) * qf

    if all_fulfilled:
        new_status = "completed"
    elif any_fulfilled:
        new_status = "partially_fulfilled"
    else:
        new_status = order.get("status", "pending")

    set_data = {
        "items": updated_items,
        "status": new_status,
        "fulfilled_total": fulfilled_total,
    }
    if new_status == "completed" and order.get("status") != "completed":
        set_data["completed_at"] = datetime.now(timezone.utc).isoformat()

    # Unshipped goods go back to stock and their paid part back to the client's balance (and the other way round on a later top-up shipment)
    partial = any_fulfilled and not all_fulfilled
    refund_before = float(order.get("refunded_amount") or 0)
    refund_label = f"Частичная отгрузка заказа #{order_id[:8]}"
    refunded = await settle_order_refund(order, unshipped_refund_target(order, updated_items) if partial else 0, refund_label)
    try:
        set_data.update(await settle_fulfilment_stock(order, updated_items, partial, user.get("name") or user.get("email", "")))
    except HTTPException:
        await settle_order_refund(order, refund_before, refund_label)
        raise

    await db.orders.update_one(
        {"id": order_id},
        {"$set": set_data},
    )

    # Accrue bonus points for the delivered (fulfilled) amount — idempotent, so partial
    # then full fulfillment accrues the increment each time without double-counting.
    from routes.bonus import accrue_order_bonus
    merged_order = {**order, "items": updated_items, "status": new_status}
    await accrue_order_bonus(merged_order)
    await sync_deferral_debt(merged_order, updated_items)

    # Notify user
    user_id = order.get("user_id")
    if user_id:
        if all_fulfilled:
            title = "Заказ выполнен"
            msg = f"Заказ #{order_id[:8]} полностью выполнен. К списанию: {int(fulfilled_total)} ₽"
        else:
            title = "Частичная отгрузка"
            fulfilled_count = sum(int(it.get("quantity_fulfilled", 0)) for it in updated_items)
            total_count = sum(int(it.get("quantity", 0)) for it in updated_items)
            msg = f"По заказу #{order_id[:8]} отгружено {fulfilled_count} из {total_count} позиций. Сумма к оплате: {int(fulfilled_total)} ₽"
        if refunded > 0:
            msg += f". На ваш баланс возвращено {refunded:.2f} ₽ за неотгруженный товар"
        elif refunded < 0:
            msg += f". С вашего баланса списано {-refunded:.2f} ₽ за дополнительно отгруженный товар"
        await notify_user(user_id, "order", title, msg, f"/orders/{order_id}")

    return {"success": True, "status": new_status, "fulfilled_total": fulfilled_total, "items": updated_items, "refunded": refunded}


@router.get("/rewards/cart-preview")
async def reward_cart_preview(amount: float = None, promo_code: str = None, user=Depends(get_current_user)):
    """Expected reward for the current cart in the client's system. `amount` = goods total actually charged."""
    from routes.rewards import get_reward_settings, active_system, compute_order_reward, SYSTEMS
    from routes.features import is_on
    settings = await get_reward_settings()
    member = await db.partner_members.find_one({"_id":user["id"],"partner_enabled":True},{"_id":1})
    if member:
        return {"system":None,"amount":0,"total_points":0,"programs":[],"needs_choice":False}
    system = active_system(user, settings)
    base = {"system": system, "amount": 0, "total_points": 0, "programs": [],
            "needs_choice": is_on("rewards", user) and user.get("reward_system") not in SYSTEMS and any(settings[k]["enabled"] for k in SYSTEMS)}
    if not system:
        return base
    cart = await _build_cart(user)
    items = cart.get("items", [])
    if not items:
        return base
    lines_sum = sum((i.get("price", 0) or 0) * (i.get("quantity", 0) or 0) for i in items)
    goods_total = amount if (amount is not None and amount > 0) else lines_sum
    r = await compute_order_reward(user, items, goods_total, promo_code)
    base.update({"amount": r["amount"], "base_percent": r.get("base_percent"),
                 "min_order": settings[system]["min_order"],
                 "total_points": int(r["amount"]) if system == "points" else 0})
    return base
