"""RFC 8030 delivery, RFC 8291 encryption and RFC 8292 VAPID.

The scheduler owns this worker. Reservations commit before network I/O. An
ambiguous transport failure is terminal: only explicit 429/5xx replies retry.
A crash after reservation may lose a notification but cannot duplicate it.
"""
import asyncio
import base64
import hashlib
import ipaddress
import json
import os
import re
import socket
import stat
from datetime import UTC, datetime, timedelta
from urllib.parse import urlsplit
from pathlib import Path
from zoneinfo import ZoneInfo

import http_ece
import httpx
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from py_vapid import Vapid
from sqlalchemy import delete, select

from app.db.models import AuthSession
from app.db.models.attention import PushDelivery, PushSubscription
from app.db.transactions import begin_write
from app.services import attention, chief_preferences, notification_preference
from app.services.quiet_hours import quiet_until

# Fixed copy, never interpolate arbitrary titles, names, prompts or results.
COPY = {
    'approval': 'A bot needs your approval', 'job_plan': 'A job plan is ready for approval',
    'job_result': 'A job result is ready', 'routine_failed': 'A routine failed or was missed',
    'routine_needs_input': 'A routine needs your input', 'routine_success': 'A routine finished',
    'test_finished': 'A test run finished', 'delegated_finished': 'A delegated job finished',
    'reminder': 'A task reminder is due', 'inbox_urgent': 'Urgent mail needs your attention',
    'test': 'Notifications on this device are working',
}


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode('ascii')


def decode(value):
    if not re.fullmatch(r'[A-Za-z0-9_-]+={0,2}', value):
        raise ValueError('Invalid subscription key')
    return base64.urlsafe_b64decode(value + '=' * (-len(value) % 4))


def validate_keys(p256dh, auth):
    public, secret = decode(p256dh), decode(auth)
    if len(public) != 65 or len(secret) != 16:
        raise ValueError('Invalid subscription key')
    ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), public)


async def endpoint_address(endpoint):
    """Validate every answer and return a pinned address; never follow redirects."""
    if len(endpoint) > 2048 or any(ord(c) <= 32 or ord(c) >= 127 for c in endpoint) or '\\' in endpoint:
        raise ValueError('Invalid push endpoint')
    parts = urlsplit(endpoint)
    if parts.scheme != 'https' or not parts.hostname or parts.username or parts.password or parts.fragment or parts.port not in (None, 443):
        raise ValueError('Push requires a public HTTPS endpoint on port 443')
    host = parts.hostname.lower().rstrip('.')
    if host == 'localhost' or host.endswith(('.localhost', '.local', '.internal')):
        raise ValueError('Private push endpoint refused')
    try:
        addresses = [ipaddress.ip_address(host)]
    except ValueError:
        try:
            answers = await asyncio.wait_for(asyncio.get_running_loop().getaddrinfo(host, 443, type=socket.SOCK_STREAM), 5)
            addresses = [ipaddress.ip_address(answer[4][0]) for answer in answers]
        except (OSError, TimeoutError):
            raise ValueError('Push endpoint could not be resolved') from None
    if not addresses or any(not a.is_global or a.is_multicast or (a.version == 6 and a.ipv4_mapped is not None) for a in addresses):
        raise ValueError('Private push endpoint refused')
    return str(addresses[0])


def key_path():
    path = notification_preference.preference_file_path().parent / 'web-push-vapid.pem'
    if path.resolve().is_relative_to(Path(__file__).resolve().parents[3]):
        raise ValueError('Push keys require an app data directory outside the source tree')
    return path


def vapid_key():
    """Create under a file lock; reject symlinks, hard links and non-files."""
    import fcntl
    path = key_path().absolute()
    if path.parent.resolve() != path.parent:
        raise ValueError('Unsafe push key directory')
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise ValueError('Unsafe push key file')
        fcntl.flock(fd, fcntl.LOCK_EX)
        os.fchmod(fd, 0o600)
        content = os.read(fd, 4097)
        if not content:
            key = ec.generate_private_key(ec.SECP256R1())
            content = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
            os.write(fd, content)
            os.fsync(fd)
        key = serialization.load_pem_private_key(content, password=None)
        if not isinstance(key, ec.EllipticCurvePrivateKey) or not isinstance(key.curve, ec.SECP256R1):
            raise ValueError('Invalid push key')
        return Vapid(key)
    finally:
        os.close(fd)


def public_key():
    return b64(vapid_key().public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint))


def payload(kind, url):
    if kind not in COPY or not re.fullmatch(r'/(?:chat\?thread=[0-9]+|notifications/)', url):
        raise ValueError('Invalid push payload')
    return json.dumps(dict(title='Chief of Noumenon', body=COPY[kind], url=url), separators=(',', ':')).encode()


def encrypted_request(subscription, delivery, subject, now):
    body = http_ece.encrypt(payload(delivery.kind, delivery.url),
                            private_key=ec.generate_private_key(ec.SECP256R1()),
                            dh=decode(subscription.p256dh), auth_secret=decode(subscription.auth), version='aes128gcm')
    parts = urlsplit(subscription.endpoint)
    headers = vapid_key().sign({'aud': f'{parts.scheme}://{parts.netloc}', 'sub': subject,
                                'exp': int((now + timedelta(hours=12)).timestamp())})
    headers.update({'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
                    'TTL': '86400', 'Urgency': 'high' if delivery.kind in ('approval', 'job_plan') else 'normal',
                    'Topic': b64(hashlib.sha256(delivery.event_key.encode()).digest())[:32]})
    return body, headers


async def send(subscription, delivery, subject, now):
    address = await endpoint_address(subscription.endpoint)
    body, headers = await asyncio.to_thread(encrypted_request, subscription, delivery, subject, now)
    original = httpx.URL(subscription.endpoint)
    headers['Host'] = original.netloc.decode()
    # httpx's transport avoids the client's INFO logging of capability URLs.
    request = httpx.Request('POST', original.copy_with(host=address), headers=headers, content=body,
                            extensions={'sni_hostname': original.host, 'timeout': dict(connect=10, read=10, write=10, pool=10)})
    async with httpx.AsyncHTTPTransport(retries=0, trust_env=False) as transport:
        response = await transport.handle_async_request(request)
        try:
            return response.status_code, response.headers.get('Retry-After')
        finally:
            await response.aclose()


def quiet(options, desktop, day, now, kind):
    if kind in ('approval', 'job_plan') and options['urgent_bypass']:
        return None
    until = quiet_until(day, now)
    if desktop.quiet_hours_enabled:
        local = now.astimezone(ZoneInfo(day['timezone']))
        clock = local.strftime('%H:%M')
        start, end = desktop.quiet_hours_start, desktop.quiet_hours_end
        active = start <= clock < end if start < end else clock >= start or clock < end
        if active:
            try:
                hour, minute = map(int, end.split(':'))
                finish = local.replace(hour=hour, minute=minute, second=0, microsecond=0)
                if finish <= local:
                    finish += timedelta(days=1)
                until = max(until or now, finish.astimezone(UTC))
            except ValueError:
                until = now + timedelta(hours=1)
    return until


async def remove(db, subscription):
    await db.execute(delete(PushDelivery).where(PushDelivery.subscription_id == subscription.id))
    await db.delete(subscription)


async def tick(rt, now=None):
    now = now or datetime.now(UTC)
    async with rt.session() as db:
        subs = list(await db.scalars(select(PushSubscription).where(PushSubscription.owner_id == rt.owner_id)))
    if not subs:
        return
    for sub in subs:
        async with rt.session() as db:
            await begin_write(db)
            current = await db.get(PushSubscription, sub.id)
            session = await db.get(AuthSession, sub.session_id)
            if current is None:
                continue
            if session is None or session.revoked_at or session.expires_at <= now or 'assistant' in session.scopes.split() or not {'chat', 'admin'} & set(session.scopes.split()):
                await remove(db, current)
                await db.commit()
                continue
            options = await attention.preferences(db, rt.owner_id)
            day = await chief_preferences.get(db, rt.owner_id)
            desktop = await asyncio.to_thread(notification_preference.read_preferences)
            items = await attention.events(db, rt.owner_id, max(sub.created_at, now - timedelta(days=1)), now,
                                           admin='admin' in session.scopes.split())
            known = set(await db.scalars(select(PushDelivery.event_key).where(PushDelivery.subscription_id == sub.id)))
            for item in items:
                if item['kind'] not in COPY or item['key'] in known:
                    continue
                db.add(PushDelivery(subscription_id=sub.id, event_key=item['key'], kind=item['kind'], url=item['url'],
                                    created_at=datetime.fromisoformat(item['at']), next_attempt_at=now, attempts=0,
                                    status='pending' if options.get(item['kind'], False) else 'disabled'))
            await db.commit()
        # Bounded work per tick/device; transient failures cannot retry forever.
        async with rt.session() as db:
            pending = list(await db.scalars(select(PushDelivery.id).where(PushDelivery.subscription_id == sub.id,
                PushDelivery.status == 'pending', PushDelivery.next_attempt_at <= now).order_by(PushDelivery.id).limit(50)))
        for identifier in pending:
            async with rt.session() as db:
                await begin_write(db)
                row = await db.scalar(select(PushDelivery).where(PushDelivery.id == identifier).with_for_update())
                current = await db.get(PushSubscription, sub.id)
                if not row or not current or row.status != 'pending':
                    continue
                session = await db.get(AuthSession, sub.session_id, populate_existing=True)
                if not session or session.revoked_at or session.expires_at <= now or 'assistant' in session.scopes.split():
                    await remove(db, current)
                    await db.commit()
                    break
                options = await attention.preferences(db, rt.owner_id)
                if 'admin' not in session.scopes.split():
                    from app.db.models import Thread
                    match = re.fullmatch(r'/chat\?thread=([0-9]+)', row.url)
                    thread = await db.get(Thread, int(match[1])) if match else None
                    if row.kind != 'test' and (not thread or thread.owner_id != rt.owner_id or 'chat' not in session.scopes.split()):
                        row.status = 'expired'
                        await db.commit()
                        continue
                if options.get(row.kind, False) and row.kind in ('approval', 'job_plan', 'routine_needs_input') and row.event_key not in {i['key'] for i in items}:
                    row.status = 'expired'
                    await db.commit()
                    continue
                if row.created_at + timedelta(days=1) <= now or row.attempts >= 5:
                    row.status = 'expired'
                    await db.commit()
                    continue
                if row.kind != 'test' and not options.get(row.kind, False):
                    row.status = 'disabled'
                    await db.commit()
                    continue
                held = quiet(options, desktop, day, now, row.kind)
                if held:
                    row.next_attempt_at = held
                    await db.commit()
                    continue
                row.status, row.attempts = 'sending', row.attempts + 1
                await db.commit()
                try:
                    code, retry_after = await send(current, row, options['vapid_subject'], now)
                except (OSError, ValueError, httpx.HTTPError):
                    code, retry_after = 0, None
                await begin_write(db)
                # Revocation/removal while I/O was in flight cannot recreate a subscription.
                current = await db.get(PushSubscription, sub.id, populate_existing=True)
                row = await db.get(PushDelivery, identifier, populate_existing=True)
                if not current or not row:
                    continue
                if code in (404, 410):
                    await remove(db, current)
                elif 200 <= code < 300:
                    row.status = 'sent'
                    current.last_success_at, current.failure_count = now, 0
                else:
                    current.failure_count += 1
                    row.status = 'failed'
                    if (code == 429 or 500 <= code < 600) and row.attempts < 5:
                        delay = min(3600, 60 * 2 ** (row.attempts - 1))
                        if retry_after and retry_after.isdigit():
                            delay = max(delay, min(86400, int(retry_after[:8])))
                        row.status, row.next_attempt_at = 'pending', now + timedelta(seconds=delay)
                await db.commit()
                if code in (404, 410):
                    break
    async with rt.session() as db:
        # Events older than 24h cannot be re-enqueued; retain receipts for seven days.
        await db.execute(delete(PushDelivery).where(PushDelivery.subscription_id.in_(
            select(PushSubscription.id).where(PushSubscription.owner_id == rt.owner_id)),
            PushDelivery.created_at < now - timedelta(days=7)))
        await db.commit()
