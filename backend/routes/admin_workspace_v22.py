"""Private staff workspace and anonymous catalogue demand."""
import re
from datetime import date, datetime, timedelta, timezone
from typing import Literal, Optional
from urllib.parse import parse_qsl, urlsplit
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from pymongo import ReturnDocument

from database import db, get_current_user
from routes.demand_terms_v22 import safe_label, OTHER

router = APIRouter(tags=["workspace"])
MSK = timezone(timedelta(hours=3))
SOURCES = ("catalog", "header", "finder")
PANELS = {
    "/admin/orders": {"orders", "shipments", "payments", "documents", "returns"},
    "/admin/communications": {"chats", "discounts", "requests"},
    "/admin/warehouse": {"stock"},
}
FILTERS = set("sub status q manager operation search low sort available kind waiting".split())
CHOICES = {
    "orders": {"pageSize": ["20", "50", "100"], "status": "all pending processing partially_fulfilled completed cancelled".split()},
    "analytics": {"salesPeriod": "day week month year".split(), "clientsPeriod": "week month quarter year".split()},
    "manager_workspace": {"startTab": "today stats clients orders catalog chats tasks".split(),
                          "period": "day week month year all".split(),
                          "sort": "name price_asc price_desc stock commission new".split(),
                          "catalogStock": ["all", "in_stock"], "showcaseStock": ["all", "in_stock"]},
    "communications": {"startTab": "notifications chats discounts requests mail channels".split()},
}


def admin(user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(403, "Доступно администратору")
    return user


def invalid(message):
    raise HTTPException(422, message)


def valid_href(href):
    if not isinstance(href, str) or len(href) > 1500 or re.search(r"[\\#\x00-\x1f]", href):
        return False
    url = urlsplit(href)
    if not href.startswith("/admin/") or url.path not in PANELS or url.netloc or url.scheme:
        return False
    filters = parse_qsl(url.query, keep_blank_values=True)
    return (len(dict(filters)) == len(filters) and dict(filters).get("sub") in PANELS[url.path]
            and all(k in FILTERS and len(v) <= 180 for k, v in filters))


@router.get("/admin/work-lists")
async def list_filters(user=Depends(admin)):
    doc = await db.admin_work_lists.find_one({"_id": user["id"]})
    return (doc or {}).get("lists", [])


@router.post("/admin/work-lists")
async def add_filter(data: dict, user=Depends(admin)):
    name = data.get("name")
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 60 or not valid_href(data.get("href")):
        invalid("Проверьте название и фильтры списка")
    if not isinstance(data.get("pinned", False), bool):
        invalid("Проверьте параметры списка")
    row = {"id": str(uuid4()), "name": name.strip(), "href": data["href"], "pinned": data.get("pinned", False)}
    owner = {"_id": user["id"]}
    await db.admin_work_lists.update_one(owner, {"$setOnInsert": {"lists": []}}, upsert=True)
    result = await db.admin_work_lists.find_one_and_update(
        {**owner, "lists.79": {"$exists": False}}, {"$push": {"lists": row}}, return_document=ReturnDocument.AFTER)
    if not result:
        raise HTTPException(409, "Сохранено 80 списков. Удалите ненужный список.")
    return result["lists"]


@router.patch("/admin/work-lists/{list_id}")
async def edit_filter(list_id: UUID, data: dict, user=Depends(admin)):
    if not data or set(data) - {"pinned", "name"}:
        invalid("Проверьте параметры списка")
    if "pinned" in data and not isinstance(data["pinned"], bool):
        invalid("Проверьте параметры списка")
    if "name" in data:
        if not isinstance(data["name"], str) or not 1 <= len(data["name"].strip()) <= 60:
            invalid("Проверьте название списка")
        data["name"] = data["name"].strip()
    doc = await db.admin_work_lists.find_one_and_update(
        {"_id": user["id"], "lists.id": str(list_id)}, {"$set": {"lists.$."+k: v for k, v in data.items()}},
        return_document=ReturnDocument.AFTER)
    if not doc:
        raise HTTPException(404, "Список не найден")
    return doc["lists"]


@router.delete("/admin/work-lists/{list_id}")
async def remove_filter(list_id: UUID, user=Depends(admin)):
    doc = await db.admin_work_lists.find_one_and_update(
        {"_id": user["id"], "lists.id": str(list_id)}, {"$pull": {"lists": {"id": str(list_id)}}},
        return_document=ReturnDocument.AFTER)
    if not doc:
        raise HTTPException(404, "Список не найден")
    return doc["lists"]


@router.get("/workspace/preferences")
async def read_preferences(user=Depends(get_current_user)):
    role = user.get("role")
    if role not in {"manager", "admin"}:
        raise HTTPException(403, "Доступно сотруднику")
    areas = list(CHOICES) if role == "admin" else ["manager_workspace"]
    rows = await db.workspace_preferences.find({"_id": {"$in": areas}}).to_list(len(areas))
    return {r["_id"]: r["value"] for r in rows}


@router.put("/admin/workspace/preferences/{area}")
async def write_preferences(area: str, data: dict, user=Depends(admin)):
    values = data.get("value")
    if area not in CHOICES or not isinstance(values, dict) or set(values) != set(CHOICES[area]):
        invalid("Проверьте параметры панели")
    if any(v not in CHOICES[area][k] for k, v in values.items()):
        invalid("Проверьте параметры панели")
    doc = await db.workspace_preferences.find_one({"_id": area})
    old = (doc or {}).get("value", {})
    if "expected" not in data or old != data["expected"]:
        raise HTTPException(409, "Настройки изменились. Обновите страницу.")
    if doc:
        updated = await db.workspace_preferences.update_one({"_id": area, "value": old}, {"$set": {"value": values}})
        if not updated.matched_count:
            raise HTTPException(409, "Настройки изменились. Обновите страницу.")
    else:
        result = await db.workspace_preferences.update_one({"_id": area}, {"$setOnInsert": {"value": values}}, upsert=True)
        if result.upserted_id is None:
            raise HTTPException(409, "Настройки изменились. Обновите страницу.")
    return values


@router.get("/admin/workspace/vehicles")
async def vehicles(q: str = "", id: Optional[str] = None, user=Depends(admin)):
    if not id and not re.fullmatch(r"[a-zA-Z0-9]{3,32}", q):
        return []
    condition = {"id": id.removeprefix("garage:")} if id else {"vin": {"$regex": re.escape(q), "$options": "i"}}
    fields = dict.fromkeys("id brand model name type vin year plate registration_number user_id partner_id client_id".split(), 1)
    rows = []
    for collection, club in [(db.garage_vehicles, False), (db.partner_vehicles, True)]:
        if id and id.startswith("garage:") == club:
            continue
        selector = {"deleted": {"$ne": True}} if club else {"deleted_at": None}
        for v in await collection.find({**condition, **selector}, fields).limit(8-len(rows)).to_list(8):
            owner_id = v.get("partner_id" if club else "user_id")
            owner = await db.users.find_one({"id": owner_id}, {"name": 1, "email": 1}) or {}
            client = {}
            if club and v.get("client_id"):
                client = await db.partner_clients.find_one({"partner_id": owner_id, "id": v["client_id"], **selector}, {"name": 1}) or {}
            rows.append({"id": ("" if club else "garage:") + v["id"], "name": " ".join(filter(None, [v.get("brand"), v.get("model")])) or v.get("name") or "Техника",
                         "type": v.get("type"), "vin": v.get("vin"), "year": v.get("year"), "plate": v.get("plate") or v.get("registration_number"),
                         "account_id": owner_id, "account_name": owner.get("name") or owner.get("email"), "contact_name": client.get("name")})
        if len(rows) >= 8:
            break
    if id and not rows:
        raise HTTPException(404, "Техника не найдена")
    return rows[0] if id else rows


@router.post("/shop/search-miss")
async def search_miss(data: dict, user=Depends(get_current_user)):
    if user.get("role") != "user" or user.get("partner_mode"):
        raise HTTPException(403, "Доступно в клиентском магазине")
    event_id = data.get("event_id")
    if (not isinstance(event_id, str) or not re.fullmatch(r"[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}", event_id, re.I)
            or data.get("source") not in SOURCES or not isinstance(data.get("label"), str)):
        invalid("Неверный формат события")
    await db.search_demand_events.update_one({"_id": event_id.lower()}, {"$setOnInsert": {
        "source": data["source"], "day": datetime.now(MSK).date().isoformat(), "label": safe_label(data["label"])
    }}, upsert=True)
    return {"ok": True}


@router.get("/admin/analytics/search-misses")
async def report_search_misses(start: Optional[date] = Query(None, alias="from"), to: Optional[date] = None,
                               source: Literal["all", "header", "catalog", "finder"] = "all",
                               page: int = Query(1, ge=1, le=100000), user=Depends(admin)):
    today = datetime.now(MSK).date()
    start, to = start or today-timedelta(days=29), to or today
    if start > to:
        invalid("Проверьте период")
    filters = {"day": {"$gte": start.isoformat(), "$lte": to.isoformat()}}
    if source != "all":
        filters["source"] = source
    limit = 50
    pipeline = [
        {"$match": filters},
        {"$group": {"_id": "$label", "count": {"$sum": 1}, "last_day": {"$max": "$day"},
                    **{k: {"$sum": {"$cond": [{"$eq": ["$source", k]}, 1, 0]}} for k in SOURCES}}},
        {"$facet": {
            "stats": [{"$group": {"_id": None, "events": {"$sum": "$count"}, "groups": {"$sum": 1},
                                  "terms": {"$sum": {"$cond": [{"$eq": ["$_id", OTHER]}, 0, 1]}}}}],
            "rows": [{"$sort": {"count": -1, "last_day": -1, "_id": 1}}, {"$skip": (page-1)*limit}, {"$limit": limit},
                     {"$project": {"_id": 0, "label": "$_id", **dict.fromkeys(["count", "last_day", *SOURCES], 1)}}]
        }}
    ]
    result = (await db.search_demand_events.aggregate(pipeline).to_list(1))[0]
    stats = (result["stats"] or [{"events": 0, "terms": 0, "groups": 0}])[0]
    stats.pop("_id", None)
    return {"from": start, "to": to, "source": source, "page": page, "limit": limit, **stats, "rows": result["rows"]}

SENSITIVE = re.compile(r"password|secret|api.?key|token|card.?number|(?:^|\.)(?:corr_)?account$|last4", re.I)
HISTORY_FEATURES = set("clients managers admin_carts catalog warehouse warehouses_map delivery parts_finder product_requests discounts promo_codes rewards cart_discounts price_requests orders payments wallets invoice credit returns garage favorites ai_assistant chat communications notifications telegram news promo_banner partners footer terms analytics maintenance".split())


@router.post("/admin/settings-history")
async def record_history(data: dict, user=Depends(admin)):
    raw_id = data.get("id")
    try:
        change_id = UUID(str(raw_id))
    except ValueError:
        invalid("Некорректная запись журнала")
    changes = data.get("changes")
    if (change_id.version != 4 or user["id"] != data.get("actor_id") or data.get("feature") not in HISTORY_FEATURES
            or not isinstance(changes, list) or not 1 <= len(changes) <= 400):
        invalid("Некорректная запись журнала")
    clean = []
    for row in changes:
        if not isinstance(row, dict) or not isinstance(row.get("key"), str) or not row["key"]:
            invalid("Проверьте изменения")
        key = row["key"][:180]
        values = {"key": key, "label": str(row.get("label") or key)[:180]}
        for field in ("before", "after"):
            value = row.get(field)
            if isinstance(value, (dict, list)):
                invalid("Проверьте значения")
            values[field] = "Скрыто" if SENSITIVE.search(key) and value is not None else value[:500] if isinstance(value, str) else value
        clean.append(values)
    cid = str(change_id)
    row = {"id": cid, "at": datetime.now(timezone.utc).isoformat(), "actor_id": user["id"], "actor": user.get("name") or user.get("email"),
           "feature": data["feature"], "title": str(data.get("title") or "")[:160], "audience": str(data.get("audience") or "")[:240], "changes": clean}
    stored = await db.admin_setting_changes.find_one_and_update({"_id": cid}, {"$setOnInsert": row}, upsert=True, return_document=ReturnDocument.AFTER)
    if stored["actor_id"] != user["id"]:
        raise HTTPException(409, "Не удалось подтвердить запись журнала")
    return {"id": cid}


@router.get("/admin/settings-history")
async def get_history(page: int = Query(1, ge=1, le=100000), user=Depends(admin)):
    size = 50
    rows = await db.admin_setting_changes.find({}, {"_id": 0, "actor_id": 0}).sort([("at", -1), ("id", -1)]).skip((page-1)*size).limit(size+1).to_list(size+1)
    return {"rows": rows[:size], "more": len(rows) > size}


@router.get("/admin/workspace/terms-defaults")
async def terms_defaults(user=Depends(admin)):
    from routes.terms import DEFAULT_TERMS
    return {"sections": DEFAULT_TERMS}


@router.get("/admin/workspace/clients")
async def find_clients(q: str = Query(min_length=2, max_length=180), user=Depends(admin)):
    term = q.strip()
    if len(term) < 2:
        return []
    rx = {"$regex": re.escape(term), "$options": "i"}
    fields = [{"name": rx}, {"email": rx}, {"phone": rx}]
    if re.fullmatch(r"[+\d ()-]+", term):
        digits = re.sub(r"\D", "", term)
        if len(digits) == 11 and digits[0] in "78":
            digits = digits[1:]
        if 3 <= len(digits) <= 15:
            fields.append({"phone": {"$regex": r"[ ()-]*".join(digits)}})
    return await db.users.find({"role": {"$nin": ["admin", "manager"]}, "$or": fields},
                               {"_id": 0, "id": 1, "name": 1, "email": 1, "phone": 1}).limit(6).to_list(6)


def unanswered_chat_pipeline():
    # Reading a message or sending an automatic reply does not resolve the customer's question.
    return [
        {"$match": {"sender_type": {"$in": ["user", "admin"]}, "auto_reply": {"$ne": True}}},
        {"$group": {"_id": "$chat_id",
                    "last_user": {"$max": {"$cond": [{"$eq": ["$sender_type", "user"]}, "$created_at", ""]}},
                    "last_staff": {"$max": {"$cond": [{"$eq": ["$sender_type", "admin"]}, "$created_at", ""]}}}},
        {"$match": {"$expr": {"$gt": ["$last_user", "$last_staff"]}}},
    ]


@router.get("/admin/workspace/waiting-chats")
async def waiting_chats(user=Depends(admin)):
    pipeline = unanswered_chat_pipeline() + [
        {"$lookup": {"from": "chats", "localField": "_id", "foreignField": "id", "as": "thread"}},
        {"$unwind": "$thread"},
        {"$lookup": {"from": "chat_messages", "let": {"thread": "$_id", "after": "$last_staff"},
                     "pipeline": [{"$match": {"sender_type": "user", "$expr": {"$and": [
                         {"$eq": ["$chat_id", "$$thread"]}, {"$gt": ["$created_at", "$$after"]}
                     ]}}}, {"$sort": {"created_at": 1}}, {"$limit": 1}, {"$project": {"_id": 0, "created_at": 1, "text": 1}}],
                     "as": "unanswered"}},
        {"$unwind": "$unanswered"},
        {"$project": {"_id": 0, "id": "$_id", "user_id": "$thread.user_id", "user_name": "$thread.user_name",
                      "user_email": "$thread.user_email", "assignee_id": "$thread.assignee_id",
                      "waiting_since": "$unanswered.created_at", "last_message": "$unanswered.text"}},
        {"$sort": {"waiting_since": 1}},
    ]
    return await db.chat_messages.aggregate(pipeline, allowDiskUse=True).to_list(None)
