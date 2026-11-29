"""Finder handoff contract. Runs with no MongoDB connection or external notifications."""
import base64
import io
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi import HTTPException
from PIL import Image
from pydantic import ValidationError

from routes import finder_handoff as finder


def jpeg_data():
    dest = io.BytesIO()
    Image.new("RGB", (15, 15), "white").save(dest, format="JPEG")
    return finder.PHOTO_PREFIX + base64.b64encode(dest.getvalue()).decode("ascii")


class FinderHandoffTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.client = {"id": "client", "role": "user", "manager_id": "staff", "name": "Клиент"}
        self.staff = {"id": "staff", "role": "manager"}
        self.db = SimpleNamespace(users=AsyncMock(), chat_messages=AsyncMock(), chats=AsyncMock())
        self.db.users.find_one.return_value = {"id": "staff", "name": "Менеджер"}
        self.db.chats.find_one.return_value = {"user_id": "client"}
        self.enterContext(patch.object(finder, "db", self.db))
        self.enterContext(patch.object(finder, "is_on", return_value=True))
        self.enterContext(patch.object(finder, "fsettings", return_value={"attachments_allowed": True}))

    async def test_send_uses_customer_garage_and_is_idempotent(self):
        payload = finder.Handoff(key=uuid4(), manager_id="staff", vehicle_id="truck", form={"query": "фильтр"},
                                 photos=[{"data": jpeg_data()}])
        owner = self.enterContext(patch.object(finder, "own_vehicle", AsyncMock(return_value={
            "name": "DAF", "plate": "А001", "vin": "VIN00000000000001"})))
        self.enterContext(patch("routes.chat.ensure_customer_chat", AsyncMock(return_value="thread")))
        self.db.chat_messages.find_one.side_effect = [None, {"chat_id": "thread"}]
        first = await finder.send_handoff(payload, self.client)
        second = await finder.send_handoff(payload, self.client)
        self.assertEqual(first, second)
        owner.assert_awaited_once_with("client", "truck")
        self.db.chat_messages.insert_one.assert_awaited_once()
        message = self.db.chat_messages.insert_one.await_args.args[0]
        self.assertIn("VIN00000000000001", message["text"])
        self.assertNotIn("base64", message["text"])
        self.assertEqual(list(message["finder_photos"]), message["finder"]["photo_ids"])

    async def test_sender_must_be_ordinary_customer_and_manager_current(self):
        payload = finder.Handoff(key=uuid4(), manager_id="former", form={"query": "фильтр"})
        with self.assertRaises(HTTPException) as er:
            await finder.send_handoff(payload, self.client)
        self.assertEqual(er.exception.status_code, 409)
        for actor in (self.staff, {**self.client, "partner_mode": True}):
            with self.assertRaises(HTTPException) as er:
                await finder.recipient(actor)
            self.assertEqual(er.exception.status_code, 403)

    async def test_photo_is_bound_to_chat_owner_and_original_manager(self):
        photo_id = "a" * 64
        self.db.chat_messages.find_one.return_value = {"finder_photos": {photo_id: b"image"}}
        for reader in (self.client, self.staff, {"id": "a", "role": "admin"}):
            response = await finder.handoff_photo("thread", photo_id, reader)
            self.assertIn("no-store", response.headers["cache-control"])
            if reader == self.staff:
                query = self.db.chat_messages.find_one.await_args.args[0]
                self.assertEqual(query["finder.manager_id"], "staff")
        self.db.users.find_one.return_value = None
        for reader in (self.staff, {**self.client, "id": "another"}, {**self.client, "partner_mode": True}):
            with self.assertRaises(HTTPException) as er:
                await finder.handoff_photo("thread", photo_id, reader)
            self.assertEqual(er.exception.status_code, 404)

    async def test_attachment_limits_and_format(self):
        invalid = finder.Photo(data=finder.PHOTO_PREFIX + base64.b64encode(b"<svg/>").decode("ascii"))
        with self.assertRaises(HTTPException):
            finder.private_photos([invalid])
        with self.assertRaises(ValidationError):
            finder.Handoff(key=uuid4(), manager_id="m", form={}, photos=[invalid] * 4)
        with patch.object(finder, "fsettings", return_value={"attachments_allowed": False}):
            self.db.chat_messages.find_one.return_value = None
            with self.assertRaises(HTTPException) as er:
                await finder.send_handoff(finder.Handoff(key=uuid4(), manager_id="staff", form={}, photos=[invalid]), self.client)
            self.assertEqual(er.exception.status_code, 403)
