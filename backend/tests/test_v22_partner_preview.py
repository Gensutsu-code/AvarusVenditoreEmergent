# v22 preview: targeted API checks for partner club (P01/P03/P05/P06/P08/P09), finder handoff (C07), revocation, isolation
import os, sys, uuid, json, subprocess
import pytest, requests

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL').rstrip('/')
P1 = ("part-test.client@avarus.ru", "TestClient_Pw_9x")
P1_PLAIN = ("test.client@avarus.ru", "TestClient_Pw_9x")
P2 = ("part-0x0errorr@gmail.com", "admin123")
CLIENT = ("user@demo.com", "demo123")
MANAGER = ("test.manager@avarus.ru", "Tm-O56Zj6qYd0X3")
SECRET_KEYS = ("markup_amount", "partner_income", "markup_rule", "base_reward", "markup_share_percent", "private_balance", "has_custom_markup")


def login(cred):
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": cred[0], "password": cred[1]})
    assert r.status_code == 200, (cred[0], r.status_code, r.text[:200])
    return s, r.json()


@pytest.fixture(scope="module")
def admin():
    subprocess.run([sys.executable, "/app/backend/tests/make_admin_token.py"], check=True, capture_output=True)
    s = requests.Session()
    s.cookies.set("access_token", open("/tmp/admin_token.txt").read().strip(), domain=BASE_URL.split("//")[1])
    assert s.get(f"{BASE_URL}/api/auth/me").json().get("role") == "admin"
    return s


@pytest.fixture(scope="module")
def p1():
    return login(P1)[0]


@pytest.fixture(scope="module")
def p1_catalog(p1):
    r = p1.get(f"{BASE_URL}/api/partner/catalog")
    assert r.status_code == 200
    return r.json()


def has_secret(obj):
    txt = json.dumps(obj, ensure_ascii=False)
    return [k for k in SECRET_KEYS if f'"{k}"' in txt]


# P01 login prefix
class TestLogin:
    def test_part_prefix_opens_partner(self, p1):
        r = p1.get(f"{BASE_URL}/api/partner/profile")
        assert r.status_code == 200 and r.json()["partner_enabled"] is True

    def test_plain_login_not_partner(self):
        s, _ = login(P1_PLAIN)
        assert s.get(f"{BASE_URL}/api/partner/profile").status_code == 403

    def test_non_member_part_prefix_rejected(self):
        r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": "part-user@demo.com", "password": "demo123"})
        assert r.status_code in (401, 403), r.status_code


# P05 control calculation (pure function, same code as server) and P03 with real product
class TestMath:
    def test_control_calc_unit_terms(self):
        sys.path.insert(0, "/app/backend")
        os.environ.setdefault("MONGO_URL", "mongodb://x")
        import partner_service as ps
        m = {"partner_enabled": True, "reward_system": "cashback", "markup": {"type": "fixed", "value": 2000}, "products": {}, "effective_terms": {}}
        u = ps.unit_terms(m, "x", 10000)
        print("CASHBACK", u["final_price"], u["markup_amount"], u["partner_income"], u["base_reward"])
        assert u["final_price"] == 12000 and u["partner_income"] == 1000 and u["base_reward"] == 1000
        m["reward_system"] = "points"
        u = ps.unit_terms(m, "x", 10000)
        print("POINTS", u["partner_income"], u["base_reward"])
        assert u["partner_income"] == 1000
        m["markup"] = {"type": "percent", "value": 0}
        assert ps.unit_terms(m, "x", 10000)["partner_income"] == 0

    def test_real_product_markup_and_other_clients_unchanged(self, p1, p1_catalog):
        prod = next(p for p in p1_catalog if p["base_price"] >= 1000 and not p["has_custom_markup"])
        pid = prod["id"]
        client, _ = login(CLIENT)
        before_client = client.get(f"{BASE_URL}/api/products/{pid}").json().get("price")
        r = p1.put(f"{BASE_URL}/api/partner/pricing", json={"product_id": pid, "type": "amount", "value": 500})
        try:
            assert r.status_code == 200, r.text
            row = next(p for p in p1.get(f"{BASE_URL}/api/partner/catalog").json() if p["id"] == pid)
            print("REAL", pid, row["base_price"], row["markup_amount"], row["final_price"], row["partner_income"], row["base_reward"], row["reward_system"])
            assert row["final_price"] == round(row["base_price"] + 500, 2)
            assert row["partner_income"] == 250
            q = p1.post(f"{BASE_URL}/api/partner/quote", json={"lines": [{"product_id": pid, "quantity": 1}], "items": [{"product_id": pid, "quantity": 1}]})
            print("QUOTE", q.status_code, q.text[:400])
            after_client = client.get(f"{BASE_URL}/api/products/{pid}").json().get("price")
            assert before_client == after_client
            pub = requests.get(f"{BASE_URL}/api/products/{pid}").json()
            assert not has_secret(pub)
        finally:
            p1.put(f"{BASE_URL}/api/partner/pricing", json={"product_id": pid, "type": "inherit"})


# P08 bulk preview/apply
class TestBulk:
    def test_bulk_preview_no_change_and_stale_token(self, p1, p1_catalog):
        ids = [p["id"] for p in p1_catalog if not p["has_custom_markup"]][:3]
        r = p1.post(f"{BASE_URL}/api/partner/pricing/bulk-preview", json={"product_ids": ids, "type": "percent", "value": 5})
        assert r.status_code == 200, r.text
        v = r.json()
        assert len(v["rows"]) == 3 and all(x["next"] >= x["previous"] for x in v["rows"])
        assert p1.get(f"{BASE_URL}/api/partner/pricing").json()["products"].keys().isdisjoint(ids)
        assert p1.post(f"{BASE_URL}/api/partner/pricing/bulk-preview", json={"product_ids": [], "type": "percent", "value": 5}).status_code == 422
        stale = p1.post(f"{BASE_URL}/api/partner/pricing/bulk-apply", json={"product_ids": ids, "type": "percent", "value": 6, "preview_token": v["preview_token"], "request_id": str(uuid.uuid4())})
        assert stale.status_code == 409
        rid = str(uuid.uuid4())
        body = {"product_ids": ids, "type": "percent", "value": 5, "preview_token": v["preview_token"], "request_id": rid}
        try:
            a = p1.post(f"{BASE_URL}/api/partner/pricing/bulk-apply", json=body)
            b = p1.post(f"{BASE_URL}/api/partner/pricing/bulk-apply", json=body)
            assert a.status_code == 200 and b.status_code == 200 and a.json() == b.json(), (a.text, b.text)
        finally:
            for pid in ids:
                p1.put(f"{BASE_URL}/api/partner/pricing", json={"product_id": pid, "type": "inherit"})


# P06 payouts idempotent
class TestPayout:
    def test_duplicate_payout_single(self, p1, admin):
        e = p1.get(f"{BASE_URL}/api/partner/earnings").json()
        print("EARNINGS", {k: e.get(k) for k in ("available", "reserved", "paid", "accrued")})
        if not e.get("available") or e["available"] < 1:
            pytest.skip("no available balance")
        rid = str(uuid.uuid4())
        body = {"amount": 1, "method": "cash", "request_id": rid}
        a = p1.post(f"{BASE_URL}/api/partner/payouts", json=body)
        b = p1.post(f"{BASE_URL}/api/partner/payouts", json=body)
        assert a.status_code == 200 and b.status_code == 200 and a.json()["id"] == b.json()["id"]
        e2 = p1.get(f"{BASE_URL}/api/partner/earnings").json()
        print("AFTER", {k: e2.get(k) for k in ("available", "reserved")})
        assert round(e["available"] - e2["available"], 2) == 1
        rj = admin.post(f"{BASE_URL}/api/admin/partner/payouts/{a.json()['id']}/status", json={"status": "rejected"})
        assert rj.status_code == 200, rj.text
        e3 = p1.get(f"{BASE_URL}/api/partner/earnings").json()
        assert e3["available"] == e["available"]


# P09 confidentiality
class TestConfidential:
    def test_public_and_normal_and_manager(self, p1_catalog):
        pid = p1_catalog[0]["id"]
        assert not has_secret(requests.get(f"{BASE_URL}/api/products?limit=20").json())
        s, me = login(P1_PLAIN)
        assert not has_secret(me) and not has_secret(s.get(f"{BASE_URL}/api/auth/me").json())
        assert not has_secret(s.get(f"{BASE_URL}/api/products/{pid}").json())
        assert not has_secret(s.get(f"{BASE_URL}/api/orders").json())
        m, _ = login(MANAGER)
        for path in ("/api/manager/clients", "/api/manager/orders", "/api/manager/conversations"):
            r = m.get(f"{BASE_URL}{path}")
            print(path, r.status_code, has_secret(r.json()) if r.status_code == 200 else "")
            if r.status_code == 200:
                assert not has_secret(r.json()), path
        assert m.get(f"{BASE_URL}/api/admin/partner/members").status_code in (401, 403)
        assert m.get(f"{BASE_URL}/api/partner/earnings").status_code in (401, 403)


# P02 isolation partner1/partner2
class TestIsolation:
    def test_p2_cannot_read_p1_orders(self, p1):
        p2, _ = login(P2)
        o1 = p1.get(f"{BASE_URL}/api/partner/orders").json()
        rows = o1 if isinstance(o1, list) else o1.get("items", o1.get("rows", []))
        print("P1 orders", len(rows))
        o2 = p2.get(f"{BASE_URL}/api/partner/orders").json()
        rows2 = o2 if isinstance(o2, list) else o2.get("items", o2.get("rows", []))
        assert not {r.get("id") for r in rows} & {r.get("id") for r in rows2}
        if rows:
            assert p2.get(f"{BASE_URL}/api/partner/orders/{rows[0]['id']}").status_code == 404
            assert p2.get(f"{BASE_URL}/api/partner/orders/{rows[0]['id']}/statement").status_code == 404


# P01 revoke closes server access for an open session, then re-enable
class TestRevoke:
    def test_revoke_and_restore(self, admin):
        s, data = login(P1)
        uid = s.get(f"{BASE_URL}/api/auth/me").json()["id"]
        assert s.get(f"{BASE_URL}/api/partner/profile").status_code == 200
        r = admin.patch(f"{BASE_URL}/api/admin/partner/members/{uid}", json={"partner_enabled": False})
        try:
            assert r.status_code == 200, r.text
            assert s.get(f"{BASE_URL}/api/partner/profile").status_code in (401, 403)
            assert requests.post(f"{BASE_URL}/api/auth/login", json={"email": P1[0], "password": P1[1]}).status_code in (401, 403)
            s2, _ = login(P1_PLAIN)
            assert s2.get(f"{BASE_URL}/api/auth/me").status_code == 200
        finally:
            rr = admin.patch(f"{BASE_URL}/api/admin/partner/members/{uid}", json={"partner_enabled": True})
            assert rr.status_code == 200 and rr.json()["partner_enabled"] is True
            print("restored reward_system", rr.json().get("reward_system"))
        assert login(P1)[0].get(f"{BASE_URL}/api/partner/profile").status_code == 200


# P03/P05/P06/P07 end-to-end partner order: quote -> order -> invoice -> complete -> earnings -> partial return -> payout dup -> reject
class TestOrderFlow:
    def test_order_flow(self, p1, p1_catalog, admin):
        prod = next(p for p in p1_catalog if p["in_stock"] and (p.get("stock") or 0) >= 3 and 500 <= p["base_price"] <= 20000)
        pid, base = prod["id"], prod["base_price"]
        e0 = p1.get(f"{BASE_URL}/api/partner/earnings").json()
        body = {"items": [{"product_id": pid, "quantity": 2, "markup_type": "amount", "markup_value": 500}],
                "full_name": "TEST_partner client", "phone": "+70000000000", "address": "TEST address",
                "delivery_method": "pickup", "payment_method": "cash", "request_id": str(uuid.uuid4())}
        q = p1.post(f"{BASE_URL}/api/partner/quote", json=body)
        assert q.status_code == 200, q.text
        qj = q.json()
        print("QUOTE", {k: qj.get(k) for k in ("goods_total", "total", "partner_income", "base_reward", "reward_system")})
        o = p1.post(f"{BASE_URL}/api/partner/orders", json={**body, "quote_token": qj["quote_token"], "expected_total": qj["total"]})
        assert o.status_code == 200, o.text
        order = o.json()
        dup = p1.post(f"{BASE_URL}/api/partner/orders", json={**body, "quote_token": qj["quote_token"], "expected_total": qj["total"]})
        assert dup.status_code == 200 and dup.json()["id"] == order["id"]
        oid = order["id"]
        print("ORDER", oid, order.get("order_number"), order["items"][0].get("price"), order["items"][0].get("base_price"), order["items"][0].get("partner_income"))
        assert order["items"][0]["price"] == round(base + 500, 2)
        inv = p1.get(f"{BASE_URL}/api/partner/orders/{oid}/invoice").json()
        assert inv["items"][0]["price"] == round(base + 500, 2) and not has_secret(inv)
        # normal shop view of same order must not expose markup
        s, _ = login(P1_PLAIN)
        print("NORMAL ORDERS secret keys:", has_secret(s.get(f"{BASE_URL}/api/orders").json()))
        c = admin.post(f"{BASE_URL}/api/admin/partner/orders/{oid}/complete", json={})
        assert c.status_code == 200, c.text
        e1 = p1.get(f"{BASE_URL}/api/partner/earnings").json()
        print("EARN0", e0, "\nEARN1", e1)
        st = p1.get(f"{BASE_URL}/api/partner/orders/{oid}/statement")
        print("STATEMENT", st.status_code, st.text[:600])
        line_id = order["items"][0]["line_id"]
        r = admin.post(f"{BASE_URL}/api/admin/partner/orders/{oid}/return", json={"items": [{"line_id": line_id, "quantity": 1}], "request_id": str(uuid.uuid4())})
        print("RETURN", r.status_code, r.text[:200])
        e2 = p1.get(f"{BASE_URL}/api/partner/earnings").json()
        print("EARN2", e2)
        rid = str(uuid.uuid4())
        pb = {"amount": 100, "method": "card", "last4": "1234", "request_id": rid}
        a = p1.post(f"{BASE_URL}/api/partner/payouts", json=pb)
        b = p1.post(f"{BASE_URL}/api/partner/payouts", json=pb)
        print("PAYOUT", a.status_code, b.status_code, a.text[:150])
        assert a.status_code == 200 and b.json()["id"] == a.json()["id"]
        e3 = p1.get(f"{BASE_URL}/api/partner/earnings").json()
        print("EARN3", e3)
        assert round(e2["available"] - e3["available"], 2) == 100 and round(e3["reserved"] - e2["reserved"], 2) == 100
        assert p1.post(f"{BASE_URL}/api/orders", json={"payment_method": "partner_balance"}).status_code != 200
        rj = admin.post(f"{BASE_URL}/api/admin/partner/payouts/{a.json()['id']}/status", json={"status": "rejected"})
        assert rj.status_code == 200, rj.text
        e4 = p1.get(f"{BASE_URL}/api/partner/earnings").json()
        assert e4["available"] == e2["available"] and e4["reserved"] == e2["reserved"]
        p2, _ = login(P2)
        assert p2.get(f"{BASE_URL}/api/partner/orders/{oid}").status_code == 404
        print("CREATED ORDER", oid)
