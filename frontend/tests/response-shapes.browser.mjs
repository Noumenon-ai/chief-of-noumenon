// Every API request is intercepted; malformed success bodies must behave like failed requests.
import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright/index.mjs';
const origin = process.env.CONTROL_ROOM_URL || 'http://127.0.0.1:3935';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--disable-background-networking'] });
const stamp = '2026-11-30T12:00:00Z';
const bot = { id: 1, name: 'Writer', provider: 'claude', model: null, approval_mode: 'ask', instructions: '', archived_at: null, memory_enabled: false, workspace_path: '/work', connector_scopes: {}, connector_account_scopes: {} };
const thread = { id: 1, agent_id: 1, title: 'Work', provider: 'claude', model: null, session_state: 'active', last_seq: 1, active_turn_id: null, archived_at: null, created_at: stamp, updated_at: stamp, turns: [], computer: null };
const job = { id: 1, thread_id: 1, agent_id: 1, goal: 'Write report', workspace: '/work', status: 'succeeded', plan: 'Plan', summary: 'Done', outcome: null, error: null, skipped: 0, changed: 1, can_review: true, checkpoint_at: stamp, checkpoint_deleted_at: null, created_at: stamp, finished_at: stamp };
const test = { id: 1, agent_id: 1, name: 'Writer', thread_id: null, status: 'offered', sample: 'Sample', answer: '', missing_apps: [], finished_at: null, current: true, routine_ids: [] };
const config = { title: 'Inbox', duties: ['Read mail'], timezone: 'UTC', days: [1], any_time: false, start: '09:00', end: '17:00', checkin_kind: 'manual', checkin_spec: {}, report_frequency: 'daily', report_day: 1, report_time: '17:00', max_items: 3 };
const role = { agent_id: 1, agent_name: 'Writer', config, status: 'off', next_checkin: null, open_count: 0, waiting_count: 0, last_report_thread_id: null, checkin_summary: 'Manual' };
const folder = { name: 'Work', path: '/work', symlink: false, readable: true, allowed: true, reason: null };
const fixtures = {
  '/auth/status': { configured: true, owner_configured: true, signed_in: true, desktop: false },
  '/auth/session': { kind: 'browser', scopes: ['admin', 'chat'], csrf_token: 'fixture' },
  '/agents': [bot], '/agents/1': bot, '/threads': [thread], '/threads/1': thread,
  '/engines': [{ id: 'claude', label: 'Claude', installed: true, available: true, signed_in: true, models: [], capabilities: { tools: true, approvals: true, mcp: true, plan: true } }],
  '/local/status': { enabled: true, available: true, tools_enabled: true }, '/local/sandbox': { protected: true },
  '/team': { team: { id: 1, lead_agent_id: 1 }, agents: [{ ...bot, is_lead: true, state: "idle", delegation_enabled: false }], enabled: true, limits: {}, lead_ready: { ok: true } },
  '/team/jobs': [], '/team/activity': [], '/rooms': [], '/computers': [], '/agents/1/skills': [],
  '/notifications': [], '/notifications/unread-count': { unread: 0 }, '/notifications/preferences': { desktop_enabled: false },
  '/attention/away': { items: [], total: 0, more: 0 }, '/attention/events': { items: [], total: 0, more: 0 },
  '/attention/settings': { options: { away_minutes: 30, vapid_subject: 'mailto:owner@localhost', urgent_bypass: false }, can_edit: true },
  '/attention/push/subscriptions': [], '/attention/push/key': { public_key: 'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
  '/jobs': [job], '/jobs/1': job,
  '/jobs/1/files': { total: 1, files: [{ id: 1, path: 'report.txt', before: null, after: { kind: 'file', size: 3, mode: 420, mtime_ns: 1 }, change: 'created', undo: null }] },
  '/jobs/1/files/1/diff': { text: '+Done', reason: null, truncated: false },
  '/roles': [role], '/roles/1': role, '/roles/1/items': [], '/roles/presets': { Inbox: config },
  '/agent-tests/1': test, '/agent-tests/agent/1': test,
  '/folders': { ...folder, home: '/work', parent: null, entries: [], truncated: false },
  '/local-browser/settings': { setting: { effective_value: false, source: 'default', version: 0 }, reason: null },
  '/integrations/composio': { configured: true, apps: [] }, '/integrations/composio/accounts': [],
  '/integrations/composio/route/gmail': { route: 'setup', reason: 'key_required' },
  '/integrations/composio/catalog': { source: 'starter', complete: true, stale: false, total: 1, error: null, next_cursor: null, categories: [], apps: [{ app: 'gmail', name: 'Gmail', description: 'Mail', categories: [], icon: null, connection: 'managed', agent_actions: 'curated', curated_tools: [] }] },
  '/integrations/connector': { providers: [], connections: [], oauth: [] },
};
const events = [{ seq: 1, type: 'chat.card', thread_id: 1, turn_id: null, ts: stamp, data: { id: 'a'.repeat(32), kind: 'bot_test', test_id: 1, agent_id: 1 } }];
const chat = '/chat/?thread=1';
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
const edit = async page => { await click(page, 'Edit'); };
const jobTab = async page => { await edit(page); await page.getByRole('tab', { name: 'Job', exact: true }).click(); };
const result = async page => { await page.locator('.jobs-toggle').click(); await click(page, 'Result'); };
const teamPanel = async page => { await click(page, 'More'); await page.getByRole('menuitem', { name: 'All chats and tools', exact: true }).click(); await click(page, 'Team & Rooms'); await page.getByRole('button', { name: /Let bots work together/ }).click(); };
const alert = page => page.getByRole('alert').filter({ hasText: /unexpected response|Could not load|Could not connect|Could not save your answer/ }).first();
const scenarios = [
  { path: '/team', screen: '/chat/?view=agents', target: alert },
  ...['/team/jobs', '/team/activity'].map(path => ({ path, screen: chat, open: teamPanel, target: p => p.getByRole('dialog').getByRole('alert') })),
  ...['/integrations/composio', '/integrations/composio/accounts'].map(path => ({ path, screen: '/chat/?view=agents', target: alert })),
  { path: '/integrations/connector', screen: chat, card: 'connect', target: p => p.getByTestId('chat-connect').getByRole('alert') },
  { path: '/agents/1', screen: chat, card: 'connect', integration: 'composio', open: async p => { await click(p, 'Save access and continue'); }, target: p => p.getByTestId('chat-connect').getByRole('alert') },
  { path: '/integrations/connector/grants/1', screen: chat, card: 'connect', integration: 'connector', open: async p => { await click(p, 'Save access and continue'); }, target: p => p.getByTestId('chat-connect').getByRole('alert') },
  { path: '/jobs', screen: chat, open: page => page.locator('.jobs-toggle').click(), target: p => p.locator('[data-job-surface]').getByRole('alert') },
  { path: '/jobs', screen: '/chat/?view=jobs', target: p => p.locator('[data-job-surface]').getByRole('alert') },
  ...['/jobs/1', '/jobs/1/files', '/jobs/1/files/1/diff'].map(path => ({ path, screen: chat, open: async p => { await result(p); if (path.endsWith('/diff')) await click(p, 'Text diff'); }, target: p => p.getByRole('dialog').getByRole('alert') })),
  { path: '/roles', screen: '/chat/?view=roles', target: p => p.getByRole('region', { name: 'Team at work' }).getByRole('alert') },
  ...['/roles/1', '/roles/1/items', '/roles/presets'].map(path => ({ path, screen: '/chat/?view=agents', open: jobTab, target: p => p.getByRole('region', { name: 'Job', exact: true }).getByRole('alert') })),
  { path: '/agent-tests/1', screen: chat, target: p => p.getByTestId('bot-test-card').getByRole('alert') },
  { path: '/agent-tests/agent/1', screen: '/chat/?view=agents', open: edit, target: alert },
  { path: '/attention/away', screen: chat, target: p => p.getByTestId('away-summary').getByRole('alert') },
  { path: '/attention/events', screen: '/notifications/', target: alert },
  ...['/attention/settings', '/attention/push/subscriptions'].map(path => ({ path, screen: '/settings/notifications/', target: p => p.getByTestId('push-settings').getByRole('alert') })),
  { path: '/attention/push/key', screen: '/settings/notifications/', open: async p => { await p.getByTestId('push-settings').locator('label').filter({ has: p.getByRole('switch', { name: 'Notifications on this device', exact: true }) }).click(); }, target: p => p.getByTestId('push-settings').getByRole('alert') },
  { path: '/folders', screen: '/chat/?view=agents', open: async p => { await edit(p); await click(p, 'Choose folder'); }, target: p => p.getByRole('dialog').last().getByRole('alert') },
  { path: '/local-browser/settings', screen: '/settings/', target: p => p.getByRole('region', { name: 'Browser on this computer' }).getByRole('alert') },
  ...['/integrations/composio', '/integrations/composio/accounts', '/integrations/composio/catalog'].map(path => ({ path, screen: '/apps/', target: alert })),
  { path: '/integrations/composio/route/gmail', screen: '/apps/', open: async p => { await click(p, 'Connect'); }, target: alert },
  { path: '/integrations/connector', screen: '/apps/', open: async p => { await p.locator('summary').filter({ hasText: 'Use my own credentials instead' }).click(); }, target: alert },
];
let checks = 0;
try {
  for (const width of [390, 1440]) for (const mode of ['empty-object', 'wrong-container']) {
    const context = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.addInitScript(() => {
      const registration = { pushManager: { getSubscription: async () => null } };
      Object.defineProperty(navigator, 'serviceWorker', { value: { register: async () => registration, ready: Promise.resolve(registration), addEventListener() {}, removeEventListener() {} } });
      Object.defineProperty(window, 'PushManager', { value: class {} });
      Object.defineProperty(window, 'Notification', { value: class { static permission = 'default'; static async requestPermission() { return 'granted'; } } });
    });
    let scenario, injected, corrupt = true;
    const errors = [];
    const page = await context.newPage(); page.setDefaultTimeout(10000); page.on('pageerror', error => errors.push(error.message));
    await context.route('**/*', async route => {
      const url = new URL(route.request().url()), path = url.pathname.slice(7);
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith('/api/v1/')) return route.continue();
      if (corrupt && path === scenario?.path) {
        injected = true;
        // An empty dictionary is legitimate for presets; corrupt an entry as well.
        const body = mode === 'empty-object' ? {} : Array.isArray(fixtures[path]) ? {} : [];
        return route.fulfill({ json: body });
      }
      const cardEvents = scenario?.card ? [{ ...events[0], data: { id: 'a'.repeat(32), kind: 'connect', provider: 'gmail', name: 'Gmail', agent_id: 1, integration: scenario.integration || 'connector' } }] : events;
      if (scenario?.path === '/agents/1' && path === '/integrations/composio/accounts') return route.fulfill({ json: [{ id: 'ca_1', toolkit: 'gmail', alias: 'Work', status: 'ACTIVE' }] });
      if (scenario?.path === '/integrations/connector/grants/1' && path === '/integrations/connector') return route.fulfill({ json: { providers: [], oauth: [], connections: [{ id: 'local_1', service: 'gmail', connectionName: 'Work', status: 'active' }] } });
      if (path.endsWith('/events/stream')) return route.fulfill({ contentType: 'text/event-stream', body: cardEvents.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') });
      if (path.endsWith('/events')) return route.fulfill({ json: { events: cardEvents, has_more: false } });
      if (path.endsWith('/computer')) return route.fulfill({ status: 404, json: {} });
      if (path.startsWith('/onboarding')) return route.fulfill({ json: { version: 1, status: 'configured', existing_agents: true, agent_id: 1 } });
      return route.fulfill({ json: fixtures[path] ?? {} });
    });
    for (scenario of scenarios) {
      injected = false; corrupt = true;
      await page.goto(origin + scenario.screen);
      await scenario.open?.(page);
      if (scenario.path === '/integrations/connector/grants/1' && mode === 'empty-object') {
        await page.getByTestId('answered-card').waitFor();
      } else if (scenario.path === '/roles/presets' && mode === 'empty-object') {
        // {} is a valid empty preset dictionary, unlike [] or malformed configs.
        await page.getByRole('region', { name: 'Job', exact: true }).locator('summary').click();
        await page.getByRole('region', { name: 'Job', exact: true }).getByLabel('Job title', { exact: true }).waitFor();
        assert.equal(await scenario.target(page).count(), 0);
      } else {
        await scenario.target(page).waitFor().catch(async error => { console.error(scenario.path, await page.locator("body").innerText()); throw error; });
        assert.ok(await scenario.target(page).isVisible(), `${scenario.path}: visible error`);
      }
      assert.equal(injected, true, `${scenario.path}: malformed fixture was requested`);
      assert.deepEqual(errors, [], `${width}px ${mode} ${scenario.path}: no page errors`);
      checks++;
      if (scenario.path === '/integrations/composio' && scenario.screen.includes('view=agents')) {
        corrupt = false;
        await scenario.target(page).getByRole('button', { name: 'Try again', exact: true }).click();
        await scenario.target(page).waitFor({ state: 'hidden' });
        assert.deepEqual(errors, [], 'retry clears the error without a page error');
        checks++;
      }
    }
    await context.close();
    console.log(`PASS ${width}px ${mode}: ${scenarios.length} malformed-response screens, zero page errors`);
  }
  console.log(`${checks} browser checks passed, 0 failed`);
} finally { await browser.close(); }
