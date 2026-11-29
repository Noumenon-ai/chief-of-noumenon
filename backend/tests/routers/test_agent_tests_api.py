from types import SimpleNamespace
from unittest.mock import AsyncMock
import pytest
from app.core.config import settings
from app.routers.threads import get_runtime
from app.services import agent_tests
from tests.auth.test_auth_api import app, factory, auth_settings, client, login, pairing_code, set_owner  # noqa: F401


@pytest.mark.parametrize('scope', ['chat', 'files', 'manage', 'assistant'])
async def test_person_scopes_and_bounded_input(app, factory, monkeypatch, scope):
    monkeypatch.setattr(settings, 'LOCAL_EXECUTION_ENABLED', True)
    await set_owner(factory)
    app.dependency_overrides[get_runtime] = lambda: SimpleNamespace(session=factory, owner_id='test-owner')
    action = AsyncMock(return_value={'status': 'succeeded'})
    monkeypatch.setattr(agent_tests, 'start', action)
    monkeypatch.setattr(agent_tests, 'act', action)
    async with client(app) as anonymous:
        assert (await anonymous.post('/api/v1/agent-tests/1/run', json={})).status_code == 401
    async with client(app) as owner_client, client(app) as device:
        session = await login(owner_client)
        code = await pairing_code(owner_client, session['csrf_token'], scope=scope)
        token = (await device.post('/api/v1/auth/pair', json={'code': code})).json()['token']
        device.headers['Authorization'] = 'Bearer ' + token
        for route in ['run', 'keep', 'change']:
            assert (await device.post('/api/v1/agent-tests/1/' + route, json={})).status_code == (200 if scope == 'manage' else 403)
        if scope == 'manage':
            for body in [{'sample': 'x' * 2001}, {'correction': 'x' * 2001}, {'owner_id': '../other'}, {'approval_mode': 'accept_edits'}, {'agent_id': 1}]:
                assert (await device.post('/api/v1/agent-tests/1/run', json=body)).status_code == 422
            assert (await device.get('/api/v1/agent-tests/9999999999999999999999999')).status_code == 422
            assert (await device.get('/api/v1/agent-tests/999999')).status_code == 404
            assert (await device.delete('/api/v1/agents/1')).status_code == 403
        else:
            action.assert_not_called()
        assert (await owner_client.post('/api/v1/agent-tests/1/keep', json={})).status_code == 403


def test_assistant_tokens_cannot_gain_test_authority_from_mixed_scopes():
    from app.auth.policy import allows_request
    for action in ['run', 'keep', 'change']:
        assert not allows_request(('assistant', 'admin', 'manage', 'chat'), 'POST', '/api/v1/agent-tests/1/' + action)
