"""Integration regression for one isolated Mongo replica set.

Set AVOPT_TEST_PARTNER_MONGO to an expendable LOCAL replica set. Each run creates a unique test database.
"""
import asyncio
import os
import unittest
from uuid import uuid4
from unittest.mock import patch

from fastapi import HTTPException


@unittest.skipUnless(os.getenv("AVOPT_TEST_PARTNER_MONGO"), "Local MongoDB replica set required")
class PrivateFinance(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        from motor.motor_asyncio import AsyncIOMotorClient
        from routes import partner_club
        import partner_service
        uri=os.environ["AVOPT_TEST_PARTNER_MONGO"]
        self.assertRegex(uri,r"^mongodb://(127\.0\.0\.1|localhost):[0-9]+/")
        self.client=AsyncIOMotorClient(uri)
        self.db=self.client["test_partner_"+uuid4().hex]
        self.ps=partner_service
        self.api=partner_club
        self.owner={"id":"acct","role":"user","partner_mode":True,"name":"Совладелец","manager_id":"m"}
        self.manager={"id":"m","role":"manager","name":"Менеджер"}
        for module,field,value in [(partner_club,"db",self.db),(partner_service,"db",self.db),(partner_service,"client",self.client)]:
            self.enterContext(patch.object(module,field,value))
        await self.db.users.insert_many([self.owner.copy(),self.manager.copy(),{"id":"outsider","role":"user"}])
        self.admin={"id":"staff","name":"Админ","role":"admin"}
        await self.api.update_member("acct",{"partner_enabled":True},self.admin)
        self.member=await self.ps.get_member("acct")

    async def asyncTearDown(self):
        await self.client.drop_database(self.db.name)
        self.client.close()

    async def new_order(self,system="cashback"):
        m={**self.member,"reward_system":system,"markup":{"type":"amount","value":20}}
        unit=self.ps.unit_terms(m,"p",100)
        self.assertEqual(unit["final_price"],120)
        items=[dict(**unit,product_id="p",name="Фильтр",quantity=3,total=345)]
        oid=uuid4().hex
        await self.db.orders.insert_one({"id":oid,"user_id":"acct","total":345,"ozon_certificate_issued":system=="ozon"})
        await self.ps.save_snapshot(oid,"acct",items)
        return oid

    async def test_payout_reservation_return_and_retry(self):
        oid=await self.new_order()
        await asyncio.gather(*[self.ps.settle_order(oid,"done","complete") for _ in range(2)])
        self.assertEqual((await self.api.earnings(self.owner))["available"],52.50)
        claim=dict(amount=32.50,method="cash",request_id="one")
        p=await self.api.request_payout(claim,self.owner)
        self.assertEqual(p,await self.api.request_payout(claim,self.owner))
        await self.api.update_payout(p["id"],{"status":"approved"},self.admin)
        await self.api.update_payout(p["id"],{"status":"paid"},self.admin)
        await self.ps.settle_order(oid,"ret1","return",{"p":1},items_by_line={"line-1":1})
        await self.ps.settle_order(oid,"ret1","return",{"p":1})
        s=await self.api.statement(oid,self.owner)
        self.assertEqual((s["paid"],s["adjustments"],s["balance_contribution"]),(32.50,-17.50,2.50))
        with self.assertRaises(HTTPException):
            await self.api.statement(oid,{"id":"outsider"})
        with self.assertRaises(HTTPException):
            await self.api.request_payout(dict(claim,request_id="two",amount=3),self.owner)
        self.assertNotIn("partner_income",(await self.api.invoice(oid,self.owner))["items"][0])
        self.assertEqual((await self.db.users.find_one({"id":"acct"})).get("balance",0),0)

    async def test_points_partial_fulfilment_replay_and_full_reversal(self):
        oid=await self.new_order("points")
        await self.ps.settle_order(oid,"part","complete",{"p":1})
        await self.ps.settle_order(oid,"part2","complete",{"p":2})
        await self.ps.settle_order(oid,"part","complete",{"p":1})
        await self.ps.settle_order(oid,"part2","complete",{"p":2})
        await self.ps.settle_order(oid,"full","complete",{"p":3})
        await self.ps.settle_order(oid,"full","complete",{"p":3})
        point={"user_id":"acct","program_id":"partner_rewards"}
        self.assertEqual((await self.db.bonus_progress.find_one(point))["current_amount"],30)
        self.assertEqual((await self.api.earnings(self.owner))["available"],22.50)
        await self.ps.settle_order(oid,"ret","return",{"p":3})
        self.assertEqual((await self.db.bonus_progress.find_one(point))["current_amount"],0)
        self.assertEqual((await self.api.earnings(self.owner))["available"],0)
        oid=await self.new_order("ozon")
        await self.ps.settle_order(oid,"done","complete")
        self.assertEqual((await self.db.orders.find_one({"id":oid}))["ozon_certificate"],30)

    async def test_races_and_isolation(self):
        oid=await self.new_order()
        await self.ps.settle_order(oid,"done","complete")
        attempts=await asyncio.gather(*[self.api.request_payout({"amount":50,"method":"cash","request_id":str(i)},self.owner) for i in range(2)],return_exceptions=True)
        self.assertEqual(sum(isinstance(x,dict) for x in attempts),1)
        self.assertEqual(sum(isinstance(x,HTTPException) for x in attempts),1)
        await self.api.send_support({"text":"Заказ готов?"},self.owner)
        key=(await self.api.conversations(self.manager))[0]["id"]
        await self.api.reply(key,{"text":"Готов"},self.manager)
        self.assertEqual(len((await self.api.support(self.owner))["messages"]),2)
        with self.assertRaises(HTTPException):
            await self.api.messages(key,{"id":"outsider","role":"manager"})
        await self.db.users.update_one({"id":"acct"},{"$set":{"manager_id":None}})
        with self.assertRaises(HTTPException):
            await self.api.messages(key,self.manager)
        with self.assertRaises(HTTPException):
            await self.api.club({**self.owner,"partner_mode":False})
        await self.api.update_member("acct",{"partner_enabled":False},self.admin)
        with self.assertRaises(HTTPException):
            await self.api.club(self.owner)
