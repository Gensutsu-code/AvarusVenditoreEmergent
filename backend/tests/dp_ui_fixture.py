# Helper for iter134 UI tests: `setup` creates TEST_ wholesale user + products + approved discount price; `cleanup` deletes by id.
import json, os, sys, time, uuid
from pathlib import Path
import jwt, requests
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(Path(__file__).parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).parents[1] / ".env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
DB = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
CTX = Path("/tmp/dp_ctx.json")
UA = {"User-Agent": "Mozilla/5.0 Chrome/120"}


def tok(uid):
    u = DB.users.find_one({"id": uid}, {"auth_version": 1})
    return jwt.encode({"user_id": uid, "auth_version": (u or {}).get("auth_version", 0), "exp": time.time() + 8 * 3600},
                      os.environ["JWT_SECRET"], algorithm="HS256")


if sys.argv[1] == "setup":
    admin = DB.users.find_one({"email": "admin@avarus.ru"}, {"id": 1})
    ah = {"Authorization": f"Bearer {tok(admin['id'])}", **UA}
    sfx = uuid.uuid4().hex[:6]
    uid = str(uuid.uuid4())
    DB.users.insert_one({"id": uid, "email": f"test_dpui_{sfx}@example.com", "name": f"TEST_DPUI_{sfx}", "role": "user",
                         "customer_status": "wholesale", "created_at": "2026-12-01T00:00:00+00:00", "balance": 0})
    ctx = {"sfx": sfx, "uid": uid, "prods": {}, "reqs": [], "tokens": {"admin": tok(admin["id"]), "wholesale": tok(uid)}}
    wh = {"Authorization": f"Bearer {ctx['tokens']['wholesale']}", **UA}
    for key, body in {"wp": {"price": 60000, "wholesale_price": 45000}, "nowp": {"price": 30000}}.items():
        r = requests.post(f"{API}/products", headers=ah, timeout=30,
                          json={"name": f"TEST_DPUI_{key}_{sfx}", "article": f"TEST-DPUI-{key}-{sfx}", "stock": 50, **body})
        r.raise_for_status()
        ctx["prods"][key] = r.json()["id"]
    r = requests.post(f"{API}/discount-requests", headers=wh, json={"product_id": ctx["prods"]["wp"], "message": "TEST_ui"}, timeout=30)
    r.raise_for_status(); ctx["reqs"].append(r.json()["id"])
    if len(sys.argv) < 3 or sys.argv[2] != "pending":
        requests.put(f"{API}/admin/discount-requests/{ctx['reqs'][0]}/approve", headers=ah, json={"individual_price": 40000}, timeout=30).raise_for_status()
    requests.post(f"{API}/cart/add", headers=wh, json={"product_id": ctx["prods"]["wp"], "quantity": 1}, timeout=30).raise_for_status()
    CTX.write_text(json.dumps(ctx))
    print(json.dumps(ctx))
else:
    ctx = json.loads(CTX.read_text())
    ah = {"Authorization": f"Bearer {ctx['tokens']['admin']}", **UA}
    for pid in ctx["prods"].values():
        print("del product", requests.delete(f"{API}/products/{pid}", headers=ah, timeout=30).status_code)
    for rid in ctx["reqs"]:
        DB.discount_requests.delete_one({"id": rid})
    uid = ctx["uid"]
    DB.individual_prices.delete_many({"user_id": uid})
    DB.carts.delete_one({"user_id": uid})
    DB.notifications.delete_many({"user_id": uid})
    print("del user", DB.users.delete_one({"id": uid}).deleted_count)
