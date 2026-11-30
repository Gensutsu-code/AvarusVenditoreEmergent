# Client settings panel (CRM card): managers-brief, partner access, manager_name, per-section saves on user@demo.com with full restore
import os
import time
import jwt
import pytest
import requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv('/app/backend/.env')
load_dotenv('/app/frontend/.env')
BASE_URL = os.environ['REACT_APP_BACKEND_URL'].rstrip('/')
API = f"{BASE_URL}/api"
DEMO = "user@demo.com"
FIELDS = ["role", "customer_status", "blocked", "individual_discount", "delivery_cost", "manager_id",
          "credit_limit", "credit_term_days", "credit_status", "reward_system"]


@pytest.fixture(scope="module")
def mdb():
    return MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]


@pytest.fixture(scope="module")
def admin(mdb):
    a = mdb.users.find_one({"email": "admin@avarus.ru"}, {"_id": 0, "id": 1, "auth_version": 1})
    payload = {"user_id": a["id"], "exp": time.time() + 3600}
    if a.get("auth_version") is not None:
        payload["auth_version"] = a["auth_version"]
    s = requests.Session()
    s.cookies.set("access_token", jwt.encode(payload, os.environ["JWT_SECRET"], algorithm="HS256"))
    return s


@pytest.fixture(scope="module")
def manager():
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": "test.manager@avarus.ru", "password": "Tm-O56Zj6qYd0X3"})
    if r.status_code != 200:
        pytest.skip(f"manager login failed {r.status_code}")
    tok = r.json().get("access_token") or r.json().get("token")
    if tok:
        s.headers["Authorization"] = f"Bearer {tok}"
    return s


@pytest.fixture(scope="module")
def demo(mdb):
    u = mdb.users.find_one({"email": DEMO}, {"_id": 0})
    orig = {k: u.get(k, "<ABSENT>") for k in FIELDS}
    had_member = mdb.partner_members.find_one({"_id": u["id"]}) is not None
    yield u
    # restore exactly
    st, un = {}, {}
    for k, v in orig.items():
        (un.__setitem__(k, "") if v == "<ABSENT>" else st.__setitem__(k, v))
    upd = {}
    if st: upd["$set"] = st
    if un: upd["$unset"] = un
    mdb.users.update_one({"id": u["id"]}, upd)
    if not had_member:
        mdb.partner_members.delete_one({"_id": u["id"]})
    now = mdb.users.find_one({"id": u["id"]}, {"_id": 0})
    assert {k: now.get(k, "<ABSENT>") for k in FIELDS} == orig


def _get_user(admin, uid):
    r = admin.get(f"{API}/admin/users", params={"search": DEMO})
    assert r.status_code == 200
    data = r.json()
    items = data if isinstance(data, list) else data.get("users") or data.get("items")
    return next(x for x in items if x["id"] == uid)


def test_managers_brief_admin(admin):
    r = admin.get(f"{API}/admin/managers-brief")
    assert r.status_code == 200
    lst = r.json()
    assert isinstance(lst, list) and lst and all({"id", "name", "email"} >= set(m) for m in lst)
    assert all("_id" not in m and "password" not in m for m in lst)


def test_admin_users_manager_name(admin, demo, mdb):
    u = _get_user(admin, demo["id"])
    assert "manager_name" in u
    if demo.get("manager_id"):
        m = mdb.users.find_one({"id": demo["manager_id"]}, {"name": 1})
        assert u["manager_name"] == (m or {}).get("name")


def test_partner_access_get(admin, demo):
    r = admin.get(f"{API}/admin/partner/members/{demo['id']}/access")
    assert r.status_code == 200 and r.json() == {"partner_enabled": False}


def test_non_admin_403(manager, demo):
    assert manager.get(f"{API}/admin/managers-brief").status_code == 403
    assert manager.get(f"{API}/admin/partner/members/{demo['id']}/access").status_code == 403


def test_unauth_401():
    assert requests.get(f"{API}/admin/managers-brief").status_code in (401, 403)
    assert requests.get(f"{API}/admin/partner/members/x/access").status_code in (401, 403)


def test_status_and_conditions_persist(admin, demo):
    uid = demo["id"]
    r = admin.put(f"{API}/admin/users/{uid}", json={"role": "user", "customer_status": "retail"})
    assert r.status_code == 200, r.text
    r = admin.put(f"{API}/admin/users/{uid}", json={"individual_discount": 7.5, "delivery_cost": None})
    assert r.status_code == 200, r.text
    u = _get_user(admin, uid)
    assert u["customer_status"] == "retail" and u["individual_discount"] == 7.5 and u.get("delivery_cost") is None
    assert admin.put(f"{API}/admin/users/{uid}", json={"individual_discount": 150}).status_code == 400


def test_credit_and_rewards_persist(admin, demo):
    uid = demo["id"]
    assert admin.put(f"{API}/admin/credit/{uid}/set-limit", json={"limit": 12345, "term_days": 21}).status_code == 200
    assert admin.put(f"{API}/admin/rewards/users/{uid}", json={"reward_system": "points"}).status_code == 200
    u = _get_user(admin, uid)
    assert u["credit_limit"] == 12345 and u["credit_term_days"] == 21 and u["reward_system"] == "points"
    assert admin.put(f"{API}/admin/rewards/users/{uid}", json={"reward_system": "bogus"}).status_code == 400


def test_manager_assign_unassign(admin, demo):
    uid = demo["id"]
    mgrs = admin.get(f"{API}/admin/managers-brief").json()
    other = next((m for m in mgrs if m["id"] != demo.get("manager_id")), mgrs[0])
    assert admin.post(f"{API}/admin/staff/{other['id']}/clients", json={"user_id": uid, "include_past_orders": False}).status_code == 200
    u = _get_user(admin, uid)
    assert u["manager_id"] == other["id"] and u["manager_name"] == other["name"]
    assert admin.delete(f"{API}/admin/staff/{other['id']}/clients/{uid}").status_code == 200
    u = _get_user(admin, uid)
    assert u["manager_id"] is None and u["manager_name"] is None


def test_partner_toggle(admin, demo):
    uid = demo["id"]
    r = admin.patch(f"{API}/admin/partner/members/{uid}", json={"partner_enabled": True})
    assert r.status_code == 200, r.text
    assert admin.get(f"{API}/admin/partner/members/{uid}/access").json()["partner_enabled"] is True
    r = admin.patch(f"{API}/admin/partner/members/{uid}", json={"partner_enabled": False})
    assert r.status_code == 200, r.text
    assert admin.get(f"{API}/admin/partner/members/{uid}/access").json()["partner_enabled"] is False
