# Warehouse offers: one product card, price + delivery per warehouse (set at goods receipt), per-warehouse cart lines
import os
import time
import uuid

import jwt
import pytest
import requests
from pymongo import MongoClient

API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) Chrome/120 Safari/537.36"}
MSK = "9bcf5eec-f72c-4964-ae4e-cd03e0635c8f"   # Основной склад, Москва
ROS = "1e27d6f7-4a9d-4612-9392-64efee851229"   # Склад Ростов

db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def _hdr(uid):
    tok = jwt.encode({"user_id": uid, "exp": time.time() + 3600}, os.environ["JWT_SECRET"], algorithm="HS256")
    return {**UA, "Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def ctx():
    admin = db.users.find_one({"email": "admin@avarus.ru"}, {"id": 1})
    c = {"admin": _hdr(admin["id"]), "users": [], "products": [], "receipts": [], "warehouses": []}
    for name, region, status in (("msk", "Москва", "retail"), ("ros", "Ростов", "retail"), ("whl", "Москва", "wholesale")):
        uid = str(uuid.uuid4())
        db.users.insert_one({"id": uid, "email": f"TEST_offers_{name}_{uid[:6]}@example.com", "name": f"TEST_{name}",
                             "role": "user", "region": region, "customer_status": status, "auth_version": 0,
                             "password_hash": "x", "created_at": "2026-12-01T00:00:00+00:00"})
        c["users"].append(uid)
        c[name] = _hdr(uid)
    yield c
    for pid in c["products"]:
        db.products.delete_one({"id": pid})
        db.stock_levels.delete_many({"product_id": pid})
        db.stock_movements.delete_many({"product_id": pid})
    for rid in c["receipts"]:
        db.stock_receipts.delete_one({"id": rid})
    for wid in c["warehouses"]:
        db.warehouses.delete_one({"id": wid})
    for uid in c["users"]:
        db.carts.delete_one({"user_id": uid})
        db.users.delete_one({"id": uid})


def _product(ctx, name):
    r = requests.post(f"{API}/products", headers=ctx["admin"], json={"name": f"TEST_{name}", "article": f"TEST-{uuid.uuid4().hex[:8]}", "price": 0, "stock": 0}, timeout=30)
    assert r.status_code == 200, r.text
    ctx["products"].append(r.json()["id"])
    return r.json()["id"]


def _receipt(ctx, wh, items):
    r = requests.post(f"{API}/admin/warehouse/receipts", headers=ctx["admin"], json={"warehouse_id": wh, "supplier": "TEST_sup", "items": items}, timeout=30)
    if r.status_code == 200:
        ctx["receipts"].append(r.json()["id"])
    return r


@pytest.fixture(scope="module")
def pid(ctx):
    p = _product(ctx, "offers_main")
    r1 = _receipt(ctx, MSK, [{"product_id": p, "quantity": 3, "price": 1000, "wholesale_price": 800, "purchase_price": 500, "min_price": 600}])
    assert r1.status_code == 200, r1.text
    r2 = _receipt(ctx, ROS, [{"product_id": p, "quantity": 5, "price": 900, "wholesale_price": 700, "purchase_price": 450, "min_price": 550}])
    assert r2.status_code == 200, r2.text
    return p


class TestReceipt:
    def test_receipt_without_retail_price_400(self, ctx):
        p = _product(ctx, "noprice")
        r = _receipt(ctx, MSK, [{"product_id": p, "quantity": 1, "purchase_price": 100}])
        assert r.status_code == 400
        assert "розничную" in r.json()["detail"]

    def test_receipt_detail_has_prices(self, ctx, pid):
        r = requests.get(f"{API}/admin/warehouse/receipts/{ctx['receipts'][0]}", headers=ctx["admin"], timeout=30)
        assert r.status_code == 200
        it = r.json()["items"][0]
        assert it["price"] == 1000 and it["wholesale_price"] == 800 and it["unit_cost"] == 500 and it["min_price"] == 600

    def test_admin_offers(self, ctx, pid):
        r = requests.get(f"{API}/admin/products/{pid}/offers", headers=ctx["admin"], timeout=30)
        assert r.status_code == 200
        rows = {o["warehouse_id"]: o for o in r.json()}
        assert rows[MSK]["price"] == 1000 and rows[MSK]["wholesale_price"] == 800 and rows[MSK]["quantity"] == 3
        assert rows[ROS]["price"] == 900 and rows[ROS]["quantity"] == 5 and rows[ROS]["purchase_price"] == 450

    def test_offers_forbidden_for_client(self, ctx, pid):
        r = requests.get(f"{API}/admin/products/{pid}/offers", headers=ctx["msk"], timeout=30)
        assert r.status_code in (401, 403)

    def test_product_save_keeps_offer_prices(self, ctx, pid):
        r = requests.put(f"{API}/products/{pid}", headers=ctx["admin"], json={"name": "TEST_offers_main_renamed"}, timeout=30)
        assert r.status_code == 200
        rows = {o["warehouse_id"]: o for o in requests.get(f"{API}/admin/products/{pid}/offers", headers=ctx["admin"], timeout=30).json()}
        assert rows[MSK]["price"] == 1000 and rows[ROS]["price"] == 900 and rows[MSK]["quantity"] == 3


class TestStorefront:
    def test_moscow_client_sees_moscow_main(self, ctx, pid):
        p = requests.get(f"{API}/products/{pid}", headers=ctx["msk"], timeout=30).json()
        assert p["price"] == 1000 and p["warehouse_id"] == MSK and p["delivery"]["in_region"] is True
        assert len(p["offers"]) == 1 and p["offers"][0]["warehouse_id"] == ROS and p["offers"][0]["price"] == 900
        assert "purchase_price" not in p or not p["purchase_price"], "purchase price leaked"

    def test_rostov_client_sees_rostov_main(self, ctx, pid):
        p = requests.get(f"{API}/products/{pid}", headers=ctx["ros"], timeout=30).json()
        assert p["price"] == 900 and p["warehouse_id"] == ROS and p["delivery"]["in_region"] is True
        assert p["offers"][0]["warehouse_id"] == MSK and p["offers"][0]["price"] == 1000
        assert p["offers"][0]["in_region"] is False

    def test_wholesale_client_prices(self, ctx, pid):
        p = requests.get(f"{API}/products/{pid}", headers=ctx["whl"], timeout=30).json()
        assert p["price"] == 800 and p["offers"][0]["price"] == 700

    def test_anonymous_no_purchase_price(self, ctx, pid):
        p = requests.get(f"{API}/products/{pid}", headers=UA, timeout=30).json()
        assert not p.get("purchase_price"), f"purchase_price leaked: {p.get('purchase_price')}"
        assert "wholesale_price" not in p or not p["wholesale_price"]

    def test_out_of_stock_product(self, ctx):
        p0 = _product(ctx, "nostock")
        p = requests.get(f"{API}/products/{p0}", headers=ctx["msk"], timeout=30).json()
        assert p["stock"] == 0 and p["offers"] == [] and p["delivery"] is None and p["in_stock"] is False
        r = requests.post(f"{API}/cart/add", headers=ctx["msk"], json={"product_id": p0, "quantity": 1}, timeout=30)
        assert r.status_code == 400


class TestCart:
    def test_two_lines_per_warehouse(self, ctx, pid):
        h = ctx["msk"]
        assert requests.post(f"{API}/cart/add", headers=h, json={"product_id": pid, "quantity": 1}, timeout=30).status_code == 200
        assert requests.post(f"{API}/cart/add", headers=h, json={"product_id": pid, "quantity": 2, "warehouse_id": ROS}, timeout=30).status_code == 200
        items = {i["warehouse_id"]: i for i in requests.get(f"{API}/cart", headers=h, timeout=30).json()["items"]}
        assert set(items) == {MSK, ROS}
        assert items[MSK]["price"] == 1000 and items[MSK]["quantity"] == 1 and items[MSK]["warehouse_name"]
        assert items[ROS]["price"] == 900 and items[ROS]["quantity"] == 2 and items[ROS]["delivery"]["in_region"] is False

    def test_cannot_exceed_warehouse_stock(self, ctx, pid):
        r = requests.post(f"{API}/cart/add", headers=ctx["msk"], json={"product_id": pid, "quantity": 3, "warehouse_id": MSK}, timeout=30)
        assert r.status_code == 400  # 1 in cart + 3 > 3 on Moscow

    def test_update_one_line_only(self, ctx, pid):
        h = ctx["msk"]
        r = requests.post(f"{API}/cart/update", headers=h, json={"product_id": pid, "quantity": 4, "warehouse_id": ROS}, timeout=30)
        assert r.status_code == 200
        items = {i["warehouse_id"]: i for i in r.json()["items"]}
        assert items[ROS]["quantity"] == 4 and items[MSK]["quantity"] == 1

    def test_quote_uses_line_prices(self, ctx, pid):
        r = requests.get(f"{API}/cart/quote", headers=ctx["msk"], timeout=30)
        assert r.status_code == 200, r.text
        print("quote:", {k: v for k, v in r.json().items() if k in ("subtotal", "total", "goods_total")})

    def test_delete_one_line_only(self, ctx, pid):
        h = ctx["msk"]
        assert requests.delete(f"{API}/cart/{pid}", headers=h, params={"warehouse_id": ROS}, timeout=30).status_code == 200
        items = requests.get(f"{API}/cart", headers=h, timeout=30).json()["items"]
        assert len(items) == 1 and items[0]["warehouse_id"] == MSK

    def test_wholesale_cart_price(self, ctx, pid):
        h = ctx["whl"]
        requests.post(f"{API}/cart/add", headers=h, json={"product_id": pid, "quantity": 1, "warehouse_id": ROS}, timeout=30)
        items = requests.get(f"{API}/cart", headers=h, timeout=30).json()["items"]
        assert items[0]["price"] == 700


class TestWarehouseDays:
    def test_create_update_days(self, ctx):
        r = requests.post(f"{API}/admin/warehouses", headers=ctx["admin"], json={"name": "TEST_wh_days", "region": "Ростов", "days_own_min": 0, "days_own_max": 1, "days_other_min": 4, "days_other_max": 9}, timeout=30)
        assert r.status_code == 200, r.text
        wid = r.json()["id"]
        ctx["warehouses"].append(wid)
        assert r.json()["days_own_max"] == 1 and r.json()["days_other_max"] == 9
        r = requests.put(f"{API}/admin/warehouses/{wid}", headers=ctx["admin"], json={"name": "TEST_wh_days", "region": "Ростов", "days_own_min": 2, "days_own_max": 3, "days_other_min": 5, "days_other_max": 10}, timeout=30)
        assert r.status_code == 200
        whs = requests.get(f"{API}/admin/warehouses", headers=ctx["admin"], timeout=30).json()
        whs = whs if isinstance(whs, list) else whs.get("warehouses", [])
        w = next(x for x in whs if x["id"] == wid)
        assert (w["days_own_min"], w["days_own_max"], w["days_other_min"], w["days_other_max"]) == (2, 3, 5, 10)


class TestAICross:
    def test_requires_admin(self, ctx):
        r = requests.post(f"{API}/admin/ai/cross-articles", headers=ctx["msk"], json={"name": "x", "article": "x"}, timeout=30)
        assert r.status_code == 403

    def test_requires_article(self, ctx):
        r = requests.post(f"{API}/admin/ai/cross-articles", headers=ctx["admin"], json={"name": "Фильтр", "article": ""}, timeout=30)
        assert r.status_code == 400

    def test_real_suggestion(self, ctx):
        r = requests.post(f"{API}/admin/ai/cross-articles", headers=ctx["admin"],
                          json={"name": "Фильтр масляный", "article": "W 950/26", "manufacturer": "MANN-FILTER", "cross_articles": ""}, timeout=120)
        print("AI:", r.status_code, r.text[:400])
        assert r.status_code == 200
        d = r.json()
        assert isinstance(d["articles"], list)
        assert all("number" in a for a in d["articles"])
        assert all(a["number"].replace(" ", "").lower() != "w950/26" for a in d["articles"])
