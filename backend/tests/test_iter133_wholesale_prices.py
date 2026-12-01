# Iter 133: wholesale prices, cart-discount 100000 threshold, manager client price.
# Run with: pytest --noconftest backend/tests/test_iter133_wholesale_prices.py  (self-contained, own TEST_ data, cleaned by id)
import os
import time
import uuid
from pathlib import Path

import jwt
import pytest
import requests
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(Path(__file__).parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).parents[1] / ".env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
DB = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def tok(uid):
    u = DB.users.find_one({"id": uid}, {"auth_version": 1})
    return jwt.encode({"user_id": uid, "auth_version": (u or {}).get("auth_version", 0), "exp": time.time() + 3600},
                      os.environ["JWT_SECRET"], algorithm="HS256")


def H(uid):
    return {"Authorization": f"Bearer {tok(uid)}"}


@pytest.fixture(scope="module")
def ctx():
    admin = DB.users.find_one({"email": "admin@avarus.ru"}, {"id": 1})
    mgr = DB.users.find_one({"email": "test.manager@avarus.ru"}, {"id": 1})
    ah = H(admin["id"])
    sfx = uuid.uuid4().hex[:6]
    users = {}
    for kind in ("wholesale", "retail"):
        uid = str(uuid.uuid4())
        DB.users.insert_one({"id": uid, "email": f"test_{kind}_{sfx}@example.com", "name": f"TEST_{kind}_{sfx}", "role": "user",
                             "customer_status": kind, "individual_discount": 10, "manager_id": mgr["id"],
                             "created_at": "2026-12-01T00:00:00+00:00", "balance": 0})
        users[kind] = uid
    prods = {}
    for key, body in {"wp": {"price": 60000, "wholesale_price": 45000},
                      "nowp": {"price": 30000},
                      "promo": {"price": 10000, "wholesale_price": 8000, "discount_active": True, "discount_type": "percent", "discount_value": 20}}.items():
        r = requests.post(f"{API}/products", headers=ah, timeout=30,
                          json={"name": f"TEST_WS_{key}_{sfx}", "article": f"TEST-WS-{key}-{sfx}", "stock": 50, **body})
        assert r.status_code in (200, 201), r.text
        prods[key] = r.json()["id"]
    yield {"ah": ah, "users": users, "prods": prods, "mgr": mgr["id"], "sfx": sfx}
    for pid in prods.values():
        requests.delete(f"{API}/products/{pid}", headers=ah, timeout=30)
    for uid in users.values():
        DB.cart_discount_requests.delete_many({"user_id": uid})
        DB.carts.delete_one({"user_id": uid})
        DB.users.delete_one({"id": uid})


def set_cart(uid, items):
    h = H(uid)
    requests.delete(f"{API}/cart", headers=h, timeout=30)
    for pid, q in items:
        r = requests.post(f"{API}/cart/add", headers=h, json={"product_id": pid, "quantity": q}, timeout=30)
        assert r.status_code == 200, r.text


# --- Admin: wholesale_price persistence ---
def test_admin_sees_and_updates_wholesale_price(ctx):
    pid = ctx["prods"]["wp"]
    r = requests.get(f"{API}/products/{pid}", headers=ctx["ah"], timeout=30)
    assert r.status_code == 200 and r.json().get("wholesale_price") == 45000
    r = requests.put(f"{API}/products/{pid}", headers=ctx["ah"], json={"wholesale_price": 46000}, timeout=30)
    assert r.status_code == 200, r.text
    assert requests.get(f"{API}/products/{pid}", headers=ctx["ah"], timeout=30).json()["wholesale_price"] == 46000
    requests.put(f"{API}/products/{pid}", headers=ctx["ah"], json={"wholesale_price": 45000}, timeout=30)


# --- Storefront: no wholesale_price leak to anon/retail ---
@pytest.mark.parametrize("who", ["anon", "retail"])
def test_no_leak_for_non_admin(ctx, who):
    h = {} if who == "anon" else H(ctx["users"]["retail"])
    pid = ctx["prods"]["wp"]
    one = requests.get(f"{API}/products/{pid}", headers=h, timeout=30).json()
    assert "wholesale_price" not in one and one["price"] == 60000
    srch = requests.get(f"{API}/products/search", params={"q": f"TEST-WS-wp-{ctx['sfx']}"}, headers=h, timeout=30).json()
    rows = srch if isinstance(srch, list) else srch.get("products", [])
    assert rows and all("wholesale_price" not in p for p in rows) and rows[0]["price"] == 60000
    lst = requests.get(f"{API}/products", params={"search": f"TEST_WS_wp_{ctx['sfx']}"}, headers=h, timeout=30).json()
    assert all("wholesale_price" not in p for p in lst)


# --- Storefront: wholesale client sees wholesale price ---
def test_wholesale_client_storefront(ctx):
    h = H(ctx["users"]["wholesale"])
    p = requests.get(f"{API}/products/{ctx['prods']['wp']}", headers=h, timeout=30).json()
    assert p["price"] == 45000 and "wholesale_price" not in p
    assert requests.get(f"{API}/products/{ctx['prods']['nowp']}", headers=h, timeout=30).json()["price"] == 30000
    pr = requests.get(f"{API}/products/{ctx['prods']['promo']}", headers=h, timeout=30).json()
    assert pr["price"] == 8000 and not pr.get("discount_active")
    srch = requests.get(f"{API}/products/search", params={"q": f"TEST-WS-wp-{ctx['sfx']}"}, headers=h, timeout=30).json()
    rows = srch if isinstance(srch, list) else srch.get("products", [])
    assert rows[0]["price"] == 45000
    sp = requests.post(f"{API}/shop/prices", headers=h, json={"product_ids": [ctx['prods']['wp']]}, timeout=30).json()
    assert sp["prices"][ctx['prods']['wp']] == 45000


# --- Cart / quote / preview pricing ---
def test_wholesale_cart_quote_preview(ctx):
    uid = ctx["users"]["wholesale"]
    set_cart(uid, [(ctx["prods"]["wp"], 1), (ctx["prods"]["nowp"], 1), (ctx["prods"]["promo"], 1)])
    h = H(uid)
    cart = requests.get(f"{API}/cart", headers=h, timeout=30).json()
    prices = {i["product_id"]: i["price"] for i in cart["items"]}
    assert prices == {ctx["prods"]["wp"]: 45000, ctx["prods"]["nowp"]: 30000, ctx["prods"]["promo"]: 8000}, cart
    q = requests.get(f"{API}/cart/quote", params={"payment_method": "cash"}, headers=h, timeout=30).json()
    print("quote", q)
    pv = requests.post(f"{API}/cart/preview", headers=h, json={"payment_method": "cash", "delivery_method": "pickup"}, timeout=30).json()
    print("preview", pv)
    assert pv["individual_discount_amount"] == 0
    assert pv["goods_before_discounts"] == q["goods_total"]


def test_retail_cart_preview(ctx):
    uid = ctx["users"]["retail"]
    set_cart(uid, [(ctx["prods"]["wp"], 1), (ctx["prods"]["promo"], 1)])
    h = H(uid)
    cart = requests.get(f"{API}/cart", headers=h, timeout=30).json()
    prices = {i["product_id"]: i["price"] for i in cart["items"]}
    assert prices[ctx["prods"]["wp"]] == 60000 and prices[ctx["prods"]["promo"]] == 8000  # 20% promo on 10000
    pv = requests.post(f"{API}/cart/preview", headers=h, json={"payment_method": "cash", "delivery_method": "pickup"}, timeout=30).json()
    print("retail preview", pv)
    assert pv["individual_discount_amount"] > 0  # retail keeps individual 10%


# --- Cart discount threshold ---
def test_cart_discount_threshold(ctx):
    w, r = ctx["users"]["wholesale"], ctx["users"]["retail"]
    set_cart(w, [(ctx["prods"]["wp"], 2)])  # 90000 at wholesale prices (120000 retail)
    resp = requests.post(f"{API}/cart-discount-requests", headers=H(w), json={"requested_percent": 5}, timeout=30)
    assert resp.status_code == 400 and resp.json()["detail"] == "Доступно при заказе от 100 000₽", resp.text
    set_cart(w, [(ctx["prods"]["wp"], 3)])  # 135000
    resp = requests.post(f"{API}/cart-discount-requests", headers=H(w), json={"requested_percent": 5}, timeout=30)
    assert resp.status_code == 200, resp.text
    requests.delete(f"{API}/cart-discount-requests/{resp.json()['id']}", headers=H(w), timeout=30)
    set_cart(r, [(ctx["prods"]["nowp"], 3)])  # 90000
    resp = requests.post(f"{API}/cart-discount-requests", headers=H(r), json={"requested_percent": 5}, timeout=30)
    assert resp.status_code == 400
    set_cart(r, [(ctx["prods"]["wp"], 2)])  # 120000
    resp = requests.post(f"{API}/cart-discount-requests", headers=H(r), json={"requested_percent": 5}, timeout=30)
    assert resp.status_code == 200, resp.text
    requests.delete(f"{API}/cart-discount-requests/{resp.json()['id']}", headers=H(r), timeout=30)


def test_cart_discount_empty_cart(ctx):
    r = ctx["users"]["retail"]
    requests.delete(f"{API}/cart", headers=H(r), timeout=30)
    resp = requests.post(f"{API}/cart-discount-requests", headers=H(r), json={"requested_percent": 5}, timeout=30)
    assert resp.status_code == 400


# --- Feature settings ---
def test_feature_settings_min_cart_total(ctx):
    s = requests.get(f"{API}/feature-settings", timeout=30).json()
    assert s["cart_discounts"]["min_cart_total"] == 100000


# --- Status conditions: wholesale discount forced 0 ---
def test_effective_wholesale_discount_zero(ctx):
    me = requests.get(f"{API}/auth/me", headers=H(ctx["users"]["wholesale"]), timeout=30).json()
    assert float(me.get("individual_discount") or 0) == 0, me


# --- Manager catalog ---
def test_manager_client_price(ctx):
    mh = H(ctx["mgr"])
    ids = ",".join([ctx["prods"]["wp"], ctx["prods"]["nowp"]])
    rows = requests.get(f"{API}/manager/products", params={"client_id": ctx["users"]["wholesale"], "ids": ids}, headers=mh, timeout=30)
    assert rows.status_code == 200, rows.text
    m = {p["id"]: p for p in rows.json()}
    print(m)
    assert m[ctx["prods"]["wp"]]["client_price"] == 45000
    assert m[ctx["prods"]["nowp"]]["client_price"] == 30000
    rows = requests.get(f"{API}/manager/products", params={"client_id": ctx["users"]["retail"], "ids": ids}, headers=mh, timeout=30).json()
    m = {p["id"]: p for p in rows}
    assert m[ctx["prods"]["wp"]]["client_price"] == 54000  # 60000 -10% individual


# --- Other storefront lists: favorites / related ---
def test_favorites_related_wholesale(ctx):
    uid = ctx["users"]["wholesale"]
    h = H(uid)
    pid = ctx["prods"]["wp"]
    assert requests.post(f"{API}/favorites/add", headers=h, json={"product_id": pid}, timeout=30).status_code == 200
    fav = requests.get(f"{API}/favorites", headers=h, timeout=30).json()
    items = fav["items"] if isinstance(fav, dict) else fav
    row = next(p for p in items if p["id"] == pid)
    requests.delete(f"{API}/favorites/{pid}", headers=h, timeout=30)
    assert row["price"] == 45000 and "wholesale_price" not in row
    rel = requests.get(f"{API}/products/{ctx['prods']['nowp']}/related", headers=H(ctx["users"]["retail"]), timeout=30).json()
    assert all("wholesale_price" not in p for p in rel)


# --- Admin carts view of a wholesale client ---
def test_admin_carts_wholesale(ctx):
    uid = ctx["users"]["wholesale"]
    set_cart(uid, [(ctx["prods"]["wp"], 1)])
    r = requests.get(f"{API}/admin/carts", headers=ctx["ah"], timeout=60)
    print(r.status_code, str(r.text)[:300])
    assert r.status_code == 200
    data = r.json()
    rows = data if isinstance(data, list) else data.get("carts") or data.get("items") or []
    mine = [c for c in rows if (c.get("user_id") or (c.get("user") or {}).get("id")) == uid]
    print(mine)
