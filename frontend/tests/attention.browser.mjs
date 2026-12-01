// Browser fixtures stay local; no real push subscription or vendor request.
import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright/index.mjs';
const origin = process.env.CONTROL_ROOM_URL || 'http://127.0.0.1:3935';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--disable-background-networking'] });
let checks = 0;
const stamp = '2026-11-29T12:00:00Z';
const item = { key: 'approval:1', kind: 'approval', status: 'approval', bot: 'Writer', needs_owner: true, title: null, at: stamp, url: '/chat?thread=1', thread_id: 1 };
const options = { away_minutes: 30, vapid_subject: 'mailto:owner@localhost', urgent_bypass: false, approval: true, job_plan: true, job_result: true, routine_failed: true, routine_needs_input: true, routine_success: false, test_finished: true, delegated_finished: true, reminder: true, inbox_urgent: true };
try {
  for (const width of [320, 390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    let fail = false, malformed = false, failPush = false, hold = false, empty = false, dismissed = false, subscriptions = [], scopes = ['admin', 'chat'];
    const writes = [], errors = [];
    await context.addInitScript(() => {
      const subscription = { endpoint: 'https://push.example.test/test', toJSON: () => ({ keys: { p256dh: 'fixture-key', auth: 'fixture-auth' } }), unsubscribe: async () => true };
      const registration = { pushManager: { getSubscription: async () => null, subscribe: async () => subscription } };
      Object.defineProperty(navigator, 'serviceWorker', { value: { register: async () => registration, ready: Promise.resolve(registration), getRegistration: async () => registration, addEventListener() {}, removeEventListener() {} } });
      if (localStorage.getItem('testInsecure')) Object.defineProperty(window, 'isSecureContext', { value: false });
      if (localStorage.getItem('testIOS')) Object.defineProperty(navigator, 'userAgent', { value: 'iPhone Safari' });
      Object.defineProperty(window, 'PushManager', { value: class {} });
      Object.defineProperty(window, 'Notification', { value: class { static permission = localStorage.getItem('testPermission') || 'default'; static async requestPermission() { this.permission = 'granted'; return 'granted'; } } });
    });
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname.slice(7), method = req.method();
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith('/api/v1/')) return route.continue();
      if (['POST', 'PUT', 'DELETE'].includes(method)) writes.push({ path, body: req.postData() ? req.postDataJSON() : null });
      let body = {};
      const agent = { id: 1, name: 'Writer', provider: 'claude', archived_at: null, approval_mode: 'ask', memory_enabled: false, instructions: '', created_at: stamp, updated_at: stamp };
      const thread = { id: 1, agent_id: 1, title: 'Work', provider: 'claude', session_state: 'active', last_seq: 0, archived_at: null, created_at: stamp, updated_at: stamp, active_turn_id: null, turns: [], computer: null };
      if (path === '/auth/status') body = { configured: true, owner_configured: true, setup_allowed: false, signed_in: true };
      else if (path === '/auth/session') body = { kind: 'browser', scopes, csrf_token: 'fixture', user_id: null };
      else if (path === '/onboarding' || path === '/onboarding/detect') body = { version: 1, status: 'configured', existing_agents: true };
      else if (path === '/attention/activity') return route.fulfill({ status: 204 });
      else if (path === '/attention/away/dismiss') { dismissed = true; return route.fulfill({ status: 204 }); }
      else if (path === '/attention/away') {
        if (hold) await new Promise(resolve => setTimeout(resolve, 1000));
        if (fail) return route.fulfill({ status: 503, body: '{}' });
        if (malformed) return route.fulfill({ contentType: 'application/json', body: '{}' });
        const hidden = empty || (dismissed && url.searchParams.get('history') !== 'true');
        body = { items: hidden ? [] : [item], total: hidden ? 0 : 51, more: hidden ? 0 : 1, counts: { approval: 51 }, since: '2026-11-29T10:00:00Z', until: stamp };
      } else if (path === '/attention/events') body = { items: empty ? [] : [item], total: empty ? 0 : 51, more: url.searchParams.get('offset') === '0' ? 1 : 0 };
      else if (path === '/attention/settings') { if (failPush) return route.fulfill({ status: 503, body: '{}' }); body = { options: method === 'PUT' ? req.postDataJSON() : options, can_edit: scopes.includes('admin') }; }
      else if (path === '/attention/push/key') body = { public_key: 'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' };
      else if (path === '/attention/push/subscriptions') {
        if (method === 'POST') subscriptions = [{ id: 1, current: true, service: 'push.example.test', created_at: stamp, last_success_at: null, failure_count: 0 }];
        body = method === 'POST' ? subscriptions[0] : subscriptions;
      } else if (path === '/attention/push/subscriptions/1' && method === 'DELETE') { subscriptions = []; return route.fulfill({ status: 204 }); }
      else if (path.endsWith('/test')) body = { queued: true };
      else if (path === '/agents') body = [agent];
      else if (path === '/agents/1') body = agent;
      else if (path === '/threads') body = [thread];
      else if (path === '/threads/1') body = thread;
      else if (path.endsWith('/events/stream')) return route.fulfill({ contentType: 'text/event-stream', body: '' });
      else if (path.endsWith('/events')) body = { events: [], has_more: false };
      else if (path === '/engines') body = [{ id: 'claude', label: 'Claude', kind: 'cli', installed: true, available: true, signed_in: true, models: [], capabilities: {} }];
      else if (path === '/team') body = { team: { id: 1, lead_agent_id: 1 }, agents: [{ ...agent, is_lead: true, state: "idle", delegation_enabled: false }], members: [], jobs: [], enabled: true, lead_ready: { ok: true } };
      else if (path === '/local/status') body = { enabled: true, available: true, tools_enabled: true };
      else if (path === '/local/sandbox') body = { protected: true };
      else if (path === '/notifications/unread-count') body = { unread: 0 };
      else if (path === '/notifications/preferences') body = { desktop_enabled: false, quiet_hours_enabled: false };
      else if (path.endsWith('/computer')) return route.fulfill({ status: 404, body: '{}' });
      else if (/\/(skills|rooms|approvals|computers|notifications|accounts|jobs|devices)$/.test(path)) body = [];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    async function fits(locator) {
      const box = await locator.boundingBox(); assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, `fits ${width}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      for (const control of await locator.locator('button, a, label').all()) {
        const b = await control.boundingBox(); if (b) assert.ok(b.height >= 44 && b.width >= 44, `${await control.textContent()} tap target ${JSON.stringify(b)}`);
      }
    }
    hold = true;
    await page.goto(`${origin}/chat/?thread=1`);
    const panel = page.getByTestId('away-summary');
    try { await panel.getByText('Loading your updates').waitFor({ timeout: 10000 }); } catch (error) { console.error(await page.locator('body').innerText(), errors); await page.screenshot({ path:'/mnt/noumenon/tmp/cr/f4-browser-failure.png' }); throw error; } checks++;
    hold = false; await panel.getByText('Needs you').waitFor();
    await fits(panel); await page.screenshot({ path: `/mnt/noumenon/tmp/cr/f4-away-${width}.png` }); checks++;
    assert.equal(await panel.getByRole('link', { name: /Writer/ }).getAttribute('href'), '/chat/?thread=1'); checks++;
    await panel.getByRole('button', { name: 'Dismiss summary' }).click();
    await panel.waitFor({ state: 'hidden' }); checks++;
    await page.goto(`${origin}/notifications/`); await page.getByText('Needs you').waitFor();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].find(el => el.textContent === 'Next')?.disabled); checks++;
    empty = true; await page.goto(`${origin}/chat/?thread=1`); await page.waitForTimeout(400);
    assert.equal(await panel.count(), 0); checks++;
    empty = false; fail = true; dismissed = false; await page.reload(); await panel.getByRole('alert').waitFor();
    fail = false; await panel.getByRole('button', { name: 'Try again' }).click(); await panel.getByText('Needs you').waitFor(); checks++;
    // An answer of another shape (older server, proxy page) shows the error state and leaves the conversation usable.
    malformed = true; await page.reload(); await panel.getByRole('alert').waitFor();
    assert.ok(await page.getByRole('log', { name: 'Conversation' }).isVisible()); checks++;
    malformed = false; await panel.getByRole('button', { name: 'Try again' }).click(); await panel.getByText('Needs you').waitFor(); checks++;
    // Background requests cannot mint activity; only a trusted foreground input does.
    const activity = () => writes.filter(w => w.path === '/attention/activity').length;
    await page.waitForTimeout(100); const before = activity();
    await page.evaluate(async () => { const time = Date.now(); Date.now = () => time + 31 * 60 * 1000; await fetch('/api/v1/attention/away'); });
    assert.equal(activity(), before); await panel.getByRole('link', { name: /Writer/ }).focus(); await page.keyboard.press('Tab');
    await page.waitForTimeout(200); assert.equal(activity(), before + 1); checks++;
    await page.goto(`${origin}/settings/notifications/`);
    const push = page.getByTestId('push-settings'); await push.getByText('No push subscription on this device.').waitFor(); await fits(push); checks++;
    assert.equal(await push.getByRole('switch', { name: 'Routine successes', exact: true }).isChecked(), false);
    await push.getByRole('switch', { name: 'Notifications on this device', exact: true }).focus(); await page.keyboard.press('Space');
    await push.getByRole('button', { name: 'Send a test notification' }).waitFor(); checks++;
    await push.getByRole('button', { name: 'Send a test notification' }).click(); await push.getByText('Test queued. Quiet hours still apply.').waitFor(); checks++;
    await push.getByLabel('Away after (minutes)').fill('15');
    await push.getByRole('button', { name: 'Save notification preferences' }).click();
    assert.equal(writes.find(w => w.path === '/attention/settings').body.away_minutes, 15); checks++;
    await push.getByRole('button', { name: 'Remove subscription' }).click(); await push.getByText('No push subscription on this device.').waitFor(); checks++;
    scopes = ['chat']; await page.reload(); await push.getByText('Change shared notification preferences in the owner browser.').waitFor();
    assert.equal(await push.getByLabel('Away after (minutes)').isDisabled(), true); checks++;
    await page.screenshot({ path: `/mnt/noumenon/tmp/cr/f4-notifications-${width}.png` });
    failPush = true; await page.reload(); await push.getByRole('alert').waitFor();
    failPush = false; await push.getByRole('button', { name: 'Try again' }).click(); await push.getByLabel('Away after (minutes)').waitFor(); checks++;
    await page.evaluate(() => localStorage.setItem('testPermission', 'denied')); await page.reload();
    await push.getByText('Notifications are blocked. Allow them in this browser’s site settings.').waitFor();
    assert.equal(await push.getByRole('switch', { name: 'Notifications on this device', exact: true }).isDisabled(), true); checks++;
    await page.evaluate(() => { localStorage.removeItem('testPermission'); localStorage.setItem('testInsecure', 'yes'); }); await page.reload();
    await push.getByText('Push requires HTTPS (or localhost). Open your private Tailscale HTTPS address.').waitFor(); checks++;
    await page.evaluate(() => { localStorage.removeItem('testInsecure'); localStorage.setItem('testIOS', 'yes'); }); await page.reload();
    await push.getByRole('status').filter({ hasText: 'On iPhone' }).waitFor();
    assert.equal(await push.getByRole('switch', { name: 'Notifications on this device', exact: true }).isDisabled(), true); checks++;
    empty = true; await page.goto(`${origin}/chat/?thread=1`);
    await page.getByRole('link', { name:'Notifications', exact:true }).waitFor();
    await page.getByRole('link', { name:'Notifications', exact:true }).click();
    await page.getByRole('heading', { name:'Notifications', exact:true }).waitFor(); checks++;
    assert.deepEqual(errors, []); checks++;
    await context.close();
  }
  console.log(`${checks} browser checks passed`);
} finally { await browser.close(); }
