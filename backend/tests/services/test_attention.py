from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
import json
import os
import uuid
import http_ece
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from py_vapid import Vapid
from sqlalchemy import delete, select
from app.auth import store
from app.db.models import Agent, AgentJob, AgentTest, Approval, AuthSession, Notification, Routine, RoutineRun, Thread, Turn, WorkspaceJob, AppSetting
from app.db.models.attention import OwnerActivity, PushDelivery, PushSubscription
from app.services import attention, chief_preferences, web_push
from app.services.notification_preference import NotificationPreferences
from tests.services.thread_harness import sessions, owner  # noqa: F401

NOW = datetime(2026, 11, 29, 12, tzinfo=UTC)


@pytest.fixture
async def data(sessions, owner, tmp_path, monkeypatch):
    monkeypatch.setattr(web_push, 'key_path', lambda: tmp_path / 'vapid.pem')
    monkeypatch.setattr(web_push.notification_preference, 'read_preferences', NotificationPreferences)
    async with sessions() as db:
        token, session = await store.create_session(db, kind='device', scopes='chat', label='Phone')
        agent = Agent(owner_id=owner, name='Writer')
        db.add(agent)
        await db.flush()
        thread = Thread(owner_id=owner, provider='claude', agent_id=agent.id)
        db.add(thread)
        await db.commit()
    rt = SimpleNamespace(session=sessions, owner_id=owner)
    yield rt, session.id, thread.id, agent.id
    async with sessions() as db:
        for model in (PushDelivery, PushSubscription, OwnerActivity):
            if model is PushDelivery:
                await db.execute(delete(model).where(model.subscription_id.in_(select(PushSubscription.id).where(PushSubscription.owner_id == owner))))
            else:
                await db.execute(delete(model).where(model.owner_id == owner))
        await db.execute(delete(Approval).where(Approval.thread_id == thread.id))
        await db.execute(delete(AgentTest).where(AgentTest.owner_id == owner))
        await db.execute(delete(Turn).where(Turn.thread_id == thread.id))
        await db.execute(delete(RoutineRun).where(RoutineRun.routine_id.in_(select(Routine.id).where(Routine.owner_id == owner))))
        for model in (Routine, Notification, WorkspaceJob, AgentJob, Thread, Agent):
            await db.execute(delete(model).where(model.owner_id == owner))
        await db.execute(delete(AppSetting).where(AppSetting.updated_by == owner))
        await db.execute(delete(AuthSession).where(AuthSession.id == session.id))
        await db.commit()


async def test_away_boundary_empty_dismiss_and_separate_sessions(data):
    rt, sid, tid, aid = data
    async with rt.session() as db:
        await attention.activity(db, rt.owner_id, sid, NOW)
        await attention.activity(db, rt.owner_id, sid, NOW + timedelta(minutes=29))
        assert (await attention.summary(db, rt.owner_id, sid, admin=True))['total'] == 0
        db.add(Notification(owner_id=rt.owner_id, kind='reminder', title='Reminder', thread_id=tid, created_at=NOW + timedelta(minutes=31)))
        await db.commit()
        await attention.activity(db, rt.owner_id, sid, NOW + timedelta(minutes=59))
        summary = await attention.summary(db, rt.owner_id, sid, admin=False)
        assert summary['total'] == 1 and summary['since'] == NOW + timedelta(minutes=29)
        assert (await attention.summary(db, 'wrong-owner', sid, admin=True))['total'] == 0
        assert (await attention.summary(db, rt.owner_id, sid+10000, admin=True))['total'] == 0
        row = await db.get(OwnerActivity, sid)
        row.dismissed = True
        await db.commit()
        assert not (await attention.summary(db, rt.owner_id, sid, admin=True))['items']
        assert (await attention.summary(db, rt.owner_id, sid, admin=True, history=True))['total'] == 1
        await chief_preferences.put_value(db, rt.owner_id, 'attention', {'away_minutes': 15})
        await db.commit()
        await attention.activity(db, rt.owner_id, sid, NOW + timedelta(minutes=74))
        assert (await attention.summary(db, rt.owner_id, sid, admin=True))['total'] == 0


async def test_all_kinds_scopes_cap_order_and_no_message_content(data):
    rt, sid, tid, aid = data
    since = NOW - timedelta(hours=1)
    async with rt.session() as db:
        await attention.activity(db, rt.owner_id, sid, since)
        turn = Turn(thread_id=tid, seq=1, prompt_text='PRIVATE_MARKER MESSAGE', result='PRIVATE_MARKER RESULT', status='succeeded', finished_at=NOW-timedelta(minutes=2))
        routine = Routine(owner_id=rt.owner_id, agent_id=aid, name='Daily', prompt='PRIVATE_MARKER', schedule_kind='daily', schedule_spec={})
        db.add_all([turn, routine]); await db.flush()
        db.add_all([
            WorkspaceJob(owner_id=rt.owner_id, request_key=uuid.uuid4().hex, thread_id=tid, agent_id=aid, workspace='/secret', goal='PRIVATE_MARKER', approval_mode='ask', status='waiting_for_approval', turn_id=turn.id),
            WorkspaceJob(owner_id=rt.owner_id, request_key=uuid.uuid4().hex, thread_id=tid, agent_id=aid, workspace='/secret', goal='PRIVATE_MARKER', approval_mode='ask', status='failed', finished_at=NOW-timedelta(minutes=3)),
            AgentTest(owner_id=rt.owner_id, agent_id=aid, lead_thread_id=tid, thread_id=tid, sample='PRIVATE_MARKER', revision='v1', status='succeeded', finished_at=NOW-timedelta(minutes=4)),
            Approval(id=uuid.uuid4().hex, thread_id=tid, turn_id=turn.id, request_id='x', tool='bash', input={'command':'PRIVATE_MARKER'}, status='pending', created_at=NOW-timedelta(minutes=10)),
            AgentJob(owner_id=rt.owner_id, requester_agent_id=aid, requester_thread_id=tid, requester_turn_id=turn.id, assignee_agent_id=aid, assignee_thread_id=tid, brief='PRIVATE_MARKER', brief_hash='x', status='succeeded', finished_at=NOW-timedelta(minutes=5)),
        ])
        for index, state in enumerate(('completed', 'failed', 'missed', 'needs_input')):
            db.add(RoutineRun(routine_id=routine.id, trigger='manual', state=state, thread_id=tid, finished_at=NOW-timedelta(minutes=6+index), waiting_since=NOW-timedelta(minutes=6+index)))
        for n in range(60):
            db.add(Notification(owner_id=rt.owner_id, kind='reminder', title=f'Reminder {n}', body='PRIVATE_MARKER MESSAGE', thread_id=tid, created_at=NOW-timedelta(seconds=n)))
        db.add(Notification(owner_id=rt.owner_id, kind='inbox_urgent', title='Urgent', created_at=NOW))
        db.add(Notification(owner_id='other', kind='reminder', title='Foreign', created_at=NOW))
        await db.commit()
        await attention.activity(db, rt.owner_id, sid, NOW)
        result = await attention.summary(db, rt.owner_id, sid, admin=False)
        assert result['total'] == 69 and len(result['items']) == 50 and result['more'] == 19
        assert set(result['counts']) == {'reminder', 'job_plan', 'job_result', 'test_finished', 'approval', 'delegated_finished', 'routine_success', 'routine_failed', 'routine_needs_input'}
        assert result['items'][0]['needs_owner']
        items = await attention.events(db, rt.owner_id, since, NOW, admin=False)
        flags = [i['needs_owner'] for i in items]
        assert flags == sorted(flags, reverse=True)
        for kind in result['counts']:
            dates = [i['at'] for i in items if i['kind'] == kind]
            assert dates == sorted(dates, reverse=True)
        assert all(i['url'] == f'/chat?thread={tid}' and i['bot'] == 'Writer' for i in items)
        assert 'PRIVATE_MARKER' not in json.dumps(items)
        assert len(await attention.events(db, rt.owner_id, since, NOW, admin=True)) == 70
        await db.execute(delete(Notification).where(Notification.owner_id == 'other'))
        await db.commit()


def key_material():
    key = ec.generate_private_key(ec.SECP256R1())
    public = key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return key, web_push.b64(public), web_push.b64(os.urandom(16))


def test_encryption_round_trip_vapid_privacy_and_key_permissions(tmp_path, monkeypatch):
    monkeypatch.setattr(web_push, 'key_path', lambda: tmp_path / 'key.pem')
    key, public, auth = key_material()
    sub = SimpleNamespace(endpoint='https://push.example.test/token', p256dh=public, auth=auth)
    row = SimpleNamespace(kind='approval', url='/chat?thread=42', event_key='approval:7', title='PRIVATE_MARKER', body='PRIVATE_MARKER MESSAGE')
    body, headers = web_push.encrypted_request(sub, row, 'mailto:owner@localhost', NOW)
    plain = json.loads(http_ece.decrypt(body, private_key=key, auth_secret=web_push.decode(auth), version='aes128gcm'))
    assert plain == {'title': 'Chief of Noumenon', 'body': 'A bot needs your approval', 'url': '/chat?thread=42'}
    assert b'PRIVATE_MARKER' not in body
    assert Vapid.verify(headers['Authorization'])
    token = headers['Authorization'].split('t=')[1].split(',')[0]
    claims = json.loads(web_push.decode(token.split('.')[1]))
    assert claims == {'aud': 'https://push.example.test', 'sub': 'mailto:owner@localhost', 'exp': int((NOW+timedelta(hours=12)).timestamp())}
    assert headers['TTL'] == '86400' and headers['Urgency'] == 'high' and len(headers['Topic']) == 32
    assert (tmp_path/'key.pem').stat().st_mode & 0o777 == 0o600
    first = web_push.public_key()
    assert web_push.public_key() == first
    os.chmod(tmp_path/'key.pem', 0o644)
    web_push.public_key()
    assert (tmp_path/'key.pem').stat().st_mode & 0o777 == 0o600
    (tmp_path/'link').symlink_to(tmp_path/'key.pem')
    monkeypatch.setattr(web_push, 'key_path', lambda: tmp_path/'link')
    with pytest.raises(OSError): web_push.public_key()


@pytest.mark.parametrize('endpoint', ['http://push.example/x', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://10.0.0.1/x', 'https://169.254.169.254/x', 'https://localhost/x', 'https://foo.local/x', 'https://user:pass@8.8.8.8/x', 'https://8.8.8.8:444/x', 'https://8.8.8.8/x#fragment', 'https://8.8.8.8/\r\nHost:x', 'https://8.8.8.8/'+'x'*2048])
async def test_private_and_malformed_endpoint_refused(endpoint):
    with pytest.raises(ValueError): await web_push.endpoint_address(endpoint)


async def test_dns_rebinding_refused(monkeypatch):
    import asyncio
    import socket
    async def answer(*args, **kwargs):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('8.8.8.8', 443)), (socket.AF_INET, socket.SOCK_STREAM, 6, '', ('127.0.0.1', 443))]
    monkeypatch.setattr(asyncio.get_running_loop(), 'getaddrinfo', answer)
    with pytest.raises(ValueError): await web_push.endpoint_address('https://push.example.test/token')


@pytest.mark.parametrize('status', [201, 404, 410, 429, 500, 503, 400, 0])
async def test_delivery_receipts_removal_backoff_and_no_duplicates(data, monkeypatch, status):
    rt, sid, tid, aid = data
    _, public, auth = key_material()
    async with rt.session() as db:
        session = await db.get(AuthSession, sid); session.expires_at = NOW+timedelta(days=3)
        sub = PushSubscription(owner_id=rt.owner_id, session_id=sid, endpoint='https://push.example.test/token', endpoint_hash=uuid.uuid4().hex, p256dh=public, auth=auth, created_at=NOW-timedelta(hours=1))
        db.add(sub)
        db.add(Notification(owner_id=rt.owner_id, kind='reminder', title='PRIVATE_MARKER', body='PRIVATE_MARKER', thread_id=tid, created_at=NOW-timedelta(minutes=1)))
        await db.commit(); sub_id = sub.id
    calls = []
    async def send(sub, delivery, subject, now):
        calls.append(json.loads(web_push.payload(delivery.kind, delivery.url)))
        return status, '120' if status == 429 else None
    monkeypatch.setattr(web_push, 'send', send)
    await web_push.tick(rt, NOW)
    await web_push.tick(rt, NOW+timedelta(seconds=1))
    assert len(calls) == 1 and 'PRIVATE_MARKER' not in json.dumps(calls)
    async with rt.session() as db:
        saved = await db.get(PushSubscription, sub_id)
        rows = list(await db.scalars(select(PushDelivery).where(PushDelivery.subscription_id == sub_id)))
        if status in (404, 410):
            assert saved is None and rows == []
        else:
            assert saved.failure_count == (0 if status == 201 else 1)
            assert rows[0].status == ('sent' if status == 201 else 'pending' if status in (429, 500, 503) else 'failed')
            if status in (429, 500, 503): assert rows[0].next_attempt_at >= NOW+timedelta(seconds=60)
    if status in (429, 500, 503):
        for n in range(1, 8): await web_push.tick(rt, NOW+timedelta(hours=n))
        assert len(calls) == 5


def test_quiet_hours_and_only_opted_in_approvals_bypass():
    options = attention.DEFAULTS.copy()
    night = NOW.replace(hour=23)
    desktop = NotificationPreferences(quiet_hours_enabled=True)
    day = {'timezone': 'UTC', 'quiet_enabled': False}
    assert web_push.quiet(options, desktop, day, night, 'approval') == (night+timedelta(days=1)).replace(hour=8)
    options['urgent_bypass'] = True
    assert web_push.quiet(options, desktop, day, night, 'approval') is None
    assert web_push.quiet(options, desktop, day, night, 'reminder') is not None
    day['quiet_enabled'] = True
    assert web_push.quiet(options, NotificationPreferences(), day, datetime(2026, 11, 28, 12, tzinfo=UTC), 'reminder') is not None


async def test_disabled_kinds_scope_revocation_and_quiet_queue(data, monkeypatch):
    rt, sid, tid, aid = data
    _, public, auth = key_material()
    async with rt.session() as db:
        session = await db.get(AuthSession, sid); session.expires_at = NOW+timedelta(days=3)
        sub = PushSubscription(owner_id=rt.owner_id, session_id=sid, endpoint='https://push.example.test/token', endpoint_hash=uuid.uuid4().hex, p256dh=public, auth=auth, created_at=NOW-timedelta(hours=1))
        db.add(sub)
        db.add(Notification(owner_id=rt.owner_id, kind='reminder', title='Reminder', thread_id=tid, created_at=NOW))
        db.add(Notification(owner_id=rt.owner_id, kind='inbox_urgent', title='Private owner notice', created_at=NOW))
        await chief_preferences.put_value(db, rt.owner_id, 'attention', {'reminder': False})
        await db.commit()
    async def never(*args): raise AssertionError('Push must not be sent')
    monkeypatch.setattr(web_push, 'send', never)
    await web_push.tick(rt, NOW)
    async with rt.session() as db:
        rows = list(await db.scalars(select(PushDelivery).where(PushDelivery.subscription_id == sub.id)))
        assert len(rows) == 1 and rows[0].status == 'disabled'
        session = await db.get(AuthSession, sid); session.revoked_at = NOW
        await db.commit()
    await web_push.tick(rt, NOW)
    async with rt.session() as db: assert await db.get(PushSubscription, sub.id) is None


async def test_real_local_https_push_endpoint(data, monkeypatch, tmp_path):
    """Only the test replaces DNS policy; production still rejects loopback."""
    import asyncio
    import ssl
    from cryptography import x509
    from cryptography.x509.oid import NameOID
    from cryptography.hazmat.primitives import hashes
    import httpx
    rt, sid, tid, aid = data
    key, public, auth = key_material()
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, 'push.example.test')])
    certificate = (x509.CertificateBuilder().subject_name(name).issuer_name(name)
                   .public_key(key.public_key()).serial_number(x509.random_serial_number())
                   .not_valid_before(datetime.now(UTC)-timedelta(days=1)).not_valid_after(datetime.now(UTC)+timedelta(days=1))
                   .add_extension(x509.SubjectAlternativeName([x509.DNSName('push.example.test')]), critical=False)
                   .sign(key, hashes.SHA256()))
    (tmp_path/'cert.pem').write_bytes(certificate.public_bytes(serialization.Encoding.PEM))
    (tmp_path/'server.pem').write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); context.load_cert_chain(tmp_path/'cert.pem', tmp_path/'server.pem')
    received = []
    async def endpoint(reader, writer):
        head = await reader.readuntil(b'\r\n\r\n')
        headers = dict(line.decode().split(': ', 1) for line in head.split(b'\r\n')[1:] if b': ' in line)
        body = await reader.readexactly(int(headers['Content-Length']))
        received.append((headers, body))
        writer.write(b'HTTP/1.1 201 Created\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
        await writer.drain(); writer.close(); await writer.wait_closed()
    server = await asyncio.start_server(endpoint, '127.0.0.1', 0, ssl=context)
    port = server.sockets[0].getsockname()[1]
    original_transport = httpx.AsyncHTTPTransport
    trust = ssl.create_default_context(cafile=str(tmp_path/'cert.pem'))
    monkeypatch.setattr(httpx, 'AsyncHTTPTransport', lambda **kwargs: original_transport(verify=trust, **kwargs))
    async def test_address(_): return '127.0.0.1'
    monkeypatch.setattr(web_push, 'endpoint_address', test_address)
    try:
        sub = SimpleNamespace(endpoint=f'https://push.example.test:{port}/capability', p256dh=public, auth=auth)
        row = SimpleNamespace(kind='job_result', url=f'/chat?thread={tid}', event_key='job:1:result')
        assert await web_push.send(sub, row, 'mailto:owner@localhost', NOW) == (201, None)
        headers, body = received[0]
        decoded = json.loads(http_ece.decrypt(body, private_key=key, auth_secret=web_push.decode(auth), version='aes128gcm'))
        assert decoded['body'] == 'A job result is ready'
        assert headers['Host'] == f'push.example.test:{port}' and headers['Urgency'] == 'normal'
        assert Vapid.verify(headers['Authorization'])
    finally:
        server.close(); await server.wait_closed()


async def test_quiet_worker_defers_then_delivers(data, monkeypatch):
    rt, sid, tid, aid = data
    now = NOW.replace(hour=23)
    _, public, auth = key_material()
    async with rt.session() as db:
        session = await db.get(AuthSession, sid); session.expires_at = now+timedelta(days=3)
        sub = PushSubscription(owner_id=rt.owner_id, session_id=sid, endpoint='https://push.example.test/token', endpoint_hash=uuid.uuid4().hex, p256dh=public, auth=auth, created_at=now-timedelta(hours=1))
        db.add(sub)
        db.add(Notification(owner_id=rt.owner_id, kind='reminder', title='Reminder', thread_id=tid, created_at=now))
        await chief_preferences.put_value(db, rt.owner_id, 'preferences', {'timezone':'UTC'})
        await db.commit()
    calls=[]
    async def send(*args): calls.append(True); return 201, None
    monkeypatch.setattr(web_push, 'send', send)
    monkeypatch.setattr(web_push.notification_preference, 'read_preferences', lambda: NotificationPreferences(quiet_hours_enabled=True))
    await web_push.tick(rt, now)
    assert not calls
    await web_push.tick(rt, (now+timedelta(days=1)).replace(hour=8))
    assert len(calls) == 1


@pytest.mark.parametrize('kind', list(web_push.COPY.keys() - {'test'}))
async def test_each_switch_suppresses_pending_delivery(data, monkeypatch, kind):
    rt, sid, tid, aid = data
    _, public, auth = key_material()
    async with rt.session() as db:
        session = await db.get(AuthSession, sid); session.expires_at=NOW+timedelta(days=1)
        sub = PushSubscription(owner_id=rt.owner_id, session_id=sid, endpoint='https://push.example.test/t', endpoint_hash=uuid.uuid4().hex, p256dh=public, auth=auth, created_at=NOW-timedelta(hours=1))
        db.add(sub); await db.flush()
        db.add(PushDelivery(subscription_id=sub.id, event_key='fixture', kind=kind, url=f'/chat?thread={tid}', created_at=NOW, next_attempt_at=NOW))
        await chief_preferences.put_value(db, rt.owner_id, 'attention', {kind:False})
        await db.commit()
    async def never(*args): raise AssertionError('Disabled kind sent')
    monkeypatch.setattr(web_push, 'send', never)
    await web_push.tick(rt, NOW)
    async with rt.session() as db:
        assert (await db.scalar(select(PushDelivery).where(PushDelivery.subscription_id == sub.id))).status == 'disabled'


def test_key_rejects_hardlinks_and_symlinked_directory(tmp_path, monkeypatch):
    real = tmp_path/'real'; real.mkdir()
    monkeypatch.setattr(web_push, 'key_path', lambda: real/'key.pem')
    web_push.public_key()
    os.link(real/'key.pem', real/'hardlink.pem')
    with pytest.raises(ValueError): web_push.public_key()
    (real/'hardlink.pem').unlink()
    (tmp_path/'link').symlink_to(real, target_is_directory=True)
    monkeypatch.setattr(web_push, 'key_path', lambda: tmp_path/'link'/'key.pem')
    with pytest.raises(ValueError): web_push.public_key()


async def test_concurrent_activity_has_one_window(data):
    import asyncio
    rt, sid, tid, aid = data
    async def mark(at):
        async with rt.session() as db: await attention.activity(db, rt.owner_id, sid, at)
    await asyncio.gather(mark(NOW), mark(NOW))
    await asyncio.gather(mark(NOW+timedelta(minutes=30)), mark(NOW+timedelta(minutes=30)))
    async with rt.session() as db:
        row = await db.get(OwnerActivity, sid)
        assert row.away_since == NOW and row.away_until == NOW+timedelta(minutes=30)


async def test_only_scheduler_holder_runs_push_worker(monkeypatch):
    from app.main import _GuardedRoutines
    called = []
    async def tick(runtime): called.append(runtime)
    monkeypatch.setattr(web_push, 'tick', tick)
    guard = SimpleNamespace(held=False)
    worker = _GuardedRoutines(SimpleNamespace(), guard)
    await worker.push_tick()
    assert not called
    guard.held = True
    await worker.push_tick()
    assert len(called) == 1
