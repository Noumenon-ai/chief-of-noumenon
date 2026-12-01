"""Managed sign-in selection uses the existing client and an isolated transport."""
import json

import pytest
from app.core.config import settings
from tests.routers.test_composio_api import (  # noqa: F401
    app, factory, auth_settings, client, login, pairing_code, set_owner,
    composio, owner_id, admin, PATH, KEY,
)


async def test_default_routes_and_link_callback(admin, composio, monkeypatch):
    assert (await admin.get(PATH + '/route/gmail')).json() == {'route': 'setup', 'reason': 'key_required'}
    assert composio.calls == []
    await admin.put(PATH + '/key', json={'api_key': KEY})
    assert (await admin.get(PATH + '/route/gmail')).json() == {'route': 'composio', 'reason': None}
    composio.toolkits['notion']['composio_managed_auth_schemes'] = []
    assert (await admin.get(PATH + '/route/notion')).json() == {'route': 'local', 'reason': 'own_credentials'}
    composio.toolkits['slack']['no_auth'] = True
    assert (await admin.get(PATH + '/route/slack')).json() == {'route': 'local', 'reason': 'no_auth'}
    assert (await admin.get(PATH + '/route/absent')).json() == {'route': 'local', 'reason': 'not_available'}
    monkeypatch.setattr(settings, 'FRONTEND_ORIGINS', 'http://localhost:3000')
    monkeypatch.setattr(settings, 'OPEN_DOTS_PUBLIC_URL', 'https://chief.noumenon-ai.com')
    bodies = []
    handler = composio.handler
    def capture(request):
        if request.url.path.endswith('/link'):
            bodies.append(json.loads(request.content))
        return handler(request)
    # The dependency's transport resolves the handler when each client is made.
    monkeypatch.setattr(composio, 'handler', capture)
    for origin in ['http://localhost:3000', 'https://chief.noumenon-ai.com']:
        response = await admin.post(PATH + '/connect', json={'toolkit': 'gmail', 'return_origin': origin})
        assert response.status_code == 201, response.text
        assert bodies[-1]['callback_url'] == origin + '/apps/?connected=1'
        assert KEY not in response.text
    response = await admin.post(PATH + '/connect', json={'toolkit': 'notion', 'return_origin': 'http://localhost:3000'})
    assert response.status_code == 409


@pytest.mark.parametrize('origin', ['https://evil.example', 'https://chief.noumenon-ai.com.evil.example',
    'https://chief.noumenon-ai.com@evil.example', 'https://chief.noumenon-ai.com/path',
    'https://chief.noumenon-ai.com?next=https://evil.example', 'https://chief.noumenon-ai.com#fragment',
    'javascript:alert(1)', 'file:///etc/passwd', '//chief.noumenon-ai.com', '../apps',
    'https://chief.noumenon-ai.com\\@evil.example', 'https://chief.noumenon-ai.com\n', 'x' * 513])
async def test_untrusted_origins_never_create_a_link(admin, composio, monkeypatch, origin):
    monkeypatch.setattr(settings, 'OPEN_DOTS_PUBLIC_URL', 'https://chief.noumenon-ai.com')
    response = await admin.post(PATH + '/connect', json={'toolkit': 'gmail', 'return_origin': origin})
    assert response.status_code == 422
    assert not composio.calls


@pytest.mark.parametrize('provider', ['%2e%2e', 'gmail%2F..', 'x' * 65, 'shell', 'gmail%00'])
async def test_provider_input_is_bounded(admin, composio, provider):
    response = await admin.get(PATH + '/route/' + provider)
    assert response.status_code in (404, 422)
    assert not composio.calls


async def test_route_errors_do_not_echo_project_key(admin, composio, caplog):
    await admin.put(PATH + '/key', json={'api_key': KEY})
    composio.fail_next['GET /toolkits/'] = 500
    response = await admin.get(PATH + '/route/gmail')
    assert response.status_code == 502
    assert KEY not in response.text and KEY not in caplog.text


async def test_route_requires_owner_scope(app, factory, composio, owner_id):
    await set_owner(factory)
    async with client(app) as anonymous:
        assert (await anonymous.get(PATH + '/route/gmail')).status_code == 401
    async with client(app) as owner, client(app) as phone:
        session = await login(owner)
        code = await pairing_code(owner, session['csrf_token'], scope='chat')
        token = (await phone.post('/api/v1/auth/pair', json={'code': code})).json()['token']
        assert (await phone.get(PATH + '/route/gmail', headers={'Authorization': f'Bearer {token}'})).status_code == 403
    assert not composio.calls


async def test_reconnect_uses_original_alias_and_refuses_account_switch(admin, composio, monkeypatch):
    import httpx
    await admin.put(PATH + '/key', json={'api_key': KEY})
    await admin.post(PATH + '/connect', json={'toolkit': 'gmail', 'alias': 'Work'})
    composio.accounts[0]['status'] = 'EXPIRED'
    monkeypatch.setattr(settings, 'FRONTEND_ORIGINS', 'http://localhost:3000')
    original = composio.handler
    links = []
    def reconnect(request):
        if request.url.path.endswith('/link'):
            links.append(json.loads(request.content))
            return httpx.Response(201, json={'redirect_url': composio.link_url, 'connected_account_id': 'ca_1'})
        return original(request)
    monkeypatch.setattr(composio, 'handler', reconnect)
    body = {'toolkit': 'gmail', 'account_id': 'ca_1', 'return_origin': 'http://localhost:3000'}
    response = await admin.post(PATH + '/connect', json=body)
    assert response.status_code == 201 and response.json()['account_id'] == 'ca_1'
    assert links[0]['alias'] == 'Work'
    assert (await admin.post(PATH + '/connect', json={**body, 'toolkit': 'github'})).status_code == 404
    assert (await admin.post(PATH + '/connect', json={**body, 'account_id': 'another_owner'})).status_code == 404
    monkeypatch.setattr(composio, 'handler', original)
    # If the provider creates a replacement, never silently transfer existing grants.
    assert (await admin.post(PATH + '/connect', json=body)).status_code == 409
