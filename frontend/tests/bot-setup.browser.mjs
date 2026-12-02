// Isolated API fixtures. No live accounts, engines or external requests.
import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright/index.mjs';
const origin = process.env.CONTROL_ROOM_URL || 'http://127.0.0.1:3935';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--disable-background-networking'] });
const stamp = '2026-11-29T12:00:00Z';
const chief = { id: 1, name: 'Chief', provider: 'claude', archived_at: null, approval_mode: 'ask', memory_enabled: false, workspace_path: '/fixture', instructions: '', created_at: stamp, updated_at: stamp };
const bot = { ...chief, id: 2, name: 'Bills helper' };
const thread = { id: 1, agent_id: 1, title: 'Build a bot', provider: 'claude', session_state: 'active', last_seq: 1, archived_at: null, created_at: stamp, updated_at: stamp, active_turn_id: null, turns: [], computer: null };
let checks = 0;
try {
  for (const width of [320, 390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    const page = await context.newPage(), writes = [], errors = [];
    let integration = 'connector', composioConnected = true;
    let capable = true, scopes = ['admin', 'chat'], cardKind = 'bot_test', failLoad = false;
    let test = { id: 1, agent_id: 2, name: 'Bills helper', lead_thread_id: 1, thread_id: null, status: 'offered', sample: 'Summarize sample bills', answer: '', missing_apps: ['gmail'], finished_at: null, current: true, routine_ids: [7] };
    const event = () => ({ seq: 1, type: 'chat.card', thread_id: 1, turn_id: null, ts: stamp, data: { id: 'a'.repeat(32), kind: cardKind, integration, test_id: 1, agent_id: 2, provider: 'gmail', name: 'Gmail' } });
    page.on('pageerror', e => errors.push(e.message));
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url()), method = req.method();
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith('/api/v1/')) return route.continue();
      const path = url.pathname.slice(7);
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) writes.push({ path, body: req.postData() ? req.postDataJSON() : null });
      let body = {};
      if (path === '/auth/status') body = { configured: true, owner_configured: true, setup_allowed: false, signed_in: true };
      else if (path === '/auth/session') body = { kind: 'browser', scopes, csrf_token: 'fixture', user_id: null };
      else if (path === '/onboarding' || path === '/onboarding/detect') body = { version: 1, status: 'configured', agent_id: 1, existing_agents: true };
      else if (path === '/agents') body = [chief, bot];
      else if (path === '/agents/1') body = chief;
      else if (path === '/agents/2' && method === 'DELETE') return route.fulfill({ status: 204 });
      else if (path === '/agents/2') body = bot;
      else if (path === '/threads') body = [thread];
      else if (path === '/threads/1') body = thread;
      else if (path.endsWith('/events/stream')) return route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify(event())}\n\n` });
      else if (path.endsWith('/events')) body = { events: [event()], has_more: false };
      else if (path === '/engines') body = [{ id: 'claude', label: 'Claude', kind: 'cli', installed: capable, signed_in: capable, available: capable, reason: capable ? null : 'Sign in to Claude', models: [], capabilities: { mcp: true, plan: true, tools: true, approvals: true } }];
      else if (path === '/team') body = { team: { id: 1, lead_agent_id: 1 }, agents: [chief, bot].map(agent => ({ ...agent, is_lead: agent.id === 1, state: "idle", delegation_enabled: false })), members: [], jobs: [], limits: {}, enabled: true, lead_ready: { ok: capable, reason: capable ? null : 'Sign in to Claude' } };
      else if (path === '/agent-tests/1') { if (failLoad) return route.fulfill({ status: 503, body: '{}' }); body = test; }
      else if (path === '/agent-tests/1/run') { test = { ...test, status: 'running', thread_id: 9, sample: req.postDataJSON().sample }; body = test; }
      else if (path === '/agent-tests/1/keep') { test = { ...test, status: 'kept' }; body = test; }
      else if (path === '/agent-tests/1/change') { test = { ...test, status: 'changed' }; body = test; }
      else if (path === '/agent-tests/agent/2') body = test;
      else if (path === '/templates') body = { version: 1, categories: [], templates: [] };
      else if (path === '/local-browser/settings') body = { setting: { effective_value: false, source: 'default', version: 0 }, reason: null };
      else if (path === '/local/status') body = { enabled: true, available: true, tools_enabled: true };
      else if (path === '/local/sandbox') body = { protected: true };
      else if (path === '/integrations/composio') body = { configured: integration === 'composio' };
      else if (path === '/integrations/composio/route/gmail') body = { route: 'setup', reason: 'key_required' };
      else if (path === '/integrations/composio/accounts') body = composioConnected ? [{ id: 'ca_sample', toolkit: 'gmail', status: 'ACTIVE', alias: 'Bills account' }] : [];
      else if (path === '/integrations/composio/catalog') body = { source: 'starter', complete: true, apps: [], categories: [], total: 0 };
      else if (path === '/integrations/connector') body = { providers: [{ service: 'gmail', displayName: 'Gmail', category: 'Communication', authTypes: ['oauth2'], description: 'Mail' }], connections: [], oauth: [] };
      else if (path === '/notifications/unread-count') body = { unread: 0 };
      else if (path.endsWith('/computer')) return route.fulfill({ status: 404, body: '{}' });
      else if (/\/(skills|rooms|approvals|computers|notifications|accounts|jobs|devices)$/.test(path)) body = [];
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    });
    async function open() { await page.goto(`${origin}/chat/?thread=1`); try { await page.getByTestId('bot-test-card').waitFor({ timeout: 10000 }); } catch (error) { console.error(page.url(), await page.locator('body').innerText(), errors); await page.screenshot({path: '/mnt/noumenon/tmp/cr/f3-browser-failure.png'}); throw error; } }
    async function fits(locator) {
      const box = await locator.boundingBox(); assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      for (const button of await locator.getByRole('button').all()) { const b = await button.boundingBox(); if (b) assert.ok(b.height >= 44 && b.width >= 44, '44 px tap targets'); }
    }
    await open();
    // Up to 720 px there are no avatar rows (owner's decision of 2026-12-02): Add bot is a row of the Bots sheet that the conversation header opens.
    const addBot = async () => {
      if (width <= 720) { await page.locator('.chat-heading .bot-switcher-button').click(); await page.locator('.bot-sheet').waitFor(); }
      await page.getByRole('button', { name: 'Add bot', exact: true }).click();
      // The sheet closes first and hands focus back; the next dialog opens right after.
      if (width <= 720) { await page.locator('.bot-sheet').waitFor({ state: 'detached' }); await page.getByRole('dialog').waitFor(); }
    };
    await addBot();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Describe it', exact: true }).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'Describe it' && !b.disabled));
    for (const label of ['Describe it', 'Start from a template', 'Fill in a form']) assert.equal(await dialog.getByRole('button', { name: label, exact: true }).count(), 1);
    await fits(dialog.locator('section'));
    const before = writes.length;
    await dialog.getByRole('button', { name: 'Describe it', exact: true }).click();
    assert.equal(writes.length, before, 'describe leaves starter unsent');
    await page.locator('textarea').filter({ hasNot: page.locator('[disabled]') }).first().waitFor();
    assert.ok((await page.locator('textarea').allTextContents()).some(value => value.includes("create a bot")) || await page.locator('textarea').evaluateAll(els => els.some(el => el.value.includes('create a bot'))));
    capable = false; await page.reload();
    await addBot();
    await dialog.getByText(/Choose a Claude or Codex lead/).waitFor();
    assert.equal(await dialog.getByRole('button', { name: 'Describe it', exact: true }).isDisabled(), true);
    await dialog.getByRole('button', { name: 'Fill in a form', exact: true }).click();
    await page.locator('#agent-editor-form').waitFor();
    await page.keyboard.press('Escape');
    capable = true; await open();
    let card = page.getByTestId('bot-test-card'); await card.getByLabel('Sample task').fill('Use my sample');
    await fits(card);
    await card.getByRole('button', { name: 'Test run', exact: true }).click();
    await card.getByText(/Test running/).waitFor();
    assert.equal(writes.find(w => w.path.endsWith('/run')).body.sample, 'Use my sample');
    cardKind = 'bot_test_result'; test = { ...test, status: 'succeeded', answer: '<script>unsafe</script> Would summarize bills by date.', finished_at: stamp };
    await page.reload(); card = page.getByTestId('bot-test-card');
    await card.getByText(/Would summarize bills/).waitFor();
    assert.equal(await card.locator('script').count(), 0);
    assert.ok((await card.innerText()).includes('Missing apps: gmail'));
    await fits(card);
    await page.screenshot({ path: `/mnt/noumenon/tmp/cr/f3-result-${width}.png` });
    await card.getByRole('button', { name: 'Keep it', exact: true }).click();
    await card.getByText('Bot ready', { exact: true }).waitFor();
    assert.ok(!writes.some(w => w.path === '/routines/7/resume'), 'Keep leaves routine off');
    await card.getByRole('button', { name: 'Not now', exact: true }).click();
    await page.reload();
    await card.getByRole('button', { name: 'Turn on routine #7', exact: true }).click();
    await card.getByText('Routine turned on', { exact: true }).waitFor();
    assert.equal(writes.filter(w => w.path === '/routines/7/resume').length, 1);
    await card.getByRole('button', { name: 'Change something', exact: true }).click();
    await card.getByLabel('What should change?').fill('Group by due date');
    await card.getByRole('button', { name: 'Send correction', exact: true }).click();
    await card.getByText(/Correction sent/).waitFor();
    assert.equal(writes.find(w => w.path.endsWith('/change')).body.correction, 'Group by due date');
    test = { ...test, status: 'succeeded' }; await page.reload();
    await card.getByRole('button', { name: 'Delete it', exact: true }).click();
    await dialog.getByRole('button', { name: 'Delete it', exact: true }).click();
    await page.getByText('Bot deleted', { exact: true }).waitFor();
    assert.ok(writes.some(w => w.path === '/agents/2' && w.body === null));
    scopes = ['chat']; await page.reload();
    await card.getByRole('button', { name: 'Keep it', exact: true }).waitFor();
    for (const label of ['Keep it', 'Change something', 'Delete it']) assert.equal(await card.getByRole('button', { name: label, exact: true }).isDisabled(), true);
    scopes = ['chat', 'manage']; await page.reload();
    await card.getByRole('button', { name: 'Keep it', exact: true }).waitFor();
    assert.equal(await card.getByRole('button', { name: 'Keep it', exact: true }).isEnabled(), true);
    assert.equal(await card.getByRole('button', { name: 'Delete it', exact: true }).isDisabled(), true);
    failLoad = true; await page.reload(); await card.getByRole('alert').waitFor();
    failLoad = false; await card.getByRole('button', { name: 'Retry', exact: true }).click(); await card.getByRole('button', { name: 'Keep it', exact: true }).waitFor();
    scopes = ['admin', 'chat']; cardKind = 'connect'; await page.reload();
    const connect = page.getByTestId('chat-connect'); await connect.getByRole('button', { name: 'Skip this app', exact: true }).click();
    await page.getByText('Skipped; app still missing', { exact: true }).waitFor();
    assert.equal(writes.at(-1).body.choice, -1);
    integration = 'composio'; await page.reload();
    await connect.getByRole('button', { name: 'Save access and continue', exact: true }).waitFor();
    await fits(connect);
    await connect.getByRole('button', { name: 'Save access and continue', exact: true }).click();
    await page.getByTestId('answered-card').waitFor();
    const grant = writes.filter(w => w.path === '/agents/2' && w.body?.connector_scopes).at(-1);
    assert.deepEqual(grant.body.connector_scopes, { gmail: 'read' });
    assert.deepEqual(grant.body.connector_account_scopes, { gmail: ['ca_sample'] });
    assert.ok(!writes.some(w => w.path === '/agents/1'), 'connect never grants the lead');
    composioConnected = false; await page.reload();
    await connect.getByRole('button', { name: 'Connect', exact: true }).click();
    await dialog.waitFor();
    await fits(dialog);
    await page.keyboard.press('Escape');
    cardKind = 'welcome'; await page.reload();
    await page.getByRole('link', { name: 'Describe it', exact: true }).click();
    await dialog.getByRole('button', { name: 'Describe it', exact: true }).waitFor();
    assert.equal(errors.length, 0, errors.join('\n'));
    checks += 1;
    await context.close();
  }
  console.log(`${checks} viewport flows passed (chooser, no lead, unsent starter, test, keep, change, delete, routine default, scopes, retry, skip, Composio grants, tap targets and overflow).`);
} finally { await browser.close(); }
