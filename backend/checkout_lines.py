"""Amounts in integer kopecks. A discount consumes the margin before the base."""
from partner_service import kopecks, rub, unit_terms, snapshot_line, rule


def base_unit(line, product, percent):
    from decimal import Decimal, ROUND_HALF_UP
    floor = kopecks(product.get("min_price") or 0)
    value = Decimal(kopecks(line["price"])) * (100 - Decimal(str(percent))) / 100
    return rub(max(floor, int(value.quantize(Decimal(1), rounding=ROUND_HALF_UP))))


def safe_line(line, final_price):
    return {**{k: line[k] for k in (
        "product_id", "name", "article", "manufacturer", "quantity", "image_url", "warehouse",
        "delivery_days", "stock_regions"
    ) if k in line}, "price": final_price, "final_prices": True}


def private_lines(member, user, priced, products, cart_items):
    indexed = {x["product_id"]: x for x in priced}
    marked = dict(member.get("products") or {})
    overrides = {}
    for item in cart_items:
        key = item["product_id"]
        if item.get("markup_type"):
            value = rule({"type": item["markup_type"], "value": item["markup_value"]})
            if key in overrides and overrides[key] != value:
                from fastapi import HTTPException
                raise HTTPException(422, "Для одного артикула нужна одна наценка")
            overrides[key] = value
    member = {**member, "products":{**marked, **overrides}}
    result = []
    for index, item in enumerate(cart_items):
        key = item["product_id"]
        source = indexed[key]
        base = base_unit(source, products[key], user.get("individual_discount") or 0)
        result.append(dict(**unit_terms(member, key, base), product_id=key, quantity=item["quantity"],
                           name=source["name"], article=source.get("article", ""), line_id=f"line-{index+1}",
                           vehicle_id=item.get("vehicle_id"), vehicle_name=item.get("vehicle_name", "")))
    return result


def allocate(discount, gross, floors):
    allocated = [0] * len(gross)
    while discount > 0:
        capacity = [max(0, g - f - a) for g, f, a in zip(gross, floors, allocated)]
        weight = sum(g for g, c in zip(gross, capacity) if c)
        if not weight:
            raise ValueError("Discount exceeds line capacity")
        start = discount
        ranked = []
        for i, cap in enumerate(capacity):
            if cap:
                whole, fraction = divmod(start * gross[i], weight)
                amount = min(cap, whole)
                allocated[i] += amount
                discount -= amount
                if amount < cap:
                    ranked.append((-fraction, i))
        for _, i in sorted(ranked):
            if discount:
                allocated[i] += 1
                discount -= 1
    return allocated


def finalize_lines(lines, goods, products):
    gross = [kopecks(l["final_price"]) * l["quantity"] for l in lines]
    floors = [min(kopecks(products[l["product_id"]].get("min_price") or 0), kopecks(l["base_price"])) * l["quantity"] for l in lines]
    discounts = allocate(max(0, sum(gross)-kopecks(goods)), gross, floors)
    result = []
    for i, item in enumerate(lines):
        item = {**item, "total": rub(gross[i]-discounts[i])}
        result.append({**item, **snapshot_line(item, i)})
    return result
