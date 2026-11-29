"""Private partner and administrator routes. The ordinary shop uses only the final price."""
import re
from uuid import uuid4

from fastapi import APIRouter, Depends

from database import db, get_current_user
import partner_service as ps

router = APIRouter(tags=["partner club"])


async def club(user=Depends(get_current_user)):
    ps.require(user.get("partner_mode") is True and (await ps.get_member(user["id"]))["partner_enabled"],
               "Войдите в закрытый кабинет партнёра",403)
    return user


async def admin(user=Depends(get_current_user)):
    ps.require(user.get("role")=="admin" and not user.get("partner_mode"), "Только администратор",403)
    return user


def profile_data(user, member):
    return {**{k:user.get(k,"") for k in ("id","name","email","phone","customer_status")},
            **{k:member[k] for k in ("partner_enabled","ever_partner","markup","reward_system")},
            "terms":member["effective_terms"],"overrides":member["terms"]}


@router.get("/partner/profile")
async def profile(user=Depends(club)):
    return profile_data(user,await ps.get_member(user["id"]))


PRODUCT_FIELDS=("id","name","article","manufacturer","image_url","images","category_id","description","stock","stock_regions","is_new","unit")


async def catalog_rows(user, member, ids=None):
    from routes.orders import partner_base_lines
    query={"id":{"$in":ids}} if ids is not None else {}
    products=await db.products.find(query,{**dict.fromkeys(PRODUCT_FIELDS,1),"_id":0}).sort("id",1).to_list(None)
    result=[]
    for i in range(0,len(products),200):
        batch=products[i:i+200]
        priced=await partner_base_lines(user,[{"product_id":p["id"],"quantity":1} for p in batch])
        bases={row["product_id"]:row["price"] for row in priced}
        for p in batch:
            if p["id"] in bases:
                unit=ps.unit_terms(member,p["id"],bases[p["id"]])
                result.append({**p,**unit,"in_stock":(p.get("stock") or 0)>0,"price":unit["final_price"]})
    return result


@router.get("/partner/catalog")
async def catalog(user=Depends(club)):
    return await catalog_rows(user,await ps.get_member(user["id"]))


@router.get("/partner/pricing")
async def pricing(user=Depends(club)):
    member=await ps.get_member(user["id"])
    return {k:member[k] for k in ("markup","products")}


async def member_update(owner, member, fields, session=None):
    query={"_id":owner,"partner_enabled":True,"$or":[{"revision":member["revision"]},{"revision":{"$exists":False}}]}
    wrote=await db.partner_members.update_one(query,{"$set":fields,"$inc":{"revision":1}},session=session)
    ps.require(wrote.modified_count,"Условия изменились. Обновите страницу.",409)


@router.put("/partner/pricing")
@router.patch("/partner/pricing")
async def set_pricing(body:dict,user=Depends(club)):
    owner=user["id"]
    member=await ps.get_member(owner)
    pid=ps.ident(body["product_id"]) if body.get("product_id") else None
    if pid:
        ps.require(await db.products.find_one({"id":pid},{"_id":1}),"Товар не найден",404)
    custom=dict(member["products"])
    markup=member["markup"]
    if pid and body.get("type")=="inherit":
        custom.pop(pid,None)
    else:
        new=ps.rule(body)
        cap=member["effective_terms"]["max_markup_percent"]
        if cap is not None:
            if new["type"]=="percent":
                ps.require(new["value"]<=cap,"Превышен предел наценки")
            else:
                rows=await catalog_rows(user,member,[pid] if pid else None)
                ps.require(all(ps.kopecks(new["value"])<=ps.portion(ps.kopecks(p["base_price"]),cap) for p in rows if pid or p["id"] not in custom),
                           "Фиксированная наценка превышает предел")
        if pid:
            custom[pid]=new
        else:
            markup=new
    update=dict(markup=markup,products=custom)
    await member_update(owner,member,update)
    return update


async def preview(user, member, body):
    ids=body.get("product_ids")
    ps.require(isinstance(ids,list) and 1<=len(ids)<=200,"Выберите от 1 до 200 товаров")
    ids=[ps.ident(v) for v in ids]
    ps.require(len(set(ids))==len(ids), "Выбраны повторяющиеся товары")
    r=ps.rule(body)
    current={p["id"]:p for p in await catalog_rows(user,member,ids)}
    ps.require(len(current)==len(ids),"Товар больше недоступен",409)
    override={**member,"products":{pid:r for pid in ids}}
    rows=[]
    for pid in ids:
        p=current[pid]
        proposed=ps.unit_terms(override,pid,p["base_price"])
        ps.require(not proposed["markup_capped"],"Превышен предел наценки")
        rows.append(dict(id=pid,article=p.get("article"),name=p.get("name"),base_price=p["base_price"],
                         old_rule=p["markup_rule"],old_custom=p["has_custom_markup"],previous=p["sale_price"],next=proposed["sale_price"],
                         previous_income=p["partner_income"],next_income=proposed["partner_income"]))
    return dict(rows=rows,rule=r,preview_token=ps.fingerprint([user["id"],rows,r,member["effective_terms"],member["revision"]]))


@router.post("/partner/pricing/bulk-preview")
async def bulk_preview(body:dict,user=Depends(club)):
    return await preview(user,await ps.get_member(user["id"]),body)


@router.post("/partner/pricing/bulk-apply")
async def bulk_apply(body:dict,user=Depends(club)):
    owner=user["id"]
    key=ps.fingerprint([owner,"pricing",ps.ident(body.get("request_id"))])
    digest=ps.fingerprint(body)
    async def apply(s):
        prior=await db.partner_receipts.find_one({"_id":key},session=s)
        if prior:
            ps.require(prior["digest"]==digest,"Ключ уже использован",409)
            return prior["response"]
        member=await ps.get_member(owner,s)
        view=await preview(user,member,body)
        ps.require(view["preview_token"]==body.get("preview_token"),"Цены или условия изменились. Обновите предпросмотр.",409)
        products=dict(member["products"])
        products.update({r["id"]:view["rule"] for r in view["rows"]})
        await member_update(owner,member,{"products":products},s)
        response={"updated":len(view["rows"])}
        await db.partner_receipts.insert_one({"_id":key,"digest":digest,"response":response},session=s)
        return response
    return await ps.atomic(apply)


@router.post("/partner/loyalty")
@router.put("/partner/loyalty")
async def loyalty(body:dict,user=Depends(club)):
    system=body.get("system")
    ps.require(system in ps.SYSTEMS,"Неизвестная программа")
    async def apply(s):
        m=await ps.get_member(user["id"],s)
        await member_update(user["id"],m,{"reward_system":system},s)
        await db.users.update_one({"id":user["id"]},{"$set":{"reward_system":system}},session=s)
        return {"reward_system":system}
    return await ps.atomic(apply)


def contact_collection(kind):
    return db.partner_vehicles if kind=="vehicles" else db.partner_clients


async def owned(kind, owner, rid, session=None):
    row=await contact_collection(kind).find_one({"id":ps.ident(rid),"partner_id":owner,"deleted":{"$ne":True}},{"_id":0},session=session)
    ps.require(row,"Запись не найдена",404)
    return row


async def contact_list(kind,user):
    return await ps.records(contact_collection(kind),{"partner_id":user["id"],"deleted":{"$ne":True}})


async def contact_write(kind,user,body,rid=None,deleting=False):
    owner=user["id"]
    async def write(s):
        await ps.lock_wallet(owner,s)
        ps.require((await ps.get_member(owner,s))["partner_enabled"],"Партнерский доступ отключён",403)
        prior=await owned(kind,owner,rid,s) if rid else {}
        key=rid or str(uuid4())
        if deleting:
            await contact_collection(kind).update_one({"id":key,"partner_id":owner},{"$set":{"deleted":True}},session=s)
            if kind=="clients":
                await db.partner_vehicles.update_many({"client_id":key,"partner_id":owner},{"$set":{"deleted":True}},session=s)
            return {"success":True}
        row={"id":key,"partner_id":owner,"created_at":ps.now(),**prior}
        fields=("type","brand","model","vin","plate","year","note","name","engine","axle","registration_number","mileage") if kind=="vehicles" else ("name","phone","email","note","address","company")
        for f in fields:
            if f in body:
                value=body[f]
                row[f]=ps.text_value(str(value) if type(value) in (int,float) else value,2000 if f=="note" else 250)
        if kind=="vehicles":
            row.setdefault("type","truck")
            ps.require(row["type"] in ("truck","trailer","car","special"),"Неизвестный тип техники")
            ps.require(any(row.get(f) for f in ("name","brand","model","plate","vin")),"Укажите данные техники")
            ps.require(not row.get("year") or re.fullmatch(r"(19|20)\d{2}",row["year"]),"Проверьте год выпуска")
            if "client_id" in body:
                row["client_id"]=(await owned("clients",owner,body["client_id"],s))["id"] if body["client_id"] else None
        else:
            ps.require(row.get("name"),"Укажите имя клиента")
        await contact_collection(kind).replace_one({"_id":key,"partner_id":owner},{"_id":key,**row},upsert=True,session=s)
        return row
    return await ps.atomic(write)


def install_contacts(kind):
    path="/partner/"+kind
    @router.get(path,name=kind+"_list")
    async def listing(user=Depends(club)):
        return await contact_list(kind,user)
    @router.get(path+"/{rid}",name=kind+"_get")
    async def single(rid:str,user=Depends(club)):
        return await owned(kind,user["id"],rid)
    @router.post(path,name=kind+"_create")
    async def create(body:dict,user=Depends(club)):
        return await contact_write(kind,user,body)
    @router.put(path+"/{rid}",name=kind+"_update")
    @router.patch(path+"/{rid}",name=kind+"_patch")
    async def update(rid:str,body:dict,user=Depends(club)):
        return await contact_write(kind,user,body,rid)
    @router.delete(path+"/{rid}",name=kind+"_delete")
    async def delete(rid:str,user=Depends(club)):
        return await contact_write(kind,user,{},rid,True)


install_contacts("clients")
install_contacts("vehicles")


async def order_inputs(user,body):
    owner=user["id"]
    cart=body.get("items")
    ps.require(isinstance(cart,list) and 1<=len(cart)<=200,"Добавьте от 1 до 200 позиций")
    ctx={k:ps.text_value(body.get(k) or "",n) for k,n in (("full_name",160),("phone",80),("address",350),("promo_code",50),("note",1000))}
    ctx.update(delivery_method=body.get("delivery_method","delivery"),payment_method=body.get("payment_method","cash"))
    ps.require(ctx["delivery_method"] in ("pickup","delivery") and ctx["payment_method"] in ("cash","card"), "Проверьте способ получения или оплаты")
    client=await owned("clients",owner,body["client_id"]) if body.get("client_id") else None
    ctx["client_id"]=(client or {}).get("id")
    ctx["vehicle_id"]=body.get("vehicle_id") or None
    async def vehicle(vid):
        if not vid:
            return {}
        row=await owned("vehicles",owner,vid)
        ps.require(not client or not row.get("client_id") or row["client_id"]==client["id"],"Техника принадлежит другому клиенту")
        return row
    await vehicle(ctx["vehicle_id"])
    lines=[]
    rules={}
    for row in cart:
        ps.require(isinstance(row,dict),"Некорректная строка заказа")
        pid=ps.ident(row.get("product_id"))
        quantity=row.get("quantity")
        ps.require(type(quantity) is int and 1<=quantity<=100000,"Некорректное количество")
        v=await vehicle(row.get("vehicle_id") or ctx["vehicle_id"])
        line=dict(product_id=pid,quantity=quantity,vehicle_id=v.get("id"),vehicle_name=" ".join(str(v.get(f) or "") for f in ("brand","model","plate")).strip())
        if row.get("markup_type"):
            r=ps.rule({"type":row["markup_type"],"value":row.get("markup_value")})
            ps.require(pid not in rules or rules[pid]==r,"Наценка по одному артикулу должна совпадать")
            rules[pid]=r
            line.update(markup_type=r["type"],markup_value=r["value"])
        lines.append(line)
    return lines,ctx


async def get_quote(user,lines,ctx):
    from routes.orders import partner_quote_lines
    result=await partner_quote_lines(user,lines,ctx)
    return result,ps.fingerprint([user["id"],ctx,lines,result])


@router.post("/partner/quote")
async def quote(body:dict,user=Depends(club)):
    lines,ctx=await order_inputs(user,body)
    result,token=await get_quote(user,lines,ctx)
    return {**result,"quote_token":token}


@router.post("/partner/orders")
async def create_order(body:dict,user=Depends(club)):
    from routes.orders import place_partner_order, recover_partner_order
    key=ps.ident(body.get("request_id"))
    recovered=await recover_partner_order(user["id"],key,body)
    if recovered:
        return await private_order(recovered["id"],user["id"])
    lines,ctx=await order_inputs(user,body)
    result,token=await get_quote(user,lines,ctx)
    expected=ps.kopecks(ps.number(body.get("expected_total")))
    ps.require(token==body.get("quote_token") and ps.kopecks(result["total"])==expected,
               "Условия изменились. Обновите расчёт.",409)
    ctx["_expected_quote"]=result
    ctx["_raw_body"]=body
    order=await place_partner_order(user,lines,ctx,key)
    return await private_order(order["id"],user["id"])


async def private_order(oid,owner=None):
    query={"_id":ps.ident(oid)}
    if owner:
        query["partner_id"]=owner
    row=await db.partner_order_snapshots.find_one(query,{"_id":0})
    ps.require(row,"Заказ не найден",404)
    return row


@router.get("/partner/orders")
async def orders(user=Depends(club)):
    return await ps.records(db.partner_order_snapshots,{"partner_id":user["id"]})


@router.get("/partner/orders/{oid}")
async def order(oid:str,user=Depends(club)):
    return await private_order(oid,user["id"])


@router.get("/partner/orders/{oid}/invoice")
async def invoice(oid:str,user=Depends(club)):
    return ps.invoice(await private_order(oid,user["id"]))


@router.get("/partner/orders/{oid}/statement")
async def statement(oid:str,user=Depends(club)):
    return ps.statement(await private_order(oid,user["id"]),await ps.activity(user["id"]))


@router.get("/partner/earnings")
async def earnings(user=Depends(club)):
    return ps.earnings(*await ps.activity(user["id"]))


@router.get("/partner/payouts")
async def payouts(user=Depends(club)):
    return await ps.records(db.partner_payouts,{"partner_id":user["id"]})


@router.post("/partner/payouts")
async def request_payout(body:dict,user=Depends(club)):
    return await ps.request_payout(user["id"],body)


@router.get("/admin/partner/settings")
async def settings(user=Depends(admin)):
    return await ps.settings()


@router.patch("/admin/partner/settings")
@router.put("/admin/partner/settings")
async def update_settings(body:dict,user=Depends(admin)):
    async def write(s):
        old=await ps.settings(s)
        current=ps.normalize_settings(body,old)
        changes=[{"key":k,"label":SETTINGS_LABELS[k],"before":old[k],"after":current[k]} for k in old if current[k]!=old[k]]
        if changes:
            await db.partner_settings.update_one({"_id":"global"},{"$set":current},upsert=True,session=s)
            key=str(uuid4())
            await db.admin_setting_changes.insert_one({"_id":key,"id":key,"actor_id":user["id"],"actor":user.get("name") or user["id"],
                "at":ps.now(),"feature":"partner_club","title":"Условия партнёрского клуба","audience":"Партнёры","changes":changes},session=s)
        return current
    return await ps.atomic(write)


SETTINGS_LABELS={"cashback_percent":"Кэшбэк с базы, %","markup_share_percent":"Доля наценки, %","points_per_100":"Баллы за 100 ₽",
                 "ozon_percent":"Сертификат Ozon, %","conditions":"Условия участия","max_markup_percent":"Предел наценки, %"}


@router.get("/admin/partner/members")
async def members(user=Depends(admin)):
    users=await db.users.find({"role":{"$in":["user","client"]}},{"_id":0,"id":1,"name":1,"email":1,"phone":1,"customer_status":1}).sort("name",1).to_list(None)
    active={r["_id"]:r async for r in db.partner_members.find({})}
    global_terms=await ps.settings()
    out=[]
    for u in users:
        m=active.get(u["id"],{})
        m={**dict(partner_enabled=False,ever_partner=False,terms={},markup=ps.ZERO_RULE,reward_system=None),**m,
           "effective_terms":{**global_terms,**m.get("terms",{})}}
        amounts=ps.earnings(*await ps.activity(u["id"])) if m["ever_partner"] else ps.earnings([],[],[])
        out.append({**profile_data(u,m),**{k:v for k,v in amounts.items() if k not in ("entries","payouts")}})
    return out


@router.patch("/admin/partner/members/{uid}")
@router.put("/admin/partner/members/{uid}")
async def update_member(uid:str,body:dict,user=Depends(admin)):
    ps.ident(uid)
    async def write(s):
        u=await db.users.find_one({"id":uid,"role":{"$in":["user","client"]}},{"_id":0,"id":1,"phone":1,"name":1,"email":1,"customer_status":1,"reward_system":1},session=s)
        ps.require(u,"Клиент не найден",404)
        m=await ps.get_member(uid,s)
        en=body.get("partner_enabled",m["partner_enabled"])
        ps.require(type(en) is bool,"Проверьте статус участника")
        terms=ps.normalize_settings(body.get("terms",{}),m["terms"],True)
        system=body.get("reward_system",m["reward_system"])
        if "reward_system" not in body and en and not system:
            system=u.get("reward_system") or "cashback"
        if "reward_system" not in body and not en and system=="cashback":
            system=None
        ps.require(system is None or system in ps.SYSTEMS,"Неизвестная программа")
        ps.require(system!="cashback" or en,"Кэшбэк доступен только партнёру")
        await db.partner_members.update_one({"_id":uid},{"$set":dict(ever_partner=m["ever_partner"] or en,partner_enabled=en,
             terms=terms,reward_system=system),"$inc":{"revision":1,"access_epoch":int(en!=m["partner_enabled"])},
             "$setOnInsert":{"markup":ps.ZERO_RULE,"products":{}}},upsert=True,session=s)
        await db.users.update_one({"id":uid},{"$set":{"reward_system":system}},session=s)
        return profile_data(u,await ps.get_member(uid,s))
    return await ps.atomic(write)


@router.get("/admin/partner/orders")
async def admin_orders(user=Depends(admin)):
    return await ps.records(db.partner_order_snapshots,{})


@router.get("/admin/partner/payouts")
async def admin_payouts(user=Depends(admin)):
    return await ps.records(db.partner_payouts,{})


@router.get("/admin/partner/ledger")
async def ledger(user=Depends(admin)):
    return await ps.records(db.partner_ledger,{})


@router.get("/admin/partner/overview")
async def overview(user=Depends(admin)):
    return dict(settings=await ps.settings(),members=await members(user),orders=await admin_orders(user),
                payouts=await admin_payouts(user),entries=await ledger(user))


@router.post("/admin/partner/payouts")
async def admin_request_payout(body:dict,user=Depends(admin)):
    return await ps.request_payout(ps.ident(body.get("partner_id")),body,admin=True)


@router.post("/admin/partner/payouts/{pid}/status")
async def update_payout(pid:str,body:dict,user=Depends(admin)):
    return await ps.payout_status(ps.ident(pid),body.get("status"))


@router.post("/admin/partner/orders/{oid}/{action}")
async def order_action(oid:str,action:str,body:dict,user=Depends(admin)):
    from routes.admin import update_order_status
    row=await private_order(oid)
    if action=="return":
        from routes.returns import admin_partner_return
        lookup={l["line_id"]:l for l in row["items"]}
        by_product={}
        by_line={}
        ps.require(isinstance(body.get("items"),list) and body["items"],"Выберите позиции")
        for r in body["items"]:
            ps.require(isinstance(r,dict),"Проверьте позиции")
            lid=r.get("line_id")
            qty=r.get("quantity")
            ps.require(lid in lookup and lid not in by_line and type(qty) is int and 1<=qty<=lookup[lid]["quantity"],"Проверьте позиции")
            by_line[lid]=qty
            pid=lookup[lid]["product_id"]
            by_product[pid]=by_product.get(pid,0)+qty
        await admin_partner_return(oid,by_product,ps.ident(body.get("request_id")),user,items_by_line=by_line)
    else:
        ps.require(action in ("complete","cancel"),"Операция не найдена",404)
        desired="completed" if action=="complete" else "cancelled"
        if row["status"]==desired:
            return row
        ps.require(row["status"] in ("pending","partially_fulfilled"), "Используйте возврат для отгруженного заказа",409)
        from purchase_transaction import private_transition
        async def change_status():
            if action=="complete" and row["reward_system"]=="ozon" and row["base_reward"]>0:
                from routes.orders import toggle_ozon_certificate
                ps.require(body.get("certificate_handed_over") is True,"Подтвердите передачу сертификата Ozon")
                await toggle_ozon_certificate(oid,{"issued":True},user)
            return await update_order_status(oid,desired,user)
        await private_transition(oid,change_status)
    return await private_order(oid)


@router.post("/partner/finder")
async def finder(body:dict,user=Depends(club)):
    from routes.parts_finder import FinderQuery, _find_candidates, _ai_rank, _get_settings
    query=ps.text_value(body.get("query",""),1200)
    ps.require(query,"Введите запрос")
    vehicle=await owned("vehicles",user["id"],body["vehicle_id"]) if body.get("vehicle_id") else {}
    fields={k:ps.text_value(str(body.get(k) or vehicle.get(k) or ""),100) for k in ("vin","brand","model","year","engine","axle")}
    request=FinderQuery(query=query,**fields)
    candidates=await _find_candidates(request)
    ranked=await _ai_rank(request,candidates) if candidates and (await _get_settings())["ai_enabled"] else None
    ids=[r["id"] for r in (ranked if ranked is not None else candidates) if r.get("id")][:8]
    member=await ps.get_member(user["id"])
    rows={p["id"]:p for p in await catalog_rows(user,member,ids)}
    results=[rows[pid] for pid in ids if pid in rows]
    return {"results":results,"count":len(results),"note":"Совместимость по VIN уточните у менеджера."}


async def assigned(user,session=None):
    uid=user.get("manager_id")
    return (await db.users.find_one({"id":uid,"role":"manager","blocked":{"$ne":True},"deleted_at":None},{"_id":0,"id":1,"name":1},session=session)) if uid else None


async def manager(user=Depends(get_current_user)):
    ps.require(user.get("role")=="manager" and not user.get("partner_mode"),"Доступно менеджеру",403)
    return user


async def thread_messages(key,session=None):
    return await db.partner_messages.find({"thread_id":key},{"_id":0,"thread_id":0},session=session).sort([("created_at",1),("id",1)]).to_list(None)


async def post_message(key,owner,mid,sender,value,session):
    text=ps.text_value(value or "",4000)
    ps.require(text,"Введите сообщение")
    row=dict(id=str(uuid4()),sender_type=sender,text=text,created_at=ps.now())
    update={"$set":{"last_text":text,"updated_at":row["created_at"]},"$setOnInsert":{"id":key,"partner_id":owner,"manager_id":mid}}
    if sender=="user":
        update["$inc"]={"unread":1}
    else:
        update["$set"]["unread"]=0
    await db.partner_threads.update_one({"_id":key},update,upsert=True,session=session)
    await db.partner_messages.insert_one({"_id":row["id"],"thread_id":key,**row},session=session)
    return row


@router.get("/partner/support")
async def support(user=Depends(club)):
    mid=await assigned(user)
    key=ps.fingerprint([user["id"],mid["id"]]) if mid else None
    return {"manager":{"name":mid.get("name","")} if mid else None,"messages":await thread_messages(key) if key else []}


@router.post("/partner/support")
async def send_support(body:dict,user=Depends(club)):
    async def write(s):
        owner=await db.users.find_one({"id":user["id"],"blocked":{"$ne":True}},{"manager_id":1},session=s) or {}
        mid=await assigned(owner,s)
        ps.require(mid,"Обратитесь к администратору для назначения менеджера",409)
        key=ps.fingerprint([user["id"],mid["id"]])
        return await post_message(key,user["id"],mid["id"],"user",body.get("text"),s)
    return await ps.atomic(write)


async def manager_thread(key,user,session=None):
    t=await db.partner_threads.find_one({"_id":key,"manager_id":user["id"]},{"_id":0},session=session)
    ps.require(t and await db.users.find_one({"id":t["partner_id"],"role":"user","manager_id":user["id"],"blocked":{"$ne":True}},{"_id":1},session=session),
               "Диалог не найден",404)
    return t


@router.get("/manager/conversations")
async def conversations(user=Depends(manager)):
    clients={r["id"]:r.get("name") or "Клиент" async for r in db.users.find({"role":"user","manager_id":user["id"],"blocked":{"$ne":True}},{"id":1,"name":1})}
    return [{"id":r["id"],"user_name":clients[r["partner_id"]],"last_text":r["last_text"],"updated_at":r["updated_at"],"unread":r.get("unread",0)}
            async for r in db.partner_threads.find({"manager_id":user["id"],"partner_id":{"$in":list(clients)}}).sort("updated_at",-1)]


@router.get("/manager/conversations/{key}/messages")
async def messages(key:str,user=Depends(manager)):
    async def read(s):
        await manager_thread(key,user,s)
        await db.partner_threads.update_one({"_id":key,"manager_id":user["id"]},{"$set":{"unread":0}},session=s)
        return await thread_messages(key,s)
    return await ps.atomic(read)


@router.post("/manager/conversations/{key}/send")
async def reply(key:str,body:dict,user=Depends(manager)):
    async def write(s):
        t=await manager_thread(key,user,s)
        return await post_message(key,t["partner_id"],user["id"],"manager",body.get("text"),s)
    return await ps.atomic(write)
