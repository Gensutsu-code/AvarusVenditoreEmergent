"""Send a customer's parts search to their existing support conversation."""
import base64
import binascii
import hashlib
import io
import re
from uuid import UUID, NAMESPACE_URL, uuid5

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from database import db, get_current_user
from routes.features import fsettings, is_on
from routes.garage import own_vehicle

router = APIRouter(prefix="/shop/finder-handoff", tags=["chat"])
FIELD_LABELS = {"query": "Запрос", "vin": "VIN", "brand": "Марка", "model": "Модель", "year": "Год",
               "engine": "Двигатель", "axle": "Ось", "cross_number": "Кросс-номер"}
PHOTO_PREFIX = "data:image/jpeg;base64,"


class Candidate(BaseModel):
    id: str = Field(min_length=1, max_length=200)
    selected: bool = False
    viewed: bool = False


class Photo(BaseModel):
    data: str = Field(min_length=1, max_length=128000)


class Handoff(BaseModel):
    key: UUID
    manager_id: str = Field(min_length=1, max_length=200)
    vehicle_id: str | None = Field(default=None, max_length=200)
    form: dict[str, str] = Field(max_length=8)
    candidates: list[Candidate] = Field(default_factory=list, max_length=120)
    photos: list[Photo] = Field(default_factory=list, max_length=3)


async def assigned_manager(user):
    if user.get("role") != "user" or user.get("partner_mode"):
        raise HTTPException(403, "Доступно в кабинете клиента")
    if not is_on("chat", user) or not is_on("parts_finder", user):
        raise HTTPException(403, "Передача подбора отключена")
    if user.get("manager_id"):
        return await db.users.find_one({"id": user["manager_id"], "role": "manager", "blocked": {"$ne": True}},
                                       {"_id": 0, "id": 1, "name": 1})


def private_photos(photos):
    images = {}
    for photo in photos:
        try:
            if not photo.data.startswith(PHOTO_PREFIX):
                raise ValueError
            raw = base64.b64decode(photo.data[len(PHOTO_PREFIX):], validate=True)
            with Image.open(io.BytesIO(raw)) as picture:
                if picture.format != "JPEG" or max(picture.size) > 1100:
                    raise ValueError
                picture.load()
                # Drop embedded metadata and ensure only decoded JPEG pixels are stored.
                output = io.BytesIO()
                picture.convert("RGB").save(output, format="JPEG", quality=82)
            data = output.getvalue()
            images[hashlib.sha256(data).hexdigest()] = data
        except (ValueError, binascii.Error, OSError, UnidentifiedImageError, Image.DecompressionBombError):
            raise HTTPException(422, "Проверьте формат и размер фотографии")
    return images


async def selection_text(payload, user):
    fields = {}
    for key, value in payload.form.items():
        if key not in FIELD_LABELS or len(value) > (1200 if key == "query" else 160):
            raise HTTPException(422, "Уточните параметры подбора")
        if value.strip():
            fields[key] = " ".join(value.split())
    if not fields and not payload.photos:
        raise HTTPException(422, "Добавьте запрос, параметры или фотографию детали")
    lines = ["Подбор запчастей", *(f"{label}: {fields[key]}" for key, label in FIELD_LABELS.items() if key in fields)]
    if payload.vehicle_id:
        if not is_on("garage", user):
            raise HTTPException(403, "Гараж отключён")
        vehicle = await own_vehicle(user["id"], payload.vehicle_id)
        name = " · ".join(filter(None, (vehicle.get("name"), vehicle.get("plate"))))
        if name:
            lines.append(f"Из гаража: {name}")
        if vehicle.get("vin") and not fields.get("vin"):
            lines.append(f"VIN: {vehicle['vin']}")
    if payload.candidates:
        items = {entry.id: entry for entry in payload.candidates}
        products = {p["id"]: p async for p in db.products.find(
            {"id": {"$in": list(items)}}, {"id": 1, "article": 1, "manufacturer": 1, "name": 1})}
        if products:
            lines.append("Варианты подбора:")
        search = {fields.get(k, "").casefold() for k in ("query", "cross_number")} - {""}
        for product_id, item in items.items():
            product = products.get(product_id)
            if not product:
                continue
            title = " · ".join(str(product[k]) for k in ("article", "manufacturer", "name") if product.get(k))
            markers = (["выбран клиентом"] if item.selected else []) + (["просмотрен"] if item.viewed else [])
            markers.append("совпадение артикула" if str(product.get("article", "")).casefold() in search else "вариант из каталога")
            lines.append(f"{title} ({', '.join(markers)})")
    lines.append("Совместимость с техникой требует проверки менеджером.")
    return "\n".join(lines)


@router.get("")
async def recipient(user=Depends(get_current_user)):
    return {"manager": await assigned_manager(user), "photos_allowed": fsettings("chat")["attachments_allowed"]}


@router.post("")
async def send_handoff(payload: Handoff, user=Depends(get_current_user)):
    from routes.chat import ensure_customer_chat, _now

    manager = await assigned_manager(user)
    if not manager or manager["id"] != payload.manager_id:
        raise HTTPException(409, "Менеджер изменился. Проверьте получателя и повторите отправку.")
    message_id = str(uuid5(NAMESPACE_URL, f"avopt:finder:{user['id']}:{payload.key}"))
    existing = await db.chat_messages.find_one({"_id": message_id}, {"chat_id": 1})
    if existing:
        return {"id": message_id, "thread": existing["chat_id"]}
    if payload.photos and not fsettings("chat")["attachments_allowed"]:
        raise HTTPException(403, "Отправка файлов в чате отключена")
    text = await selection_text(payload, user)
    photos = private_photos(payload.photos)
    now = _now()
    chat_id = await ensure_customer_chat(user["id"], user.get("name", ""), user.get("email", ""))
    message = {"_id": message_id, "id": message_id, "chat_id": chat_id, "user_id": user["id"],
               "user_name": user.get("name", ""), "text": text, "created_at": now, "sender_type": "user",
               "message_type": "text", "read": False, "edited": False, "finder_photos": photos,
               "finder": {"thread_id": chat_id, "manager_id": manager["id"], "photo_ids": list(photos)}}
    try:
        await db.chat_messages.insert_one(message)
    except DuplicateKeyError:
        previous = await db.chat_messages.find_one({"_id": message_id}, {"chat_id": 1})
        if not previous:
            raise
        chat_id = previous["chat_id"]
    await db.chats.update_one({"id": chat_id}, {"$max": {"updated_at": now}})
    return {"id": message_id, "thread": chat_id}


@router.get("/photos/{thread_id}/{photo_id}")
async def handoff_photo(thread_id: str, photo_id: str, user=Depends(get_current_user)):
    unavailable = HTTPException(404, "Фотография недоступна")
    if user.get("partner_mode") or not re.fullmatch(r"[0-9a-f]{64}", photo_id):
        raise unavailable
    chat = await db.chats.find_one({"id": thread_id}, {"user_id": 1})
    if not chat:
        raise unavailable
    role = user.get("role")
    query = {"chat_id": thread_id, "finder.photo_ids": photo_id}
    if role == "manager":
        if not await db.users.find_one({"id": chat["user_id"], "role": "user",
                                         "manager_id": user["id"], "blocked": {"$ne": True}}, {"id": 1}):
            raise unavailable
        query["finder.manager_id"] = user["id"]
    elif role != "admin" and (role != "user" or chat["user_id"] != user["id"]):
        raise unavailable
    doc = await db.chat_messages.find_one(query, {"finder_photos." + photo_id: 1})
    data = (doc or {}).get("finder_photos", {}).get(photo_id)
    if not data:
        raise unavailable
    return JSONResponse({"data": PHOTO_PREFIX + base64.b64encode(data).decode("ascii")},
                        headers={"Cache-Control": "private, no-store"})
