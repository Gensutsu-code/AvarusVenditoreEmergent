# Crypto payment removal (v23): endpoints gone, topup/order with crypto rejected, settings/terms clean.
import os
import time
import jwt
import pytest
import requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
load_dotenv("/app/frontend/.env")
BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")


@pytest.fixture(scope="module")
def mdb():
    return MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def _token(u):
    return jwt.encode({"user_id": u["id"], "auth_version": u.get("auth_version", 0), "exp": time.time() + 3600},
                      os.environ["JWT_SECRET"], algorithm="HS256")


@pytest.fixture(scope="module")
def admin(mdb):
    s = requests.Session()
    s.cookies.set("access_token", _token(mdb.users.find_one({"email": "admin@avarus.ru"})))
    return s


@pytest.fixture(scope="module")
def client2(mdb):
    s = requests.Session()
    s.cookies.set("access_token", _token(mdb.users.find_one({"email": "test.client@avarus.ru"})))
    return s


@pytest.fixture(scope="module")
def client(mdb):
    s = requests.Session()
    s.cookies.set("access_token", _token(mdb.users.find_one({"email": "user@demo.com"})))
    return s


@pytest.mark.parametrize("method,path", [
    ("get", "/api/crypto-wallets"), ("get", "/api/crypto/chains"),
    ("get", "/api/admin/crypto-wallets"), ("get", "/api/admin/crypto/settings"),
    ("post", "/api/payments/crypto/submit"), ("post", "/api/user/balance/confirm-crypto"),
])
def test_crypto_endpoints_gone(admin, method, path):
    r = getattr(admin, method)(BASE_URL + path, json={})
    assert r.status_code in (404, 405), (path, r.status_code, r.text[:200])


def test_topup_crypto_rejected(client):
    r = client.post(BASE_URL + "/api/user/balance/topup", json={"amount": 1000, "method": "crypto"})
    assert r.status_code == 400
    assert "способ" in r.json()["detail"].lower()


def test_payment_settings_no_crypto(admin):
    for p in ("/api/payment-settings", "/api/admin/payment-settings"):
        r = admin.get(BASE_URL + p)
        assert r.status_code == 200
        assert not [k for k in r.json() if "crypto" in k], r.json()


def test_terms_no_crypto(admin):
    r = requests.get(BASE_URL + "/api/terms")
    assert r.status_code == 200
    assert "криптовал" not in r.text.lower()


def test_order_crypto_rejected(client2, mdb):
    client = client2
    cart = client.get(BASE_URL + "/api/cart").json()
    added = None
    if not cart.get("items"):
        p = mdb.products.find_one({"stock": {"$gt": 0}, "is_active": {"$ne": False}}, {"_id": 0, "id": 1})
        r = client.post(BASE_URL + "/api/cart/add", json={"product_id": p["id"], "quantity": 1})
        assert r.status_code == 200, r.text
        added = p["id"]
    try:
        body = {"delivery_method": "pickup", "full_name": "TEST_crypto", "address": "-", "phone": "+70000000000",
                "payment_method": "crypto"}
        r = client.post(BASE_URL + "/api/orders", json=body)
        assert r.status_code == 400, r.text
        assert r.json()["detail"] == "Способ оплаты недоступен"
        r = client.post(BASE_URL + "/api/cart/preview", json=body)
        assert r.status_code == 400, r.text
        body2 = dict(body, payment_method="cash", payment_parts=[{"method": "crypto", "amount": 1}, {"method": "cash", "amount": 1}])
        r = client.post(BASE_URL + "/api/orders", json=body2)
        assert r.status_code == 400, r.text
        r = client.post(BASE_URL + "/api/cart/preview", json=dict(body, payment_method="usdt"))
        print("unknown method 'usdt' preview:", r.status_code, r.text[:300])
    finally:
        if added:
            client.delete(BASE_URL + f"/api/cart/{added}")


