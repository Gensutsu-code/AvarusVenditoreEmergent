# Warehouse offers edge cases: legacy cart lines without warehouse_id, sold-out chosen warehouse, allocate from chosen warehouse
import asyncio
import os
import sys
import time
import uuid

import jwt
import pytest
import requests
from pymongo import MongoClient

sys.path.insert(0, "/app/backend")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) Chrome/120 Safari/537.36"}
MSK = "9bcf5eec-f72c-4964-ae4e-cd03e0635c8f"
ROS = "1e27d6f7-4a9d-4612-9392-64efee851229"
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


@pytest.fixture(scope="module")
def env():
    uid, pid = str(uuid.uuid4()), str(uuid.uuid4())
    db.users.insert_one({"id": uid, "email": f"TEST_edge_{uid[:6]}@example.com", "name": "TEST_edge", "role": "user", "region": "Москва", "auth_version": 0, "password_hash": "x"})
    db.products.insert_one({"id": pid, "name": "TEST_edge_product", "article": f"TEST-{pid[:6]}", "price": 1000, "stock": 5, "created_at": "2026-12-01T00:00:00+00:00"})
    db.stock_levels.insert_many([
        {"id": str(uuid.uuid4()), "product_id": pid, "warehouse_id": MSK, "quantity": 2, "price": 1000},
        {"id": str(uuid.uuid4()), "product_id": pid, "warehouse_id": ROS, "quantity": 3, "price": 900},
    ])
    tok = jwt.encode({"user_id": uid, "exp": time.time() + 3600}, os.environ["JWT_SECRET"], algorithm="HS256")
    yield {"uid": uid, "pid": pid, "h": {**UA, "Authorization": f"Bearer {tok}"}}
    db.carts.delete_one({"user_id": uid})
    db.users.delete_one({"id": uid})
    db.products.delete_one({"id": pid})
    db.stock_levels.delete_many({"product_id": pid})
    db.stock_movements.delete_many({"product_id": pid})


def test_legacy_line_can_be_removed(env):
    db.carts.update_one({"user_id": env["uid"]}, {"$set": {"items": [{"product_id": env["pid"], "quantity": 1}]}}, upsert=True)
    items = requests.get(f"{API}/cart", headers=env["h"], timeout=30).json()["items"]
    shown_wh = items[0]["warehouse_id"]
    print("legacy line shown with warehouse", shown_wh)
    requests.delete(f"{API}/cart/{env['pid']}", headers=env["h"], params={"warehouse_id": shown_wh} if shown_wh else None, timeout=30)
    left = requests.get(f"{API}/cart", headers=env["h"], timeout=30).json()["items"]
    assert left == [], f"legacy cart line (no warehouse_id) not removed via shown warehouse_id: {left}"


def test_legacy_line_update(env):
    db.carts.update_one({"user_id": env["uid"]}, {"$set": {"items": [{"product_id": env["pid"], "quantity": 1}]}}, upsert=True)
    shown_wh = requests.get(f"{API}/cart", headers=env["h"], timeout=30).json()["items"][0]["warehouse_id"]
    r = requests.post(f"{API}/cart/update", headers=env["h"], json={"product_id": env["pid"], "quantity": 2, "warehouse_id": shown_wh}, timeout=30)
    assert r.json()["items"][0]["quantity"] == 2, f"legacy line quantity not updated: {r.json()['items']}"


def test_sold_out_chosen_warehouse(env):
    db.carts.update_one({"user_id": env["uid"]}, {"$set": {"items": [{"product_id": env["pid"], "quantity": 1, "warehouse_id": ROS}]}}, upsert=True)
    db.stock_levels.update_one({"product_id": env["pid"], "warehouse_id": ROS}, {"$set": {"quantity": 0}})
    try:
        items = requests.get(f"{API}/cart", headers=env["h"], timeout=30).json()["items"]
        print("sold-out ROS line shown as", items[0]["warehouse_id"], items[0]["price"], "stock", items[0].get("stock"))
        shown = items[0]["warehouse_id"]
        requests.delete(f"{API}/cart/{env['pid']}", headers=env["h"], params={"warehouse_id": shown}, timeout=30)
        left = requests.get(f"{API}/cart", headers=env["h"], timeout=30).json()["items"]
        assert left == [], f"line of sold-out warehouse shown as {shown} and cannot be removed: {left}"
    finally:
        db.stock_levels.update_one({"product_id": env["pid"], "warehouse_id": ROS}, {"$set": {"quantity": 3}})


def test_allocate_only_from_chosen_warehouse(env):
    async def run():
        from motor.motor_asyncio import AsyncIOMotorClient  # noqa: F401
        from routes.warehouse import allocate_stock, restore_stock
        a = await allocate_stock(env["pid"], 2, "Москва", ROS)
        none = await allocate_stock(env["pid"], 3, "Москва", ROS)  # only 1 left on ROS
        await restore_stock(env["pid"], a)
        return a, none
    a, none = asyncio.run(run())
    assert a == [{"warehouse_id": ROS, "quantity": 2}]
    assert none is None
    assert db.stock_levels.find_one({"product_id": env["pid"], "warehouse_id": MSK})["quantity"] == 2
