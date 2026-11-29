"""Closed partner pricing and accounting. No club fields are stored in the customer account/order."""
import hashlib
import json
import re
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from uuid import uuid4

from fastapi import HTTPException

from database import client, db

DEFAULTS = dict(cashback_percent=10, markup_share_percent=50, points_per_100=10,
                ozon_percent=10, max_markup_percent=None, conditions="")
ZERO_RULE = {"type": "percent", "value": 0}
SYSTEMS = ("cashback", "points", "ozon")


def require(condition, message, status=422):
    if not condition:
        raise HTTPException(status, message)


def now():
    return datetime.now(timezone.utc).isoformat()


def number(value, minimum=0, maximum=10**12):
    try:
        n = Decimal(str(value))
        if not n.is_finite() or n < minimum or n > maximum:
            raise ValueError
        return n
    except (InvalidOperation, ValueError, TypeError):
        raise HTTPException(422, "Проверьте числовое значение")


def kopecks(amount):
    return int((Decimal(str(amount)) * 100).to_integral_value(rounding=ROUND_HALF_UP))


def rub(cents):
    return cents / 100


def portion(amount, rate):
    return int((Decimal(amount) * Decimal(str(rate)) / 100).to_integral_value(rounding=ROUND_HALF_UP))


def text_value(value, length=250):
    require(isinstance(value, str) and len(value.strip()) <= length, "Проверьте текстовое поле")
    return value.strip()


def ident(value):
    value = text_value(value, 160)
    require(re.fullmatch(r"[\w:@+-][\w:@+.-]{0,159}", value), "Проверьте идентификатор")
    return value


def fingerprint(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def rule(body):
    kind = body.get("type")
    require(kind in ("percent", "amount"), "Выберите процент или сумму наценки")
    value = number(body.get("value"), maximum=100000 if kind == "percent" else 10**7)
    return {"type": kind, "value": rub(kopecks(value))}


def normalize_settings(data, existing, individual=False):
    require(isinstance(data, dict), "Некорректные условия")
    out = dict(existing)
    for key in DEFAULTS.keys() & data.keys():
        value = data[key]
        if individual and value in ("", None):
            out.pop(key, None)
        elif key == "conditions":
            out[key] = text_value(value, 3000)
        elif key == "max_markup_percent" and value in ("", None):
            out[key] = None
        else:
            out[key] = rub(kopecks(number(value, maximum=100000 if key in ("points_per_100", "max_markup_percent") else 100)))
    return out


async def settings(session=None):
    data = await db.partner_settings.find_one({"_id": "global"}, {"_id": 0}, session=session) or {}
    return {**DEFAULTS, **{k: data[k] for k in DEFAULTS if k in data}}


async def get_member(user_id, session=None):
    member = await db.partner_members.find_one({"_id": user_id}, session=session) or {}
    result = dict(partner_enabled=False, ever_partner=False, terms={}, products={}, markup=ZERO_RULE,
                  reward_system=None, revision=0, access_epoch=0)
    result.update(member)
    result["effective_terms"] = {**await settings(session), **result["terms"]}
    return result


def unit_terms(member, product_id, base_price):
    base = kopecks(number(base_price))
    terms = {**DEFAULTS, **(member.get("effective_terms") or {}), **(member.get("terms") or {})}
    custom = product_id in (member.get("products") or {})
    markup_rule = (member.get("products") or {}).get(product_id) or member.get("markup") or ZERO_RULE
    active = member.get("partner_enabled") is True
    system = (member.get("reward_system") or "cashback") if active else None
    proposed = (portion(base, markup_rule["value"]) if markup_rule["type"] == "percent" else kopecks(markup_rule["value"])) if active else 0
    cap = terms["max_markup_percent"]
    markup = proposed if cap is None else min(proposed, portion(base, cap))
    reward = base_reward(base, system, terms)
    return dict(base_price=rub(base), markup_amount=rub(markup), final_price=rub(base+markup),
                sale_price=rub(base+markup), markup_rule=markup_rule, has_custom_markup=custom,
                markup_capped=markup < proposed, reward_system=system, terms=terms,
                partner_income=rub(portion(markup, terms["markup_share_percent"])), base_reward=reward)


def base_reward(base, system, terms):
    if system == "points":
        return int(Decimal(base) * Decimal(str(terms["points_per_100"])) / 10000)
    if system in ("ozon", "cashback"):
        return rub(portion(base, terms[system + "_percent"]))
    return 0


async def private_unit(user_id, product_id, base_price, session=None):
    return dict(product_id=product_id, **unit_terms(await get_member(user_id, session), product_id, base_price))


async def partner_price(user_id, product_id, base_price):
    return (await private_unit(user_id, product_id, base_price))["final_price"]


def snapshot_line(src, index):
    qty = int(src["quantity"])
    require(qty > 0, "Некорректное количество")
    charged = kopecks(src.get("total", Decimal(str(src["final_price"])) * qty))
    base = min(kopecks(src["base_price"]) * qty, charged)
    gross = kopecks(src["final_price"]) * qty
    require(0 <= charged <= gross, "Сумма строки изменилась", 409)
    terms = src["terms"]
    line = {k:src[k] for k in ("product_id","name","article","vehicle_id","vehicle_name","base_price","markup_amount","final_price") if k in src}
    return dict(**line, line_id=src.get("line_id") or "line-"+str(index+1), quantity=qty, returned_quantity=0,
                price=rub(portion(charged, Decimal(100)/qty)), sale_price=src["final_price"],
                gross_total=rub(gross), promo_discount=rub(gross-charged), total=rub(charged),
                base_total=rub(base), actual_markup=rub(charged-base),
                partner_income=rub(portion(charged-base, terms["markup_share_percent"])),
                base_reward=base_reward(base, src["reward_system"], terms))


async def save_snapshot(order_id, user_id, items, client_id="", vehicle_id="", session=None, **context):
    if not items or not items[0].get("reward_system"):
        return
    lines = [snapshot_line(src,i) for i,src in enumerate(items)]
    def total(key):
        return rub(sum(kopecks(l[key]) for l in lines))
    order = await db.orders.find_one({"id":order_id,"user_id":user_id},
                                     {"_id":0,"order_number":1,"created_at":1,"total":1,"delivery_cost":1,
                                      "full_name":1,"payment_method":1,"pickup":1}, session=session) or {}
    owner = await db.users.find_one({"id":user_id}, {"name":1}, session=session) or {}
    contact = await db.partner_clients.find_one({"id":client_id,"partner_id":user_id,"deleted":{"$ne":True}}, session=session) if client_id else None
    if client_id:
        require(contact, "Клиент недоступен", 409)
    delivery = context.get("delivery_cost", order.get("delivery_cost",0)) or 0
    snapshot = dict(id=order_id,partner_id=user_id,user_id=user_id,partner_name=owner.get("name",""), client_id=client_id or None,
                    client_name=(contact or owner).get("name",""), vehicle_id=vehicle_id or None,
                    order_number=order.get("order_number") or context.get("order_number") or order_id,
                    created_at=order.get("created_at") or context.get("created_at") or now(), items=lines,
                    status="pending", terms=items[0]["terms"], reward_system=items[0]["reward_system"],
                    delivery_cost=delivery, delivery_method=context.get("delivery_method") or ("pickup" if order.get("pickup") else "delivery"),
                    gross_total=total("gross_total"),promo_discount=total("promo_discount"), goods_total=total("total"),
                    base_total=total("base_total"),markup_total=total("actual_markup"),partner_income=total("partner_income"),
                    base_reward=total("base_reward"), total=order.get("total",rub(kopecks(total("total"))+kopecks(delivery))))
    if context.get("shipping"):
        shipping=context["shipping"]
        snapshot["shipping"]={k:text_value(shipping.get(k) or "",limit) for k,limit in
                              (("full_name",160),("phone",80),("address",350),("note",1000))}
    inserted=await db.partner_order_snapshots.update_one({"_id":order_id}, {"$setOnInsert":snapshot}, upsert=True,session=session)
    if inserted.upserted_id is not None and snapshot["reward_system"]=="ozon":
        await db.orders.update_one({"id":order_id},{"$set":{"ozon_certificate":snapshot["base_reward"]}},session=session)
    return snapshot


async def atomic(callback, session=None):
    from purchase_transaction import current_session
    session=session or current_session()
    if session is not None:
        return await callback(session)
    async with await client.start_session() as owned:
        return await owned.with_transaction(callback)


async def lock_wallet(owner, session):
    await db.partner_wallet_locks.update_one({"_id":owner}, {"$inc":{"revision":1}},upsert=True,session=session)


def net_benefits(order, potential=False):
    totals = dict(markup_income=0,cashback_income=0,points=0,ozon=0)
    for line in order["items"]:
        qty, returned = line["quantity"], line.get("returned_quantity",0)
        fulfilled = qty if potential else line.get("accrued_quantity", 0)
        def remaining(value):
            def part(units):
                return int((Decimal(value)*units/qty).to_integral_value(rounding=ROUND_HALF_UP))
            return part(fulfilled)-part(returned)
        totals["markup_income"] += remaining(kopecks(line["partner_income"]))
        system = order["reward_system"]
        if system == "points":
            value = int(line["base_reward"])
            totals["points"] += value*fulfilled//qty-value*returned//qty
        else:
            totals["cashback_income" if system == "cashback" else "ozon"] += remaining(kopecks(line["base_reward"]))
    totals["amount"] = totals["markup_income"]+totals["cashback_income"]
    return totals


async def journal(owner, key, kind, session, **data):
    row = dict(id=key,partner_id=owner,kind=kind,created_at=now(),amount=0,points=0,ozon=0)
    row.update(data)
    await db.partner_ledger.insert_one({"_id":key,**row},session=session)


async def settle_order(order_id,event_id,kind,quantities=None,session=None,items_by_line=None):
    """Called only on confirmed native order/return transitions; amounts never enter spendable shop balance."""
    async def apply(s):
        order = await db.partner_order_snapshots.find_one({"_id":order_id},session=s)
        if not order:
            return
        owner=order["partner_id"]
        await lock_wallet(owner,s)
        revision=order.get("settlement_revision",0)
        key=fingerprint([order_id,event_id,kind,revision]) if kind=="complete" else fingerprint([order_id,event_id,kind])
        if await db.partner_ledger.find_one({"_id":key},session=s):
            return
        status=order["status"]
        if kind == "cancel":
            if status == "cancelled":
                return
            require(status=="pending","Начисленный заказ требует возврата",409)
            await db.partner_order_snapshots.update_one({"_id":order_id},{"$set":{"status":"cancelled"}},session=s)
            return
        before = net_benefits(order)
        if kind=="complete":
            require(status!="cancelled", "Нельзя завершить отменённый заказ",409)
            previous=[row.get("accrued_quantity",0) for row in order["items"]]
            remaining = None if quantities is None else dict(quantities)
            for line in order["items"]:
                pid, count = line["product_id"], line["quantity"]
                if remaining is None:
                    fulfilled = count
                elif pid in remaining:
                    raw = remaining[pid]
                    require(type(raw) is int and raw >= 0, "Некорректное количество")
                    fulfilled = min(raw,count)
                    remaining[pid] -= fulfilled
                else:
                    fulfilled = line.get("accrued_quantity",0)
                require(fulfilled >= line["returned_quantity"], "Возврат превышает отгрузку", 409)
                line["accrued_quantity"] = fulfilled
            require(not remaining or not any(remaining.values()), "Превышено количество заказа", 409)
            if previous==[l["accrued_quantity"] for l in order["items"]]:
                return
            complete=all(l["accrued_quantity"]==l["quantity"] for l in order["items"])
            if any(l["returned_quantity"] for l in order["items"]):
                state = "returned" if all(l["returned_quantity"]==l["quantity"] for l in order["items"]) else "partially_returned"
            else:
                state = "completed" if complete else ("partially_fulfilled" if any(l["accrued_quantity"] for l in order["items"]) else "pending")
            updated=dict(status=state,items=order["items"])
            if complete:
                updated["completed_at"]=order.get("completed_at") or now()
            if order["reward_system"]=="ozon" and order["base_reward"]>0:
                native=await db.orders.find_one({"id":order_id},{"ozon_certificate_issued":1},session=s)
                require(native and native.get("ozon_certificate_issued"), "Подтвердите передачу сертификата Ozon",409)
                updated["certificate_handed_over_at"]=order.get("certificate_handed_over_at") or now()
            after=net_benefits(order)
            delta={k:after[k]-before[k] for k in after}
            label="Начисление по заказу"
        else:
            require(kind=="return" and status in ("completed","partially_fulfilled","partially_returned"), "Возврат недоступен",409)
            require(isinstance(quantities,dict) and quantities,"Нет позиций возврата")
            source=items_by_line if items_by_line is not None else quantities
            for pid,qty in source.items():
                remaining=int(number(qty,1))
                require(remaining==qty, "Некорректное количество")
                for line in order["items"]:
                    if line["line_id" if items_by_line is not None else "product_id"]!=pid:
                        continue
                    taken=min(remaining,line.get("accrued_quantity",0)-line["returned_quantity"])
                    line["returned_quantity"]+=taken
                    remaining-=taken
                require(remaining==0, "Превышено количество возврата",409)
            after=net_benefits(order)
            delta={k:after[k]-before[k] for k in after}
            updated=dict(items=order["items"],status="returned" if all(l["quantity"]==l["returned_quantity"] for l in order["items"]) else "partially_returned")
            label="Возврат по заказу"
        updated["settlement_revision"]=revision+1
        await db.partner_order_snapshots.update_one({"_id":order_id},{"$set":updated},session=s)
        if delta["points"]:
            await db.bonus_progress.update_one({"user_id":owner,"program_id":"partner_rewards"},
                {"$inc":{"current_amount":delta["points"]}, "$setOnInsert":{"id":fingerprint([owner,"partner_rewards"])}},
                upsert=True,session=s)
        if order["reward_system"]=="ozon":
            await db.orders.update_one({"id":order_id},{"$set":{"ozon_certificate":rub(after["ozon"])}},session=s)
        await journal(owner,key,"order_completed" if kind=="complete" else "order_return",s,
                      order_id=order_id,order_number=order["order_number"],label=label,note=label,
                      **{k:v if k=="points" else rub(v) for k,v in delta.items()})
    # Skip regular orders before opening a transaction.
    if session is None and not await db.partner_order_snapshots.find_one({"_id":order_id},{"_id":1}):
        return
    return await atomic(apply,session)


async def records(collection, query, session=None, sort="created_at"):
    return await collection.find(query, {"_id":0}, session=session).sort([(sort,-1),("id",1)]).to_list(None)


async def activity(owner, session=None):
    where={"partner_id":owner}
    return (await records(db.partner_order_snapshots,where,session),
            await records(db.partner_ledger,where,session), await records(db.partner_payouts,where,session))


def earnings(orders, entries, payouts):
    reserved=sum(kopecks(p["amount"]) for p in payouts if p["status"] in ("requested","approved"))
    paid=sum(kopecks(p["amount"]) for p in payouts if p["status"]=="paid")
    pending=sum(net_benefits(o,True)["amount"]-net_benefits(o)["amount"] for o in orders if o["status"] in ("pending","partially_fulfilled"))
    return dict(available=rub(sum(kopecks(e["amount"]) for e in entries)-reserved), reserved=rub(reserved),paid=rub(paid),
                pending=rub(pending),points=sum(e.get("points",0) for e in entries),ozon=rub(sum(kopecks(e.get("ozon",0)) for e in entries)),
                entries=entries,payouts=[{k:v for k,v in p.items() if k!="digest"} for p in payouts])


def order_funds(orders, entries, payouts):
    funds={o["id"]:dict(accrued=0,adjustments=0,reserved=0,paid=0) for o in orders}
    for entry in entries:
        row=funds.get(entry.get("order_id"))
        if row is not None and entry["kind"] in ("order_completed","order_return"):
            key="accrued" if entry["kind"]=="order_completed" else "adjustments"
            row[key]+=kopecks(entry["amount"])
    unassigned=0
    for payout in payouts:
        if payout["status"] not in ("approved","requested","paid"):
            continue
        linked=0
        for allocation in payout.get("allocations",[]):
            row=funds.get(allocation["order_id"])
            if row is not None:
                amount=kopecks(allocation["amount"])
                row["paid" if payout["status"]=="paid" else "reserved"]+=amount
                linked+=amount
        unassigned+=max(0,kopecks(payout["amount"])-linked)
    return funds,unassigned


def allocations(activity_rows, amount):
    orders,entries,payouts=activity_rows
    funds,older=order_funds(orders,entries,payouts)
    rows=[]
    for order in sorted(orders,key=lambda row:(row.get("completed_at") or row["created_at"],row["id"])):
        f=funds[order["id"]]
        capacity=max(0,f["accrued"]+f["adjustments"]-f["paid"]-f["reserved"])
        unlinked=min(older,capacity)
        older-=unlinked
        take=min(amount,capacity-unlinked)
        if take:
            rows.append({"order_id":order["id"],"amount":rub(take)})
            amount-=take
        if not amount:
            break
    require(not amount,"Часть выплаты не подтверждена начислениями",409)
    return rows


def statement(order, activity_rows):
    orders,entries,payouts=activity_rows
    funds,unknown=order_funds(orders,entries,payouts)
    public_keys=("id","order_number","created_at","status","terms","base_total","markup_total","partner_income","base_reward","reward_system","certificate_handed_over_at")
    doc={k:order.get(k) for k in public_keys}
    f=funds[order["id"]]
    doc.update({k:rub(v) for k,v in f.items()},unassigned_payouts=rub(unknown),
               balance_contribution=rub(f["accrued"]+f["adjustments"]-f["paid"]-f["reserved"]),
               journal=[e for e in entries if e.get("order_id")==order["id"]], payouts=[])
    for p in payouts:
        a=next((a for a in p.get("allocations",[]) if a["order_id"]==order["id"]),None)
        if a:
            doc["payouts"].append(dict(id=p["id"],amount=a["amount"],method=p["method"],status=p["status"],
                events=[{k:e[k] for k in ("kind","created_at")} for e in reversed(entries) if e.get("payout_id")==p["id"]]))
    return doc


def invoice(order):
    keys=("id","order_number","created_at","goods_total","delivery_cost","delivery_method","total")
    line_keys=("line_id","product_id","name","article","quantity","returned_quantity","price","total","gross_total","promo_discount")
    return {**{k:order[k] for k in keys}, "client":{"name":order["partner_name"]},"document_type":"invoice",
            "items":[{k:l.get(k) for k in line_keys} for l in order["items"]]}


async def request_payout(owner, body, admin=False):
    amount=kopecks(number(body.get("amount"),Decimal("0.01")))
    method=body.get("method")
    last4=body.get("last4") or body.get("card_last4") or ""
    require(method in ("cash","card"),"Выберите способ выплаты")
    require(method!="card" or (isinstance(last4,str) and re.fullmatch(r"[0-9]{4}",last4)), "Укажите последние четыре цифры карты")
    key=fingerprint([owner,"payout",ident(body.get("request_id"))])
    payload=fingerprint([amount,method,last4 if method=="card" else ""])
    async def write(s):
        await lock_wallet(owner,s)
        member=await get_member(owner,s)
        require(member["partner_enabled"] or (admin and member["ever_partner"]),"Партнёр недоступен",403)
        prev=await db.partner_payouts.find_one({"_id":key},session=s)
        if prev:
            require(prev.get("digest")==payload,"Ключ использован для другой выплаты",409)
            return {k:v for k,v in prev.items() if k not in ("_id","digest")}
        activity_rows=await activity(owner,s)
        require(amount<=kopecks(earnings(*activity_rows)["available"]),"Недостаточно доступных средств",409)
        account=await db.users.find_one({"id":owner},{"name":1},session=s) or {}
        row=dict(id=key,partner_id=owner,partner_name=account.get("name",owner),amount=rub(amount),method=method,
                 last4=last4 if method=="card" else "",status="requested",created_at=now(),updated_at=now(),allocations=allocations(activity_rows,amount))
        await db.partner_payouts.insert_one({"_id":key,"digest":payload,**row},session=s)
        await journal(owner,key+":requested","payout_requested",s,payout_id=key,label="Заявка на выплату")
        return row
    return await atomic(write)


async def payout_status(pid, status):
    require(status in ("approved","rejected","paid"),"Неизвестный статус")
    async def write(s):
        prev=await db.partner_payouts.find_one({"_id":pid},{"_id":0,"digest":0},session=s)
        require(prev,"Выплата не найдена",404)
        if prev["status"]==status:
            return prev
        transitions={"requested":["approved","rejected"],"approved":["paid","rejected"]}
        require(status in transitions.get(prev["status"],[]),"Недопустимый переход статуса",409)
        owner=prev["partner_id"]
        await lock_wallet(owner,s)
        if status=="paid":
            require(earnings(*await activity(owner,s))["available"]>=0,"Выплата требует пересчёта после возврата",409)
        prev.update(status=status,updated_at=now())
        await db.partner_payouts.update_one({"_id":pid},{"$set":{"status":status,"updated_at":prev["updated_at"]}},session=s)
        labels={"paid":"Выплачено","approved":"Выплата подтверждена","rejected":"Резерв снят"}
        await journal(owner,pid+":"+status,"payout_"+status,s,payout_id=pid,amount=-prev["amount"] if status=="paid" else 0,label=labels[status])
        return prev
    return await atomic(write)


async def ensure_partner_indexes():
    for name in ("partner_clients","partner_vehicles","partner_order_snapshots","partner_ledger","partner_payouts"):
        await db[name].create_index([("partner_id",1),("created_at",-1),("id",1)])
    await db.partner_vehicles.create_index([("partner_id",1),("client_id",1)])
    await db.partner_threads.create_index([("manager_id",1),("updated_at",-1)])
    await db.partner_messages.create_index([("thread_id",1),("created_at",1),("id",1)])
