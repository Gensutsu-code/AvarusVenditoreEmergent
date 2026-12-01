"""Site features: switch whole functions of the shop on/off (kept in settings, cached for sync checks)"""
import re
import time
from fastapi import APIRouter, HTTPException, Depends

from database import db, get_current_user
from routes.action_logs import log_action

router = APIRouter(tags=["features"])

SETTINGS_KEY = "site_features"
AUDIENCES = ("all", "retail", "wholesale")

# key -> client API prefixes whose write requests are rejected while the feature is off
FEATURES = {
    "discounts": [],
    "promo_codes": ["/api/promo-codes"],
    "cart_discounts": ["/api/cart-discount-requests"],
    "price_requests": ["/api/discount-requests"],
    "product_requests": ["/api/product-requests"],
    "rewards": ["/api/rewards", "/api/bonus"],
    "credit": ["/api/credit"],
    "returns": ["/api/returns"],
    "garage": ["/api/garage"],
    "ai_assistant": ["/api/ai"],
    "parts_finder": ["/api/parts-finder"],
    "chat": ["/api/chat"],
    "favorites": ["/api/favorites"],
    "managers": ["/api/manager", "/api/conditions-requests"],
    "news": [],
    "warehouses_map": [],
    "partners": [],
    "promo_banner": [],
    "admin_carts": [],
    "telegram": [],
}

FEATURE_SETTINGS_KEY = "feature_settings"
GARAGE_TYPES = ("truck", "trailer", "car", "special")
SETTINGS_DEFAULTS = {
    "catalog_ui": {"show_popular": True, "show_new": True, "show_discounts": True, "search_min_chars": 2, "search_limit": 8},
    "price_requests": {"photo_mode": "optional", "instructions": "Если вы нашли товар дешевле чем у нас, просто пришлите нам скриншот или накладную с артикулом и ценой товара. Мы рассмотрим ваш случай и сделаем для вас индивидуальную цену."},
    "cart_discounts": {"max_requested_percent": 90, "min_cart_total": 100000},
    "ai_assistant": {"example_queries": "Нужен топливный фильтр на DAF XF 105\nЧто есть из датчиков давления BOSCH?\nПодберите масляный фильтр, машина MAN TGA", "show_handoff": True, "show_add_to_cart": True},
    "admin_carts": {"editing_enabled": True},
    "garage": {"max_vehicles": 0, "allowed_types": ["truck", "trailer"], "checkout_mode": "optional"},
    "chat": {
        "title": "Онлайн-чат", "subtitle": "Поддержка avopt.store",
        "greeting_title": "Напишите нам!", "greeting_text": "Мы ответим как можно скорее",
        "guests_allowed": False, "attachments_allowed": True,
        "work_hours_enabled": False, "work_start": "09:00", "work_end": "18:00", "work_days": [0, 1, 2, 3, 4],
        "utc_offset": 3, "auto_reply": "Сейчас мы не на связи. Ответим в рабочее время — оставьте сообщение.",
    },
    "favorites": {"max_items": 0, "notify_price_drop": False, "notify_back_in_stock": False},
    "product_requests": {"offer_valid_days": 0, "comment_required": False, "show_out_of_stock": True, "show_not_found": True},
}
_TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")

_cache = {"flags": {}, "settings": {k: dict(v) for k, v in SETTINGS_DEFAULTS.items()}, "ts": 0.0}


def _clean_settings(key: str, raw: dict) -> dict:
    """Coerce every value to the type of its default; unknown keys are dropped."""
    out = {}
    for name, default in SETTINGS_DEFAULTS[key].items():
        v = (raw or {}).get(name, default)
        if isinstance(default, bool):
            v = bool(v)
        elif isinstance(default, int):
            try:
                v = int(v)
            except (TypeError, ValueError):
                v = default
            v = max(-12, min(14, v)) if name == "utc_offset" else max(0, min(100000, v))
        elif isinstance(default, str):
            v = str(v or "").strip()[:500]
        out[name] = v
    if key == "garage":
        types = out["allowed_types"] if isinstance(out["allowed_types"], list) else []
        out["allowed_types"] = [t for t in GARAGE_TYPES if t in types] or list(SETTINGS_DEFAULTS[key]["allowed_types"])
        if out["checkout_mode"] not in ("off", "optional", "required"):
            out["checkout_mode"] = "optional"
    if key == "chat":
        days = out["work_days"] if isinstance(out["work_days"], list) else []
        out["work_days"] = [d for d in range(7) if d in days]
        for name in ("work_start", "work_end"):
            if not _TIME_RE.match(out[name]):
                out[name] = SETTINGS_DEFAULTS[key][name]
        for name in ("title", "greeting_title"):
            out[name] = out[name] or SETTINGS_DEFAULTS[key][name]
    return out


def fsettings(key: str) -> dict:
    """Sync read of a function's settings from the cache."""
    return _cache["settings"][key]



def _normalize(value: dict) -> dict:
    value = value or {}
    out = {}
    for key in FEATURES:
        raw = value.get(key) or {}
        audience = raw.get("audience") if raw.get("audience") in AUDIENCES else "all"
        out[key] = {"enabled": bool(raw.get("enabled", True)), "audience": audience}
    return out


async def refresh_features(force: bool = False) -> dict:
    if force or time.monotonic() - _cache["ts"] > 2:
        doc = await db.settings.find_one({"key": SETTINGS_KEY}, {"_id": 0})
        _cache["flags"] = _normalize((doc or {}).get("value"))
        sdoc = await db.settings.find_one({"key": FEATURE_SETTINGS_KEY}, {"_id": 0})
        stored = (sdoc or {}).get("value") or {}
        _cache["settings"] = {k: _clean_settings(k, stored.get(k)) for k in SETTINGS_DEFAULTS}
        _cache["ts"] = time.monotonic()
    return _cache["flags"]


def is_on(key: str, user: dict = None) -> bool:
    """Sync check against the cache (refreshed by the middleware on every request)."""
    f = _cache["flags"].get(key)
    if not f:
        return True
    if not f["enabled"]:
        return False
    if user is not None and f["audience"] != "all" and user.get("role", "user") == "user":
        return user.get("customer_status", "retail") == f["audience"]
    return True


def write_feature(path: str, method: str):
    if method in ("GET", "HEAD", "OPTIONS") or path.startswith("/api/admin"):
        return None
    for key, prefixes in FEATURES.items():
        if any(path == p or path.startswith(p + "/") for p in prefixes):
            return key
    return None


def blocked_feature(path: str, method: str):
    key = write_feature(path, method)
    return key if key and not is_on(key) else None


async def write_allowed(request):
    key = write_feature(request.url.path, request.method)
    if not key:
        return True
    if not is_on(key):
        return False
    if _cache["flags"].get(key, {}).get("audience", "all") == "all":
        return True
    from database import optional_store_user
    actor = await optional_store_user(request)
    return bool(actor) and is_on(key, actor)


@router.get("/features")
async def public_features():
    return await refresh_features()


@router.put("/admin/features/{key}")
async def update_feature(key: str, data: dict, user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    if key not in FEATURES:
        raise HTTPException(status_code=404, detail="Неизвестная функция")
    flags = await refresh_features(force=True)
    before = dict(flags[key])
    after = dict(before)
    if "enabled" in data:
        if not isinstance(data["enabled"], bool):
            raise HTTPException(422, "Проверьте доступность функции")
        after["enabled"] = data["enabled"]
    if "audience" in data:
        if data["audience"] not in AUDIENCES:
            raise HTTPException(status_code=400, detail="Некорректная аудитория")
        after["audience"] = data["audience"]
    await db.settings.update_one(
        {"key": SETTINGS_KEY}, {"$set": {"key": SETTINGS_KEY, f"value.{key}": after}}, upsert=True
    )
    await refresh_features(force=True)
    if before["enabled"] != after["enabled"]:
        await log_action(
            action=f"Функционал сайта: «{key}» {'включена' if after['enabled'] else 'отключена'}",
            user_id=user["id"], user_name=user.get("name", user.get("email")), user_role=user.get("role"),
            method="PUT", path=f"/admin/features/{key}", status_code=200, details={"before": before, "after": after},
        )
    return {"key": key, **after}


@router.get("/feature-settings")
async def public_feature_settings():
    await refresh_features()
    return _cache["settings"]


@router.put("/admin/feature-settings/{key}")
async def update_feature_settings(key: str, data: dict, user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    if key not in SETTINGS_DEFAULTS:
        raise HTTPException(status_code=404, detail="У этой функции нет параметров")
    await refresh_features(force=True)
    for name, value in data.items():
        default = SETTINGS_DEFAULTS[key].get(name)
        if default is None or type(value) is not type(default):
            raise HTTPException(422, "Проверьте значение параметра")
    ranges = {"search_min_chars": (1, 5), "search_limit": (1, 20), "max_requested_percent": (1, 90), "min_cart_total": (0, 100000000)}
    for field, (low, high) in ranges.items():
        if field in data and not low <= data[field] <= high:
            raise HTTPException(422, "Проверьте диапазон параметра")
    if "photo_mode" in data and data["photo_mode"] not in ("optional", "required", "off"):
        raise HTTPException(422, "Проверьте режим фотографий")
    value = _clean_settings(key, {**fsettings(key), **data})
    await db.settings.update_one(
        {"key": FEATURE_SETTINGS_KEY}, {"$set": {"key": FEATURE_SETTINGS_KEY, f"value.{key}": value}}, upsert=True
    )
    await refresh_features(force=True)
    return value
