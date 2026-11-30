from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
import uuid
import pytest
from httpx import AsyncClient, ASGITransport
from sqlalchemy import delete, select
from app.auth import store
from app.core.config import settings
from app.db.models import AppSetting, Notification
from app.db.models.attention import OwnerActivity, PushSubscription, PushDelivery
from app.routers.threads import get_runtime
from app.services import attention, web_push
from tests.auth.test_auth_api import app, auth_settings, factory, set_owner, login  # noqa: F401
from tests.services.test_attention import key_material


@pytest.fixture
async def api(app, factory, monkeypatch, tmp_path):
    monkeypatch.setattr(settings, 'LOCAL_EXECUTION_ENABLED', True)
    monkeypatch.setattr(web_push, 'key_path', lambda: tmp_path/'vapid.pem')
    await set_owner(factory)
    rt = SimpleNamespace(session=factory, owner_id='attention-api-'+uuid.uuid4().hex)
    app.dependency_overrides[get_runtime] = lambda: rt
    async with AsyncClient(transport=ASGITransport(app, client=('203.0.113.7', 4000)), base_url='http://dots.example.com') as client:
        yield client, rt
    async with factory() as db:
        await db.execute(delete(AppSetting).where(AppSetting.updated_by == rt.owner_id))
        await db.execute(delete(Notification).where(Notification.owner_id == rt.owner_id))
        await db.commit()


async def bearer(factory, scopes='chat'):
    async with factory() as db:
        token, row = await store.create_session(db, kind='device', scopes=scopes, label='Phone')
        return {'Authorization': 'Bearer '+token}, row.id


@pytest.mark.parametrize('method,path', [('GET','/away'), ('POST','/activity'), ('POST','/away/dismiss'), ('GET','/settings'), ('PUT','/settings'), ('GET','/push/key'), ('GET','/push/subscriptions'), ('POST','/push/subscriptions'), ('DELETE','/push/subscriptions/1'), ('POST','/push/subscriptions/1/test')])
async def test_no_auth_and_assistant_refusal(api, factory, method, path):
    client, rt = api
    assert (await client.request(method, '/api/v1/attention'+path, json={})).status_code == 401
    headers, _ = await bearer(factory, 'assistant admin')
    assert (await client.request(method, '/api/v1/attention'+path, json={}, headers=headers)).status_code == 403


async def test_polling_does_not_count_but_interactive_request_does(api, factory, monkeypatch):
    def global_session():
        pytest.fail('Every route must use the fixture database, not a pool from another event loop.')
    monkeypatch.setattr('app.db.session.AsyncSessionLocal', global_session)
    client, rt = api; headers, sid = await bearer(factory)
    before = datetime.now(UTC)-timedelta(hours=1)
    async with factory() as db:
        await attention.activity(db, rt.owner_id, sid, before)
    for _ in range(3):
        assert (await client.get('/api/v1/auth/session', headers=headers)).status_code == 200
        assert (await client.get('/api/v1/attention/away', headers=headers)).status_code == 200
        assert (await client.get('/api/v1/attention/push/subscriptions', headers=headers)).status_code == 200
    async with factory() as db:
        assert (await db.get(OwnerActivity, sid)).last_activity_at == before
    assert (await client.post('/api/v1/attention/activity', headers=headers)).status_code == 204
    async with factory() as db:
        row = await db.get(OwnerActivity, sid)
        assert row.last_activity_at > before and row.away_since == before
    # A cookie mutation still requires CSRF, even for a harmless timestamp.
    result = await login(client)
    assert (await client.post('/api/v1/attention/activity')).status_code == 403
    assert (await client.post('/api/v1/attention/activity', headers={'X-CSRF-Token': result['csrf_token']})).status_code == 204


async def test_subscription_owner_session_bounds_test_and_removal(api, factory):
    client, rt = api; headers, sid = await bearer(factory)
    _, public, auth = key_material()
    payload = dict(endpoint='https://8.8.8.8/push/test', keys=dict(p256dh=public, auth=auth))
    url = '/api/v1/attention/push/subscriptions'
    response = await client.post(url, json=payload, headers=headers)
    assert response.status_code == 201, response.text
    identifier = response.json()['id']
    assert 'endpoint' not in response.json() and 'keys' not in response.json()
    assert (await client.post(url, json=payload, headers=headers)).json()['id'] == identifier
    another, _ = await bearer(factory)
    assert (await client.get(url, headers=another)).json() == []
    for method, suffix in [('DELETE',''), ('POST','/test')]:
        assert (await client.request(method, f'{url}/{identifier}{suffix}', headers=another)).status_code == 404
    assert (await client.post(url, json=payload, headers=another)).status_code == 409
    for changed in ({'endpoint':'https://127.0.0.1/secret'}, {'endpoint':'https://8.8.8.8/'+'x'*2048}, {'owner_id':'wrong'}, {'session_id':123}, {'keys':{'p256dh':public, 'auth':'bad'}}, {'endpoint':'../../secret'}):
        assert (await client.post(url, json=payload | changed, headers=headers)).status_code == 422
    rt.owner_id = 'wrong-owner'
    assert (await client.delete(f'{url}/{identifier}', headers=headers)).status_code == 404
    async with factory() as db:
        row = await db.get(PushSubscription, identifier); rt.owner_id = row.owner_id
    assert (await client.post(f'{url}/{identifier}/test', headers=headers)).status_code == 202
    assert (await client.post(f'{url}/{identifier}/test', headers=headers)).status_code == 429
    async with factory() as db:
        row = await db.scalar(select(PushDelivery).where(PushDelivery.subscription_id == identifier))
        assert row.status == 'pending' and row.attempts == 0
    assert (await client.delete(f'{url}/{identifier}', headers=headers)).status_code == 204
    assert (await client.get(url, headers=headers)).json() == []


async def test_settings_validation_and_chat_read_only(api, factory):
    client, rt = api; chat, _ = await bearer(factory); admin, _ = await bearer(factory, 'admin chat')
    url = '/api/v1/attention/settings'
    assert (await client.get(url, headers=chat)).json()['options'] == attention.DEFAULTS
    assert (await client.put(url, headers=chat, json=attention.DEFAULTS)).status_code == 403
    for change in ({'away_minutes':14}, {'away_minutes':1441}, {'away_minutes':True}, {'vapid_subject':'../../key'}, {'vapid_subject':'mailto:x@localhost\r\nHeader:x'}, {'approval':'yes'}, {'owner_id':'foreign'}):
        assert (await client.put(url, headers=admin, json=attention.DEFAULTS | change)).status_code == 422
    options = attention.DEFAULTS | {'away_minutes':1440, 'routine_success':True, 'urgent_bypass':True}
    assert (await client.put(url, headers=admin, json=options)).json()['options'] == options
    assert (await client.get(url, headers=chat)).json()['options'] == options
    assert (await client.get('/api/v1/attention/events?since=2026-11-29&until=2026-11-30', headers=chat)).status_code == 422
