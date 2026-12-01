# UI fixture for warehouse offers: python3 ui_offers_fixture.py setup|cleanup
import json
import os
import sys
import time
import uuid

import jwt
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv("/app/backend/.env")
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
MSK, ROS = "9bcf5eec-f72c-4964-ae4e-cd03e0635c8f", "1e27d6f7-4a9d-4612-9392-64efee851229"
F = "/tmp/ui_offers.json"

if sys.argv[1] == "setup":
    uid, p1, p2 = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    db.users.insert_one({"id": uid, "email": f"TEST_ui_offers_{uid[:6]}@example.com", "name": "TEST_ui", "role": "user", "region": "Москва", "auth_version": 0, "password_hash": "x", "phone": "+70000000000"})
    db.products.insert_many([
        {"id": p1, "name": "TEST_UI Фильтр складской", "article": "TESTUIWH01", "price": 1000, "stock": 5, "stock_regions": ["Москва", "Ростов"], "created_at": "2026-12-01T00:00:00+00:00", "manufacturer": "TEST"},
        {"id": p2, "name": "TEST_UI Фильтр пустой", "article": "TESTUIWH02", "price": 500, "stock": 0, "created_at": "2026-12-01T00:00:00+00:00", "manufacturer": "TEST"},
    ])
    db.stock_levels.insert_many([
        {"id": str(uuid.uuid4()), "product_id": p1, "warehouse_id": MSK, "quantity": 2, "price": 1000, "wholesale_price": 800},
        {"id": str(uuid.uuid4()), "product_id": p1, "warehouse_id": ROS, "quantity": 3, "price": 900, "wholesale_price": 700},
    ])
    tok = jwt.encode({"user_id": uid, "auth_version": 0, "exp": time.time() + 8 * 3600}, os.environ["JWT_SECRET"], algorithm="HS256")
    adm = db.users.find_one({"email": "admin@avarus.ru"}, {"id": 1, "auth_version": 1})
    atok = jwt.encode({"user_id": adm["id"], "auth_version": adm.get("auth_version", 0), "exp": time.time() + 8 * 3600}, os.environ["JWT_SECRET"], algorithm="HS256")
    d = {"uid": uid, "p1": p1, "p2": p2, "tok": tok, "admin": atok}
    json.dump(d, open(F, "w"))
    print(json.dumps({k: v for k, v in d.items() if k not in ("tok", "admin")}))
else:
    d = json.load(open(F))
    for p in (d["p1"], d["p2"]):
        db.products.delete_one({"id": p})
        db.stock_levels.delete_many({"product_id": p})
        db.stock_movements.delete_many({"product_id": p})
    db.carts.delete_one({"user_id": d["uid"]})
    db.users.delete_one({"id": d["uid"]})
    print("cleaned")
