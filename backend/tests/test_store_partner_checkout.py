"""Explicitly opt-in local replica-set regression suite. No network services or credentials required."""
import asyncio
import os
import unittest
from uuid import uuid4


@unittest.skipUnless(os.environ.get("AVOPT_TEST_PARTNER_CHECKOUT") == "local", "isolated MongoDB test only")
class StorePartnerCheckoutTests(unittest.TestCase):
    def test_real_checkout_auth_and_settlement(self):
        asyncio.run(self.run_checkout())

    async def run_checkout(self):
        from fastapi import HTTPException, Request, Response
        from database import db, client, get_current_user, hash_password
        from models import UserLogin
        from routes.auth import login
        from routes.admin import update_order_status
        from routes.partner_club import quote, create_order
        from routes.orders import _build_cart
        from routes.returns import admin_partner_return
        from routes.rewards import my_rewards, cashback_access
        assert os.environ["DB_NAME"].startswith("avopt_checkout_test_")
        from urllib.parse import urlparse
        assert urlparse(os.environ["MONGO_URL"]).hostname in ("127.0.0.1","localhost")
        def request(path,token=None):
            return Request({"type":"http","path":path,"query_string":b"","headers":
                [(b"authorization",("Bearer "+token).encode())] if token else [],"scheme":"https","server":("localhost",443),"client":("127.0.0.1",1)})
        async def sign(identity,password):
            return await login(UserLogin(email=identity,password=password),Response(),request("/api/auth/login"))
        uid=str(uuid4())
        user={"id":uid,"name":"QA","email":"legacy@example.test","login":"handle","role":"user","password":hash_password("one"),"individual_discount":10}
        await db.users.insert_one(user.copy())
        await db.users.insert_one({"id":"literal","email":"part-legacy@example.test","name":"Literal","password":hash_password("two"),"role":"user"})
        await db.partner_members.insert_one({"_id":uid,"partner_enabled":True,"ever_partner":True,"access_epoch":3,
            "reward_system":"points","markup":{"type":"percent","value":50}})
        self.assertEqual((await sign("handle","one"))["user"]["role"],"user")
        self.assertEqual((await sign("part-legacy@example.test","two"))["user"]["id"],"literal")
        self.assertEqual((await sign("part-legacy@example.test","one"))["user"]["role"],"partner")
        signed=await sign("part-handle","one")
        member=await get_current_user(request("/api/partner/profile",signed["token"]),None)
        self.assertTrue(member["partner_mode"])
        with self.assertRaises(HTTPException):
            await cashback_access({"id":"literal"})
        await db.products.insert_one({"id":"sku","name":"Part","article":"SKU","price":100.0,"min_price":50,"stock":2})
        await db.stock_levels.insert_one({"product_id":"sku","warehouse_id":"wh","quantity":2})
        await db.warehouses.insert_one({"id":"wh","name":"Warehouse"})
        await db.carts.insert_one({"user_id":uid,"items":[{"product_id":"sku","quantity":1}]})
        cart = await _build_cart(user)
        self.assertEqual(cart["items"][0]["price"],135)
        self.assertTrue(all(k not in cart["items"][0] for k in ("markup_amount","base_price","terms")))
        data={"delivery_method":"pickup","full_name":"Closed recipient","address":"Closed delivery address",
              "phone":"Closed number","note":"Closed instruction","items":[{"product_id":"sku","quantity":2}]}
        q=await quote(data, member)
        self.assertEqual((q["total"],q["base_total"],q["markup_total"],q["base_reward"]),(270,180,90,18))
        body={**data,"quote_token":q["quote_token"],"expected_total":270,"request_id":str(uuid4())}
        order=await create_order(body, member)
        self.assertEqual((await create_order(body,member))["id"],order["id"])
        native=await db.orders.find_one({"id":order["id"]})
        self.assertEqual(native["items"][0]["price"],135)
        self.assertNotIn("partner_income",str(native))
        self.assertNotIn("Closed",str(native))
        self.assertEqual(native["full_name"],user["name"])
        self.assertEqual((await db.carts.find_one({"user_id":uid}))["items"][0]["quantity"],1)
        admin={"id":"operator","name":"Operator","role":"admin"}
        await update_order_status(order["id"],"completed",admin)
        self.assertEqual((await my_rewards(user))["points"],18)
        request_id=str(uuid4())
        await admin_partner_return(order["id"],{"sku":1},request_id,admin,items_by_line={"line-1":1})
        await admin_partner_return(order["id"],{"sku":1},request_id,admin,items_by_line={"line-1":1})
        self.assertEqual((await my_rewards(user))["points"],9)
        self.assertEqual((await db.products.find_one({"id":"sku"}))["stock"],1)
        await db.partner_members.update_one({"_id":uid},{"$set":{"partner_enabled":False},"$inc":{"access_epoch":1}})
        with self.assertRaises(HTTPException) as expired:
            await get_current_user(request("/api/partner/profile",signed["token"]),None)
        self.assertEqual(expired.exception.status_code,401)


@unittest.skipUnless(os.environ.get("AVOPT_TEST_PARTNER_CHECKOUT")=="standalone","isolated standalone Mongo only")
class StandaloneCheckoutTests(unittest.TestCase):
    def test_public_checkout_and_partner_refusal(self):
        asyncio.run(self.run_orders())

    async def run_orders(self):
        from urllib.parse import urlparse
        from models import OrderCreate
        from database import db
        from fastapi import HTTPException
        from routes.orders import create_order
        self.assertTrue(os.environ["DB_NAME"].startswith("avopt_checkout_test_"))
        self.assertIn(urlparse(os.environ["MONGO_URL"]).hostname,("127.0.0.1","localhost"))
        user={"id":"ordinary","name":"Buyer","region":"","role":"user"}
        await db.users.insert_one(user.copy())
        await db.products.insert_one({"id":"sku","name":"Part","article":"ABC","price":100,"stock":3})
        await db.stock_levels.insert_one({"product_id":"sku","warehouse_id":"wh","quantity":3})
        await db.carts.insert_one({"user_id":user["id"],"items":[{"product_id":"sku","quantity":1}]})
        data=OrderCreate(full_name="Buyer",address="",phone="",delivery_method="pickup",request_id=str(uuid4()))
        order=await create_order(data,user)
        self.assertEqual(order["total"],100)
        self.assertEqual((await create_order(data,user))["id"],order["id"])
        self.assertEqual(await db.orders.count_documents({}),1)
        await db.partner_members.insert_one({"_id":user["id"],"partner_enabled":True})
        await db.carts.update_one({"user_id":user["id"]},{"$set":{"items":[{"product_id":"sku","quantity":1}]}})
        with self.assertRaises(HTTPException):
            await create_order(data.model_copy(update={"request_id":str(uuid4())}),user)
        self.assertEqual(await db.orders.count_documents({}),1)
        self.assertEqual((await db.products.find_one({"id":"sku"}))["stock"],2)
