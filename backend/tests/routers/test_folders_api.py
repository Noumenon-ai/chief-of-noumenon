"""Real owner sessions, bounded directory metadata and a single workspace rule."""
from pathlib import Path

import pytest
from fastapi import HTTPException

from app.core import folder_policy, turn_sandbox
from app.core.config import settings
from app.routers.agents import _check_workspace
from tests.auth.test_auth_api import app, auth_settings, client, factory, login, pairing_code, set_owner  # noqa: F401


@pytest.fixture
def folders(tmp_path, monkeypatch):
    home = tmp_path / 'home'
    home.mkdir()
    monkeypatch.setattr(Path, 'home', classmethod(lambda cls: home))
    monkeypatch.setattr(settings, 'SQLITE_PATH', str(tmp_path / 'data' / 'app.db'))
    monkeypatch.setenv('CHIEF_CONFIG_DIR', str(tmp_path / 'config'))
    return home


@pytest.mark.parametrize('name', ['.ssh', '.gnupg', '.aws', '.azure', '.kube', '.docker', '.password-store',
                                 '.local/share/keyrings', '.config', '.config/google-chrome', '.config/chromium', '.mozilla',
                                 'snap/chromium/common/chief-of-noumenon/browser-profiles'])
def test_private_roots_children_and_ancestors(folders, name):
    root = folders / name
    root.mkdir(parents=True, exist_ok=True)
    child = root / 'work'
    child.mkdir()
    for candidate in (root, child, root.parent):
        assert folder_policy.refusal(candidate)
        with pytest.raises(turn_sandbox.SandboxUnavailable):
            turn_sandbox._check_grant(candidate)
        with pytest.raises(HTTPException):
            _check_workspace(str(candidate))


@pytest.mark.parametrize('root', ['/proc', '/sys', '/dev', '/run', '/etc', '/usr', '/bin', '/sbin', '/lib', '/lib32', '/lib64', '/boot', '/var', '/opt', '/srv', '/root'])
def test_system_roots_and_children(folders, root):
    for candidate in (Path(root), Path(root) / 'ordinary'):
        assert folder_policy.refusal(candidate)
        with pytest.raises(turn_sandbox.SandboxUnavailable):
            turn_sandbox._check_grant(candidate)


def test_symlinks_traversal_config_and_ordinary_work(folders, tmp_path):
    secret = folders / '.ssh'
    secret.mkdir()
    link = folders / 'linked'
    link.symlink_to(secret, target_is_directory=True)
    for candidate in (link, folders / 'Documents' / '..' / '.ssh', tmp_path / 'config', tmp_path / 'config' / 'child', tmp_path / 'data', folders, Path('/'), Path('/tmp')):
        assert folder_policy.refusal(candidate)
    for name in ('Documents', 'Desktop', 'Projects/x'):
        folder = folders / name
        folder.mkdir(parents=True)
        assert _check_workspace(str(folder)) == str(folder)
        turn_sandbox._check_grant(folder)
    drive = tmp_path / 'mounted-drive'
    drive.mkdir()
    assert folder_policy.require_allowed(drive) == drive


async def test_no_auth_and_every_paired_scope(app, factory, folders):
    async with client(app) as anonymous:
        for method in ('GET', 'POST'):
            assert (await anonymous.request(method, '/api/v1/folders', json={'path': str(folders), 'name': 'work'} if method == 'POST' else None)).status_code == 401
    await set_owner(factory)
    async with client(app) as owner:
        csrf = (await login(owner))['csrf_token']
        for scope in ('chat', 'files', 'manage', 'admin'):
            code = await pairing_code(owner, csrf, scope=scope)
            async with client(app) as device:
                paired = await device.post('/api/v1/auth/pair', json={'code': code, 'label': 'test'})
                token = paired.json()['token']
                for method in ('GET', 'POST'):
                    response = await device.request(method, '/api/v1/folders', headers={'Authorization': f'Bearer {token}'}, json={'path': str(folders), 'name': 'work'} if method == 'POST' else None)
                    assert response.status_code == 403


async def test_home_search_hidden_symlinks_and_limit(app, factory, folders):
    (folders / '.hidden').mkdir()
    (folders / 'Zebra').mkdir()
    (folders / 'alpha').mkdir()
    (folders / 'file.txt').write_text('never returned')
    (folders / 'linked').symlink_to(folders / 'alpha', target_is_directory=True)
    await set_owner(factory)
    async with client(app) as owner:
        await login(owner)
        result = (await owner.get('/api/v1/folders')).json()
        assert result['path'] == str(folders) and not result['allowed']
        assert [p['name'] for p in result['entries']] == ['alpha', 'linked', 'Zebra']
        assert result['entries'][1]['symlink'] and result['entries'][1]['path'] == str(folders / 'alpha')
        assert len((await owner.get('/api/v1/folders?hidden=true')).json()['entries']) == 4
        assert [p['name'] for p in (await owner.get('/api/v1/folders?search=ZE')).json()['entries']] == ['Zebra']
        for i in range(2005):
            (folders / f'item-{i:04}').mkdir()
        large = (await owner.get('/api/v1/folders')).json()
        assert len(large['entries']) == 2000 and large['truncated']
        assert (await owner.get('/api/v1/folders', params={'path': '/etc'})).status_code == 403
        assert (await owner.get('/api/v1/folders', params={'path': 'relative'})).status_code == 422


@pytest.mark.parametrize('name', ['', '..', '.', '../x', 'a/b', 'a\\b', 'a..b', 'x' * 256, 'é' * 200, 'a\x00b'])
async def test_create_rejects_invalid_names(app, factory, folders, name):
    await set_owner(factory)
    async with client(app) as owner:
        csrf = (await login(owner))['csrf_token']
        assert (await owner.post('/api/v1/folders', json={'path': str(folders), 'name': name}, headers={'X-CSRF-Token': csrf})).status_code == 422


async def test_create_one_folder_csrf_conflict_and_private_name(app, factory, folders):
    await set_owner(factory)
    async with client(app) as owner:
        csrf = (await login(owner))['csrf_token']
        body = {'path': str(folders), 'name': 'Documents'}
        assert (await owner.post('/api/v1/folders', json=body)).status_code == 403
        response = await owner.post('/api/v1/folders', json=body, headers={'X-CSRF-Token': csrf})
        assert response.status_code == 201 and response.json()['allowed']
        assert (folders / 'Documents').stat().st_mode & 0o777 == 0o700
        assert (await owner.post('/api/v1/folders', json=body, headers={'X-CSRF-Token': csrf})).status_code == 409
        assert (await owner.post('/api/v1/folders', json={**body, 'name': '.ssh'}, headers={'X-CSRF-Token': csrf})).status_code == 403
