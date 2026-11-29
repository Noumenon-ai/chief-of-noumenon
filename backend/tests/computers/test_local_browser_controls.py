"""Local browser switches, real approval cards and exact-origin permissions."""
import asyncio
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import delete

from app.core import app_settings
from app.core.config import settings
from app.computers import grants, local_browser, local_browser_approval as approval
from app.computers.local_browser_server import LocalServer
from app.computers.service import ComputerService
from app.db.models import Agent, Approval, Thread
from app.services import agent_store, local_claude_runner
from app.services.provider_adapter import Capabilities, ProviderStatus, TurnOutcome
from app.services.thread_runtime import ThreadRuntime
from app.services.thread_hub import ThreadHub
from app.routers.local_browser_settings import stop_browser
from tests.services.thread_harness import cleanup, owner, sessions, wait_until, pending_approval, finished  # noqa: F401


@pytest.mark.parametrize('url,expected', [('https://Example.COM/a', 'https://example.com'), ('https://example.com:443/', 'https://example.com'),
    ('http://example.com', 'http://example.com'), ('https://example.com:444', 'https://example.com:444'),
    ('https://user:password@example.com', None), ('file:///etc/passwd', None), ('https://example.com:bad', None)])
def test_origin_canonicalization(url, expected):
    assert approval.origin(url) == expected


def test_input_without_origin_is_refused_even_with_plain_permit(tmp_path):
    local = SimpleNamespace(running=lambda: False)
    server = LocalServer(tmp_path / 'grants', tmp_path / 'state', local)
    grants.issue(server.grants_dir, 'browser_click', {'selector': 'button'})
    result = server.call('browser_click', {'selector': 'button'})
    assert result['isError'] and 'current site' in result['content'][0]['text']


def test_permits_are_exact_and_origin_bound(tmp_path):
    args = {'selector': '#save'}
    with pytest.raises(OSError):
        approval.issue(tmp_path, 'browser_click', args)
    approval.bind(tmp_path, 'browser_click', args, 'https://example.com')
    approval.issue(tmp_path, 'browser_click', args)
    assert grants.consume_metadata(tmp_path, 'browser_click', {'selector': '#other'}) is None
    assert grants.consume_metadata(tmp_path, 'browser_click', args) == {'origin': 'https://example.com'}
    assert grants.consume_metadata(tmp_path, 'browser_click', args) is None


class Engine:
    key = 'claude'
    capabilities = Capabilities(tools=True, approvals=True, mcp=True, computers=True)
    custom_models = True
    def new_session_id(self): return None
    async def status(self): return ProviderStatus(ready=True)
    async def run_turn(self, ctx, sink, gate):
        self.ctx, self.gate = ctx, gate
        stopped = asyncio.Event()
        ctx.on_abort(stopped.set)
        await stopped.wait()
        return TurnOutcome(status='cancelled')


@pytest.fixture
async def world(sessions, owner, tmp_path, monkeypatch):
    (tmp_path / 'work').mkdir()
    monkeypatch.setattr(local_claude_runner, 'workspace_dir', lambda: tmp_path / 'work')
    monkeypatch.setattr(settings, 'LOCAL_BROWSER_ENABLED', True)
    monkeypatch.setattr(local_browser, 'runtime_available', lambda: True)
    monkeypatch.setattr(local_browser, 'find_chrome', lambda: '/test/chromium')
    engine = Engine()
    rt = ThreadRuntime(hub=ThreadHub(), adapters={'claude': engine}, owner_id=owner, _session_factory=sessions)
    rt.computers = ComputerService(providers={}, owner_id=owner, root=tmp_path / 'computers', _session_factory=sessions)
    async with sessions() as db:
        agent = await agent_store.create_agent(db, owner_id=owner, name='Browser bot', local_browser_enabled=True, memory_enabled=False)
    yield rt, agent, engine
    await rt.shutdown()
    async with sessions() as db:
        await db.execute(delete(Agent).where(Agent.owner_id == owner))
        await db.commit()


async def test_card_required_despite_turn_grant_and_exact_site_only(world, sessions, monkeypatch):
    rt, agent, engine = world
    site = ['https://example.com']
    monkeypatch.setattr(approval, 'inspect', lambda *args: site[0])
    thread = await rt.create_thread(agent_id=agent.id)
    await rt.send_turn(thread.id, 'read')
    await wait_until(lambda: getattr(engine, 'gate', None))
    run = next(iter(rt._runs.values()))
    run.screen_granted = True
    async def ask(name, args):
        return await engine.gate.open(request_id=uuid4().hex, tool='mcp__computer__' + name, input=args, summary=None, kind='tool')
    read = await ask('browser_open', {'url': 'https://example.com'})
    assert (await engine.gate.decide(read)).kind == 'allow'
    handle = await ask('browser_click', {'selector': '#save'})
    async with sessions() as db:
        row = await db.get(Approval, handle.approval_id)
        assert row.status == 'pending' and row.kind == 'browser_site'
        assert row.input['_browser_origin'] == site[0]
    assert await rt.answer_approval(handle.approval_id, 'allow', remember=True)
    assert (await engine.gate.decide(handle)).kind == 'allow'
    same = await ask('browser_fill', {'selector': '#name', 'text': 'hello'})
    assert (await engine.gate.decide(same)).kind == 'allow'
    for other in ('https://other.example', 'http://example.com', 'https://example.com:444', 'https://sub.example.com'):
        site[0] = other
        handle = await ask('browser_click', {'selector': '#save'})
        async with sessions() as db:
            assert (await db.get(Approval, handle.approval_id)).status == 'pending'
        await rt.answer_approval(handle.approval_id, 'deny')
        assert (await engine.gate.decide(handle)).kind == 'deny'
    async with sessions() as db:
        assert (await db.get(Thread, thread.id)).browser_origins == ['https://example.com']
    run.ctx.approval_mode = 'plan'
    site[0] = 'https://example.com'
    denied = await ask('browser_click', {'selector': '#save'})
    assert (await engine.gate.decide(denied)).kind == 'deny'


async def test_profiles_clear_only_one_agent(world, tmp_path):
    rt, agent, engine = world
    profiles = rt.computers.state_dir() / 'browser-profiles'
    own, other = profiles / f'agent-{agent.id}', profiles / 'agent-999'
    own.mkdir(parents=True); other.mkdir()
    (own / 'Cookies').write_text('test'); (other / 'Cookies').write_text('other')
    await stop_browser(rt, agent.id, clear=True)
    assert not own.exists() and (other / 'Cookies').read_text() == 'other'


async def test_clear_refuses_active_profile_lock(world):
    import fcntl
    from fastapi import HTTPException
    rt, agent, _ = world
    root = rt.computers.state_dir()
    folder = root / f'browser-{agent.id}'
    profile = root / 'browser-profiles' / f'agent-{agent.id}'
    folder.mkdir(parents=True)
    profile.mkdir(parents=True)
    (profile / 'Cookies').write_text('session')
    with (folder / f'agent-{agent.id}.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        with pytest.raises(HTTPException) as error:
            await stop_browser(rt, agent.id, clear=True)
        assert error.value.status_code == 409
        assert (profile / 'Cookies').read_text() == 'session'
    await stop_browser(rt, agent.id, clear=True)
    assert not profile.exists()


async def test_off_agent_attaches_no_browser(world):
    rt, agent, engine = world
    async with rt.session() as db:
        await agent_store.update_agent(db, agent.id, local_browser_enabled=False)
    thread = await rt.create_thread(agent_id=agent.id)
    await rt.send_turn(thread.id, 'read')
    await wait_until(lambda: getattr(engine, 'ctx', None))
    assert engine.ctx.browser is None


def test_browser_mailbox_lists_no_shell_or_file_tools(tmp_path):
    from app.computers.mailbox import Server
    names = Server(str(tmp_path), kind='browser', browser_enabled=True).names
    assert {'browser_open', 'browser_click', 'request_handoff'} <= names
    assert not {'exec', 'read_file', 'write_file', 'list_files', 'click'} & names


async def test_browser_uses_existing_backend_mailbox(world):
    rt, agent, engine = world
    thread = await rt.create_thread(agent_id=agent.id)
    await rt.send_turn(thread.id, 'read')
    await wait_until(lambda: getattr(engine, 'ctx', None))
    args = engine.ctx.browser.launch.args
    assert args[:2] == ['-m', 'app.computers.mailbox']
    assert '--mailbox' in args and '--profiles' not in args and '--grants' not in args
    assert args[args.index('--kind') + 1] == 'browser'


async def test_local_mailbox_consumes_origin_bound_card_once(world, sessions, monkeypatch):
    from app.computers.bridge import ComputerBridge
    from app.computers.local_browser_server import _ThreadedGate
    rt, agent, engine = world
    bridges, requests = [], []
    original = ComputerBridge.__init__
    def capture(self, *args):
        original(self, *args)
        bridges.append(self)
    monkeypatch.setattr(ComputerBridge, '__init__', capture)
    monkeypatch.setattr(approval, 'inspect', lambda *args: 'https://example.com')
    monkeypatch.setattr(_ThreadedGate, 'start', lambda self: 'http://127.0.0.1:1')
    monkeypatch.setattr(_ThreadedGate, 'stop', lambda self: self.loop.close())
    thread = await rt.create_thread(agent_id=agent.id)
    await rt.send_turn(thread.id, 'save')
    await wait_until(lambda: getattr(engine, 'gate', None))
    bridge = bridges[0]
    def request(payload):
        requests.append(payload)
        return {'content': [{'type': 'text', 'text': 'clicked'}]}
    monkeypatch.setattr(bridge.local, 'request', request)
    args = {'selector': '#save'}
    handle = await engine.gate.open(request_id=uuid4().hex, tool='mcp__computer__browser_click', input=args, summary=None, kind='tool')
    assert (await bridge.execute('browser_click', args))['isError']
    assert not requests
    assert await rt.answer_approval(handle.approval_id, 'allow')
    assert (await engine.gate.decide(handle)).kind == 'allow'
    approval.issue(bridge.binding.grants_dir, 'browser_click', args)
    assert (await bridge.execute('browser_click', {'selector': '#other'}))['isError']
    assert not requests
    assert not (await bridge.execute('browser_click', args)).get('isError')
    assert requests[0]['required_origin'] == 'https://example.com'
    assert (await bridge.execute('browser_click', args))['isError']
    assert len(requests) == 1
    async with sessions() as db:
        assert (await db.get(Approval, handle.approval_id)).consumed_at is not None
    # Cancellation must finish the blocking request before lifecycle cleanup.
    import threading
    started, release = threading.Event(), threading.Event()
    def blocking_request(payload):
        started.set()
        assert release.wait(5)
        return {'content': [{'type': 'text', 'text': 'finished'}]}
    monkeypatch.setattr(bridge.local, 'request', blocking_request)
    handle = await engine.gate.open(request_id=uuid4().hex, tool='mcp__computer__browser_click', input=args, summary=None, kind='tool')
    await rt.answer_approval(handle.approval_id, 'allow')
    await engine.gate.decide(handle)
    approval.issue(bridge.binding.grants_dir, 'browser_click', args)
    task = asyncio.create_task(bridge.execute('browser_click', args))
    try:
        await wait_until(started.is_set)
        task.cancel()
        await asyncio.sleep(0)
        assert not task.done()
    finally:
        release.set()
    with pytest.raises(asyncio.CancelledError):
        await task


@pytest.mark.parametrize('delete_agent', [False, True])
async def test_clear_and_deletion_remove_snap_profiles_after_browser_changes(world, tmp_path, monkeypatch, delete_agent):
    from app.services.agent_removal import remove_agent
    rt, agent, _ = world
    monkeypatch.setattr(Path, 'home', lambda: tmp_path / 'home')
    root = local_browser.browser_profile_root(rt.computers.state_dir() / 'browser-profiles', '/snap/bin/chromium')
    own, other = root / f'agent-{agent.id}', root / 'agent-999'
    own.mkdir(parents=True); other.mkdir()
    (own / 'Cookies').write_text('test'); (other / 'Cookies').write_text('other')
    # The currently selected browser is now a non-snap binary.
    if delete_agent:
        await remove_agent(rt, agent.id)
    else:
        await stop_browser(rt, agent.id, clear=True)
    assert not own.exists() and (other / 'Cookies').read_text() == 'other'
