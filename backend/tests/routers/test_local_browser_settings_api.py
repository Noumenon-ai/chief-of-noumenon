import pytest
from starlette.requests import Request
from fastapi import HTTPException

from app.computers import local_browser
from app.core import app_settings
from app.core.config import settings
from app.routers.local_browser_settings import validate_agent_browser
from tests.auth.test_auth_api import app, auth_settings, client, factory, login, pairing_code, set_owner  # noqa: F401


@pytest.fixture(autouse=True)
async def browser_environment(monkeypatch, factory):
    from sqlalchemy import delete
    from app.db.models.app_setting import AppSetting
    async with factory() as db:
        await db.execute(delete(AppSetting).where(AppSetting.key == 'LOCAL_BROWSER_ENABLED'))
        await db.commit()
    monkeypatch.setattr(local_browser, 'runtime_available', lambda: True)
    monkeypatch.setattr(local_browser, 'sandbox_usable', lambda *args: True)
    monkeypatch.setattr(local_browser, 'find_chrome', lambda: '/test/chrome')
    monkeypatch.setattr(settings, 'LOCAL_BROWSER_ENABLED', False)
    monkeypatch.delenv('LOCAL_BROWSER_ENABLED', raising=False)
    fields = settings.model_fields_set.copy()
    settings.model_fields_set.discard('LOCAL_BROWSER_ENABLED')
    monkeypatch.setattr(app_settings, '_rows', {})
    yield
    settings.model_fields_set.clear()
    settings.model_fields_set.update(fields)


async def test_settings_stored_on_off_and_environment_override(app, factory, monkeypatch):
    await set_owner(factory)
    async with client(app) as owner:
        csrf = (await login(owner))['csrf_token']
        for version, value in enumerate((True, False)):
            response = await owner.put('/api/v1/local-browser/settings', json={'value': value, 'expected_version': version}, headers={'X-CSRF-Token': csrf})
            assert response.status_code == 200, response.text
            assert response.json()['setting']['effective_value'] is value
        monkeypatch.setattr(settings, 'LOCAL_BROWSER_ENABLED', True)
        response = await owner.get('/api/v1/local-browser/settings')
        assert response.json()['setting']['source'] == 'environment'
        assert response.json()['setting']['effective_value'] is True


async def test_missing_chrome_and_bad_setting(app, factory, monkeypatch):
    monkeypatch.setattr(local_browser, 'runtime_available', lambda: True)
    monkeypatch.setattr(local_browser, 'find_chrome', lambda: None)
    await set_owner(factory)
    async with client(app) as owner:
        csrf = (await login(owner))['csrf_token']
        assert 'not found' in (await owner.get('/api/v1/local-browser/settings')).json()['reason']
        for value, status in ((True, 409), ('true', 422)):
            response = await owner.put('/api/v1/local-browser/settings', json={'value': value, 'expected_version': 0}, headers={'X-CSRF-Token': csrf})
            assert response.status_code == status


async def test_browser_controls_no_auth_or_paired_admin(app, factory):
    routes = [('GET', '/local-browser/settings'), ('PUT', '/local-browser/settings'), ('POST', '/agents/1/browser/stop'), ('DELETE', '/agents/1/browser/data'), ('POST', '/agents/1/browser/view')]
    async with client(app) as anonymous:
        for method, path in routes:
            assert (await anonymous.request(method, '/api/v1' + path)).status_code == 401
    await set_owner(factory)
    async with client(app) as owner:
        csrf = (await login(owner))['csrf_token']
        code = await pairing_code(owner, csrf, scope='admin')
    async with client(app) as device:
        token = (await device.post('/api/v1/auth/pair', json={'code': code, 'label': 'device'})).json()['token']
        for method, path in routes:
            assert (await device.request(method, '/api/v1' + path, headers={'Authorization': f'Bearer {token}'})).status_code == 403


async def test_unsupported_engine(monkeypatch):
    from app.auth.policy import Principal
    from app.routers import local_browser_settings as controls
    monkeypatch.setattr(controls, 'require_owner', lambda request: Principal(kind='browser'))
    for engine in ('api', 'acp', 'ollama'):
        with pytest.raises(HTTPException) as error:
            await validate_agent_browser(Request({'type': 'http', 'headers': []}), engine)
        assert error.value.status_code == 422


async def test_missing_runtime_refuses_enable_and_explains(app, factory, monkeypatch):
    monkeypatch.setattr(local_browser, 'runtime_available', lambda: False)
    await set_owner(factory)
    async with client(app) as owner:
        csrf = (await login(owner))['csrf_token']
        response = await owner.get('/api/v1/local-browser/settings')
        assert response.status_code == 200
        assert 'Playwright browser runtime is missing' in response.json()['reason']
        response = await owner.put('/api/v1/local-browser/settings', json={'value': True, 'expected_version': 0}, headers={'X-CSRF-Token': csrf})
        assert response.status_code == 409 and 'runtime is missing' in response.json()['detail']


async def test_sandbox_warning_is_visible_without_disabling_browser(app, factory, monkeypatch):
    monkeypatch.setattr(local_browser, 'sandbox_usable', lambda *args: False)
    await set_owner(factory)
    async with client(app) as owner:
        csrf = (await login(owner))['csrf_token']
        for response in (await owner.get('/api/v1/local-browser/settings'),
            await owner.put('/api/v1/local-browser/settings', json={'value': True, 'expected_version': 0}, headers={'X-CSRF-Token': csrf})):
            assert response.status_code == 200
            assert response.json()['warning'] == local_browser.SANDBOX_WARNING
            assert response.json()['reason'] is None


async def test_probe_error_is_plain_settings_reason(app, factory, monkeypatch):
    def fail(*args):
        raise local_browser.LocalBrowserError('The selected browser could not start its sandbox probe. Check the browser installation and profile permissions.')
    monkeypatch.setattr(local_browser, 'sandbox_usable', fail)
    await set_owner(factory)
    async with client(app) as owner:
        await login(owner)
        response = await owner.get('/api/v1/local-browser/settings')
        assert 'could not start its sandbox probe' in response.json()['reason']
        assert response.json()['warning'] is None
