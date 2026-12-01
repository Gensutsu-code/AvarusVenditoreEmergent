# Helper for iter133 UI tests: `setup` creates TEST_ users/products and prints tokens; `cleanup` deletes them by id.
import json, os, sys, time, uuid
from pathlib import Path
import jwt, requests
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(Path(__file__).parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).parents[1] / ".env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
DB = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
CTX = Path("/tmp/ws_ctx.json")


def tok(uid):
    u = DB.users.find_one({"id": uid}, {"auth_version": 1})
    return jwt.encode({"user_id": uid, "auth_version": (u or {}).get("auth_version", 0), "exp": time.time() + 8 * 3600},
                      os.environ["JWT_SECRET"], algorithm="HS256")


if sys.argv[1] == "setup":
    admin = DB.users.find_one({"email": "admin@avarus.ru"}, {"id": 1})
    ah = {"Authorization": f"Bearer {tok(admin['id'])}"}
    sfx = uuid.uuid4().hex[:6]
    ctx = {"sfx": sfx, "users": {}, "prods": {}, "tokens": {"admin": tok(admin["id"])}}
    for kind in ("wholesale", "retail"):
        uid = str(uuid.uuid4())
        DB.users.insert_one({"id": uid, "email": f"test_ui_{kind}_{sfx}@example.com", "name": f"TEST_UI_{kind}_{sfx}", "role": "user",
                             "customer_status": kind, "created_at": "2026-12-01T00:00:00+00:00", "balance": 0})
        ctx["users"][kind] = uid
        ctx["tokens"][kind] = tok(uid)
    for key, body in {"wp": {"price": 60000, "wholesale_price": 45000}, "nowp": {"price": 30000}}.items():
        r = requests.post(f"{API}/products", headers=ah, timeout=30,
                          json={"name": f"TEST_UI_{key}_{sfx}", "article": f"TEST-UI-{key}-{sfx}", "stock": 50, **body})
        r.raise_for_status()
        ctx["prods"][key] = r.json()["id"]
    CTX.write_text(json.dumps(ctx))
    print(json.dumps(ctx))
else:
    ctx = json.loads(CTX.read_text())
    ah = {"Authorization": f"Bearer {ctx['tokens']['admin']}"}
    for pid in ctx["prods"].values():
        print("del product", requests.delete(f"{API}/products/{pid}", headers=ah, timeout=30).status_code)
    for uid in ctx["users"].values():
        DB.cart_discount_requests.delete_many({"user_id": uid})
        DB.carts.delete_one({"user_id": uid})
        DB.favorites.delete_many({"user_id": uid})
        print("del user", DB.users.delete_one({"id": uid}).deleted_count)
