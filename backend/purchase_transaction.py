"""Bind legacy checkout helpers to the same Motor session, including on automatic retries."""
from contextvars import ContextVar
from pymongo.errors import OperationFailure
from fastapi import HTTPException

_session = ContextVar("purchase_session", default=None)
_outbox = ContextVar("purchase_callbacks", default=None)


class _Collection:
    def __init__(self, collection, session):
        self.collection = collection
        self.session = session

    def __getattr__(self, name):
        method = getattr(self.collection, name)
        def call(*args, **kwargs):
            kwargs["session"] = kwargs.get("session") or self.session
            return method(*args, **kwargs)
        return call


class PurchaseDatabase:
    def __init__(self, database):
        self.database = database

    def __getitem__(self, name):
        collection = self.database[name]
        session = _session.get()
        return _Collection(collection, session) if session is not None else collection

    def __getattr__(self, name):
        if _session.get() is None:
            return getattr(self.database, name)
        return self[name]


async def after_purchase(callback, *args):
    queue = _outbox.get()
    if queue is None:
        await callback(*args)
    else:
        queue.append((callback, args))


async def run_purchase(client, callback):
    async with await client.start_session() as session:
        async def run(tx):
            queue = []
            current = _session.set(tx)
            pending = _outbox.set(queue)
            try:
                return await callback(), queue
            finally:
                _outbox.reset(pending)
                _session.reset(current)
        try:
            result, queue = await session.with_transaction(run)
        except OperationFailure as error:
            if error.code in (20, 263):
                raise HTTPException(503, "Для оформления требуется MongoDB с поддержкой транзакций") from error
            raise
    for handler, args in queue:
        await handler(*args)
    return result


def current_session():
    return _session.get()


async def existing_private_order(order_id):
    from database import db
    return await db.partner_order_snapshots.find_one({"_id":order_id},{"_id":1})


async def private_transition(order_id, callback):
    from database import client
    if current_session() is not None or not await existing_private_order(order_id):
        return await callback()
    return await run_purchase(client, callback)
