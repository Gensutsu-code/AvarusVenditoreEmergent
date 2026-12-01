# Iter 134: product discount price (ex "individual price") for wholesale clients, 48h expiry, payment-method discount for wholesale.
# Run with: pytest --noconftest -p no:xdist backend/tests/test_iter134_discount_price.py  (own TEST_ data, cleaned by id)
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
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
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) Chrome/120"}


def tok(uid):
    u = DB.users.find_one({"id": uid}, {"auth_version": 1})
    return jwt.encode({"user_id": uid, "auth_version": (u or {}).get("auth_version", 0), "exp": time.time() + 3600},
                      os.environ["JWT_SECRET"], algorithm="HS256")


def H(uid):
    return {"Authorization": f"Bearer {tok(uid)}", **UA}


@pytest.fixture(scope="module")
def ctx():
    admin = DB.users.find_one({"email": "admin@avarus.ru"}, {"id": 1})
    ah = H(admin["id"])
    sfx = uuid.uuid4().hex[:6]
    users = {}
    for kind in ("wholesale", "retail"):
        uid = str(uuid.uuid4())
        DB.users.insert_one({"id": uid, "email": f"test_dp_{kind}_{sfx}@example.com", "name": f"TEST_DP_{kind}_{sfx}", "role": "user",
                             "customer_status": kind, "created_at": "2026-12-01T00:00:00+00:00", "balance": 0})
        users[kind] = uid
    prods = {}
    for key, body in {"wp": {"price": 60000, "wholesale_price": 45000}, "nowp": {"price": 30000}}.items():
        r = requests.post(f"{API}/products", headers=ah, timeout=30,
                          json={"name": f"TEST_DP_{key}_{sfx}", "article": f"TEST-DP-{key}-{sfx}", "stock": 50, **body})
        assert r.status_code in (200, 201), r.text
        prods[key] = r.json()["id"]
    c = {"ah": ah, "users": users, "prods": prods, "reqs": []}
    yield c
    for pid in prods.values():
        requests.delete(f"{API}/products/{pid}", headers=ah, timeout=30)
    for rid in c["reqs"]:
        DB.discount_requests.delete_one({"id": rid})
    for uid in users.values():
        DB.individual_prices.delete_many({"user_id": uid})
        DB.carts.delete_one({"user_id": uid})
        DB.notifications.delete_many({"user_id": uid})
        DB.users.delete_one({"id": uid})


def set_cart(uid, items):
    h = H(uid)
    requests.delete(f"{API}/cart", headers=h, timeout=30)
    for pid, q in items:
        r = requests.post(f"{API}/cart/add", headers=h, json={"product_id": pid, "quantity": q}, timeout=30)
        assert r.status_code == 200, r.text


def quote(uid, method):
    r = requests.get(f"{API}/cart/quote", params={"payment_method": method}, headers=H(uid), timeout=30)
    assert r.status_code == 200, r.text
    return r.json()


# --- Create request: wholesale stores wholesale price + retail price ---
def test_wholesale_request_stores_wholesale_price(ctx):
    w = ctx["users"]["wholesale"]
    r = requests.post(f"{API}/discount-requests", headers=H(w), json={"product_id": ctx["prods"]["wp"], "message": "TEST_dp"}, timeout=30)
    assert r.status_code == 200, r.text
    d = r.json()
    ctx["reqs"].append(d["id"]); ctx["wreq"] = d["id"]
    assert d["current_price"] == 45000 and d["retail_price"] == 60000 and d["client_status"] == "wholesale", d
    dup = requests.post(f"{API}/discount-requests", headers=H(w), json={"product_id": ctx["prods"]["wp"]}, timeout=30)
    assert dup.status_code == 400
    lst = requests.get(f"{API}/admin/discount-requests", headers=ctx["ah"], timeout=60).json()
    row = next(x for x in lst if x["id"] == d["id"])
    assert row["current_price"] == 45000 and row["client_status"] == "wholesale"


def test_retail_request_stores_retail_price(ctx):
    r_ = ctx["users"]["retail"]
    r = requests.post(f"{API}/discount-requests", headers=H(r_), json={"product_id": ctx["prods"]["wp"], "message": "TEST_dp"}, timeout=30)
    assert r.status_code == 200, r.text
    d = r.json(); ctx["reqs"].append(d["id"])
    assert d["current_price"] == 60000 and d["client_status"] == "retail"


# --- Payment-method discount for wholesale (no discount price) ---
def test_payment_adjustment_wholesale(ctx):
    w = ctx["users"]["wholesale"]
    set_cart(w, [(ctx["prods"]["nowp"], 1), (ctx["prods"]["wp"], 1)])
    ps = (DB.settings.find_one({"key": "payment_settings"}) or {}).get("value", {})
    for m in ("cash", "balance", "card"):
        adj = ps.get(f"{m}_adjustment", 0) or 0
        q = quote(w, m)
        exp = round((30000 + 45000) * (1 + adj / 100), 2)
        assert abs(q["goods_total"] - exp) < 1, (m, q, exp)


# --- Approve: 48h expiry, my-individual-prices, cart/quote use it ---
def test_approve_sets_48h_and_used_in_cart(ctx):
    w, pid = ctx["users"]["wholesale"], ctx["prods"]["wp"]
    r = requests.put(f"{API}/admin/discount-requests/{ctx['wreq']}/approve", headers=ctx["ah"], json={"individual_price": 40000}, timeout=30)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "approved"
    ip = DB.individual_prices.find_one({"user_id": w, "product_id": pid, "active": True})
    exp = datetime.fromisoformat(ip["expires_at"])
    delta = exp - datetime.now(timezone.utc)
    assert timedelta(hours=47, minutes=55) < delta <= timedelta(hours=48), delta
    my = requests.get(f"{API}/products/my-individual-prices", headers=H(w), timeout=30).json()
    assert my["prices"].get(pid) == 40000 and my["expires"].get(pid) == ip["expires_at"], my
    old = requests.get(f"{API}/individual-prices/my", headers=H(w), timeout=30).json()
    assert any(x["product_id"] == pid for x in old)
    set_cart(w, [(pid, 1)])
    cart = requests.get(f"{API}/cart", headers=H(w), timeout=30).json()
    item = next(i for i in cart["items"] if i["product_id"] == pid)
    assert item["price"] == 40000 and item.get("individual_price") == 40000, item
    ps = (DB.settings.find_one({"key": "payment_settings"}) or {}).get("value", {})
    adj = ps.get("cash_adjustment", 0) or 0
    assert abs(quote(w, "cash")["goods_total"] - 40000 * (1 + adj / 100)) < 1
    pv = requests.post(f"{API}/cart/preview", headers=H(w), json={"payment_method": "cash", "delivery_method": "pickup"}, timeout=30)
    assert pv.status_code == 200, pv.text
    assert abs(pv.json()["goods_before_discounts"] - 40000 * (1 + adj / 100)) < 1, pv.json()


# --- Expiry: past expires_at -> not returned and not used ---
def test_expired_price_not_used(ctx):
    w, pid = ctx["users"]["wholesale"], ctx["prods"]["wp"]
    past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    DB.individual_prices.update_one({"user_id": w, "product_id": pid, "active": True}, {"$set": {"expires_at": past}})
    my = requests.get(f"{API}/products/my-individual-prices", headers=H(w), timeout=30).json()
    assert pid not in my["prices"] and pid not in my.get("expires", {})
    cart = requests.get(f"{API}/cart", headers=H(w), timeout=30).json()
    item = next(i for i in cart["items"] if i["product_id"] == pid)
    assert item["price"] == 45000 and item.get("individual_price") is None, item
    ps = (DB.settings.find_one({"key": "payment_settings"}) or {}).get("value", {})
    adj = ps.get("cash_adjustment", 0) or 0
    assert abs(quote(w, "cash")["goods_total"] - 45000 * (1 + adj / 100)) < 1
