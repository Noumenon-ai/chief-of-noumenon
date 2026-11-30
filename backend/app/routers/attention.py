"""Human session-bound attention and push APIs; never accept owner/session ids."""
import asyncio
import hashlib
import re
import uuid
from typing import Annotated
from datetime import UTC, datetime
from urllib.parse import urlsplit
from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError
from app.auth.middleware import principal_of
from app.db.models import AuthSession
from app.db.models.attention import OwnerActivity, PushSubscription, PushDelivery
from app.db.transactions import begin_write
from app.routers.threads import get_runtime
from app.services import attention, chief_preferences, web_push
from app.services.local_access_policy import require_local_access

Identifier = Annotated[int, Path(gt=0, le=9223372036854775807)]

router = APIRouter(prefix='/attention', tags=['Notifications'], dependencies=[Depends(require_local_access)])


def person(request: Request):
    principal = principal_of(request.scope)
    if not principal or not principal.session_id or 'assistant' in principal.scopes or not {'chat', 'admin'} & set(principal.scopes):
        raise HTTPException(403, 'A signed-in browser or paired chat device is required.')
    return principal


class Options(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    away_minutes: int = Field(30, ge=15, le=1440)
    vapid_subject: str = Field('mailto:owner@localhost', max_length=254)
    urgent_bypass: bool = False
    approval: bool = True
    job_plan: bool = True
    job_result: bool = True
    routine_failed: bool = True
    routine_needs_input: bool = True
    routine_success: bool = False
    test_finished: bool = True
    delegated_finished: bool = True
    reminder: bool = True
    inbox_urgent: bool = True

    @field_validator('vapid_subject')
    @classmethod
    def subject(cls, value):
        if not re.fullmatch(r'mailto:[A-Za-z0-9.!#$%&\x27*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+', value):
            raise ValueError('Use a mailto contact address')
        return value


class Keys(BaseModel):
    model_config = ConfigDict(extra='forbid')
    p256dh: str = Field(min_length=86, max_length=100)
    auth: str = Field(min_length=22, max_length=32)


class Subscription(BaseModel):
    model_config = ConfigDict(extra='forbid')
    endpoint: str = Field(min_length=10, max_length=2048)
    keys: Keys


@router.post('/activity', status_code=204)
async def record_activity(principal=Depends(person), rt=Depends(get_runtime)):
    async with rt.session() as db:
        await attention.activity(db, rt.owner_id, principal.session_id)
    return Response(status_code=204)


@router.get('/away')
async def away(history: bool = False, principal=Depends(person), rt=Depends(get_runtime)):
    async with rt.session() as db:
        return await attention.summary(db, rt.owner_id, principal.session_id, admin=principal.is_admin, history=history)


@router.post('/away/dismiss', status_code=204)
async def dismiss(principal=Depends(person), rt=Depends(get_runtime)):
    async with rt.session() as db:
        await begin_write(db)
        row = await db.get(OwnerActivity, principal.session_id)
        if row and row.owner_id == rt.owner_id:
            row.dismissed = True
        await db.commit()
    return Response(status_code=204)


@router.get('/events')
async def events(since: datetime, until: datetime, offset: int = Query(0, ge=0, le=100000), principal=Depends(person), rt=Depends(get_runtime)):
    if since.tzinfo is None or until.tzinfo is None or since > until:
        raise HTTPException(422, 'Use an ordered window with timezone offsets.')
    async with rt.session() as db:
        items = await attention.events(db, rt.owner_id, since, until, admin=principal.is_admin)
    return dict(items=items[offset:offset+50], total=len(items), more=max(0, len(items)-offset-50))


@router.get('/settings')
async def get_settings(principal=Depends(person), rt=Depends(get_runtime)):
    async with rt.session() as db:
        return dict(options=await attention.preferences(db, rt.owner_id), can_edit=principal.is_admin)


@router.put('/settings')
async def save_settings(payload: Options, principal=Depends(person), rt=Depends(get_runtime)):
    if not principal.is_admin:
        raise HTTPException(403, 'Only the owner can change notification preferences.')
    async with rt.session() as db:
        await begin_write(db)
        await chief_preferences.put_value(db, rt.owner_id, 'attention', payload.model_dump())
        await db.commit()
    return dict(options=payload.model_dump(), can_edit=True)


@router.get('/push/key')
async def push_key(principal=Depends(person)):
    return {'public_key': await asyncio.to_thread(web_push.public_key)}


def describe(row, session_id):
    return dict(id=row.id, current=row.session_id == session_id, created_at=row.created_at,
                last_success_at=row.last_success_at, failure_count=row.failure_count,
                service=urlsplit(row.endpoint).hostname)


@router.get('/push/subscriptions')
async def subscriptions(principal=Depends(person), rt=Depends(get_runtime)):
    async with rt.session() as db:
        rows = await db.scalars(select(PushSubscription).where(PushSubscription.owner_id == rt.owner_id,
                                                               PushSubscription.session_id == principal.session_id))
        return [describe(row, principal.session_id) for row in rows]


@router.post('/push/subscriptions', status_code=201)
async def subscribe(payload: Subscription, principal=Depends(person), rt=Depends(get_runtime)):
    try:
        web_push.validate_keys(payload.keys.p256dh, payload.keys.auth)
        await web_push.endpoint_address(payload.endpoint)
    except ValueError:
        raise HTTPException(422, 'Use a valid public HTTPS browser push subscription.') from None
    digest = hashlib.sha256(payload.endpoint.encode()).hexdigest()
    async with rt.session() as db:
        await begin_write(db)
        # Serialize subscription changes across sessions on both databases.
        await db.scalar(select(AuthSession).where(AuthSession.id == principal.session_id).with_for_update())
        row = await db.scalar(select(PushSubscription).where(PushSubscription.endpoint_hash == digest))
        if row and (row.owner_id != rt.owner_id or row.session_id != principal.session_id):
            raise HTTPException(409, 'This subscription belongs to another session.')
        if row is None:
            count = await db.scalar(select(func.count()).select_from(PushSubscription).where(PushSubscription.session_id == principal.session_id))
            if count >= 10:
                raise HTTPException(409, 'Remove an existing subscription first.')
            row = PushSubscription(owner_id=rt.owner_id, session_id=principal.session_id, endpoint=payload.endpoint,
                                   endpoint_hash=digest, p256dh=payload.keys.p256dh, auth=payload.keys.auth,
                                   created_at=datetime.now(UTC), failure_count=0)
            db.add(row)
        else:
            row.p256dh, row.auth = payload.keys.p256dh, payload.keys.auth
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            raise HTTPException(409, 'This subscription is already registered.') from None
        return describe(row, principal.session_id)


async def owned_subscription(db, rt, principal, identifier):
    row = await db.scalar(select(PushSubscription).where(PushSubscription.id == identifier).with_for_update())
    if not row or row.owner_id != rt.owner_id or row.session_id != principal.session_id:
        raise HTTPException(404, 'Subscription not found.')
    return row


@router.delete('/push/subscriptions/{identifier}', status_code=204)
async def unsubscribe(identifier: Identifier, principal=Depends(person), rt=Depends(get_runtime)):
    async with rt.session() as db:
        await begin_write(db)
        row = await owned_subscription(db, rt, principal, identifier)
        await web_push.remove(db, row)
        await db.commit()
    return Response(status_code=204)


@router.post('/push/subscriptions/{identifier}/test', status_code=202)
async def test_push(identifier: Identifier, principal=Depends(person), rt=Depends(get_runtime)):
    async with rt.session() as db:
        await begin_write(db)
        row = await owned_subscription(db, rt, principal, identifier)
        now = datetime.now(UTC)
        from datetime import timedelta
        recent = await db.scalar(select(PushDelivery.id).where(PushDelivery.subscription_id == row.id,
                            PushDelivery.kind == 'test', PushDelivery.created_at > now - timedelta(minutes=1)))
        if recent:
            raise HTTPException(429, 'Wait one minute before another test.')
        db.add(PushDelivery(subscription_id=row.id, event_key='test:' + uuid.uuid4().hex, kind='test',
                            url='/notifications/', created_at=now, next_attempt_at=now, status='pending', attempts=0))
        await db.commit()
    return {'queued': True}
