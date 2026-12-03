// Notifications panel on a phone: opens as a bottom sheet, stays on the chat page, rows are plain.
import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright/index.mjs';
const origin = process.env.NOTIFICATIONS_URL || 'http://127.0.0.1:3935';
const shots = process.env.NOTIFICATIONS_SHOTS;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--disable-background-networking'] });
const stamp = '2026-12-01T12:00:00Z';
const note = (id, title, body, kind = 'routine') => ({ id, kind, title, body, thread_id: 1, agent_id: 1, read_at: null, created_at: stamp });
const NOTES = [
  note(1, 'Routine "Friday Shabbat times and parasha" finished', '**Shabbat in Miami (checked today on Hebcal)** - **Candle lighting:** Friday, Nov 27, **5:11 PM** - **Shabbat ends (havdalah):** Saturday, Nov 28, **6:06 PM** - **Parasha:** Vayishlach (\u05e4\u05e8\u05e9\u05ea \u05d5\u05d9\u05e9\u05dc\u05d7) **Coming week** - **Chanukah:** first candle is next Friday, Dec 4. Light the Chanukah candle **before** the Shabbat candles.'),
  note(2, '1 thing needs you', "curl -sS --max-time 20 'https://www.hebcal.com/shabbat?cfg=json&geonameid=4164138&M=on&lg=s&leyning=off&b=18&m=50' | python3 -m json.tool | head -80", 'approval'),
  note(3, 'Reminder', 'Chanukah starts in 1 week (evening of Dec 4)', 'reminder'),
];
let checks = 0;
try {
  for (const [width, height] of [[360, 640], [390, 844], [1280, 800]]) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block', hasTouch: width < 721, isMobile: width < 721 });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [], decisions = [];
    page.on('pageerror', error => errors.push(error.message));
    const bots = ['Chief', 'Inbox', 'Builder', 'Local', 'Research', 'Calendar'].map((name, i) => ({ id: i + 1, name, provider: 'claude', model: null, archived_at: null, pinned: true, approval_mode: 'ask', memory_enabled: false, workspace_path: '/workspace', instructions: '' }));
    const threads = bots.map(bot => ({ id: bot.id, agent_id: bot.id, title: `Chat with ${bot.name}`, provider: 'claude', model: null, session_state: 'active', last_seq: 4, archived_at: null, created_at: stamp, updated_at: stamp, active_turn_id: 1, turns: [{ id: 1, status: 'running', prompt_text: 'Review the issue' }], computer: null }));
    const event = (seq, type, data) => ({ seq, thread_id: 1, turn_id: 1, type, data, ts: stamp });
    const events = [event(1, 'turn.started', { prompt_text: 'Review the issue' }), event(2, 'assistant.message', { text: 'The issue is ready. הפרטים מוכנים.' }), ...['oldest', 'newest'].map((id, i) => event(i + 3, 'approval.requested', { approval_id: id, tool: 'mcp__composio__apps_run', kind: 'other', summary: id, input: { Repository: 'owner/project', Title: id } }))];
    const jobs = [{ id: 1, thread_id: 1, agent_id: 1, goal: 'Review changes', status: 'running', workspace: '/workspace', plan: null, summary: null, outcome: null, error: null, skipped: 0, changed: 0, can_review: true, checkpoint_at: null, checkpoint_deleted_at: null, created_at: stamp, finished_at: null }];
    await page.route('**/*', async route => {
      const url = new URL(route.request().url()), path = url.pathname.replace(/^\/api\/v1/, '');
      if (url.origin === origin && !url.pathname.startsWith('/api/v1/')) return route.continue();
      if (!url.pathname.startsWith('/api/v1/')) return route.abort();
      let body = {};
      if (/\/approvals\/(oldest|newest)$/.test(path)) {
        const id = path.split('/').at(-1), decision = route.request().postDataJSON().decision;
        decisions.push({ id, decision });
        events.push(event(events.length + 1, 'approval.resolved', { approval_id: id, decision, status: decision === 'allow' ? 'allowed' : 'denied' }));
        body = { status: decision === 'allow' ? 'allowed' : 'denied' };
      } else if (path.endsWith('/events/stream')) return route.fulfill({ contentType: 'text/event-stream', body: events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') });
      else if (path.endsWith('/events')) body = { events, has_more: false };
      else if (path === '/auth/status') body = { configured: true, owner_configured: true, signed_in: true, desktop: false };
      else if (path === '/auth/session') body = { kind: 'browser', scopes: ['admin', 'chat'], csrf_token: 'fixture-only' };
      else if (path.startsWith('/onboarding')) body = { status: 'configured', version: 1, existing_agents: true };
      else if (path === '/agents') body = bots;
      else if (/^\/agents\/\d+$/.test(path)) body = bots[Number(path.split('/').at(-1)) - 1];
      else if (path === '/threads') body = threads;
      else if (/^\/threads\/\d+$/.test(path)) body = threads[Number(path.split('/').at(-1)) - 1];
      else if (path === '/engines') body = [{ id: 'claude', label: 'Claude', available: true, installed: true, models: [], capabilities: { tools: true, approvals: true, computers: true, plan: true } }];
      else if (path === '/local/status') body = { available: true, enabled: true, tools_enabled: true };
      else if (path === '/local/sandbox') body = { protected: true };
      else if (path === '/team') body = { enabled: true, team: { id: 1, lead_agent_id: 1 }, agents: bots, members: [], jobs: [], lead_ready: { ok: true } };
      // Two teams of three (layout decision of 2026-12-01): the top row shows the chiefs, the panel a team's bots.
      else if (path === '/teams') body = { enabled: true, limits: { max_teams: 12 }, teams: [
        { id: 1, name: 'Main', lead_agent_id: 1, position: 0, agent_ids: [1, 2, 3], waiting: 0, waiting_agent_ids: [] },
        { id: 2, name: 'Field', lead_agent_id: 4, position: 1, agent_ids: [4, 5, 6], waiting: 0, waiting_agent_ids: [] }], solo_agent_ids: [], solo_waiting: 0, solo_waiting_agent_ids: [] };
      else if (path === '/jobs') body = jobs;
      else if (path === '/attention/away') body = { items: [], total: 0, more: 0 };
      else if (path === '/notifications/unread-count') body = { unread: 3 };
      else if (path === '/notifications') body = NOTES;
      else if (path === '/notifications/preferences') body = { desktop_enabled: false };
      else if (path === '/computers/health') body = { available: false, error: 'Computer unavailable in fixture.' };
      else if (path.endsWith('/computer')) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
      else if (/\/(skills|rooms|approvals|computers|notifications|accounts|devices|roles|activity|catalog\/starters)$/.test(path)) body = [];
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.goto(`${origin}/chat?thread=1`);
    const bell = page.locator('.chat-heading button:has(.notification-badge)');
    await bell.waitFor();
    if (width < 721) await bell.tap(); else await bell.click();
    const panel = page.locator('.notification-panel');
    await panel.waitFor();
    await page.locator('.notification-row').nth(2).waitFor();
    await page.waitForTimeout(400);
    assert.ok(new URL(page.url()).pathname.startsWith('/chat'), `opening the bell stays on the chat (${page.url()})`); checks++;
    assert.equal(await panel.count(), 1); checks++;
    const box = await panel.boundingBox();
    const view = page.viewportSize();
    const rows = await page.locator('.notification-row').evaluateAll(nodes => nodes.map(node => ({ radius: getComputedStyle(node).borderTopLeftRadius, text: node.innerText, height: node.getBoundingClientRect().height })));
    assert.equal(rows.length, 3); checks++;
    for (const row of rows) {
      assert.equal(row.radius, '0px', 'a row is a rectangle'); checks++;
      assert.ok(!row.text.includes('**'), 'no Markdown markers'); checks++;
      assert.ok(row.height < 170, `a row stays short (${row.height})`); checks++;
    }
    if (width < 721) {
      assert.ok(Math.abs(box.x) < 1 && Math.abs(box.width - view.width) < 1, `the sheet is as wide as the screen (${JSON.stringify(box)})`); checks++;
      assert.ok(Math.abs(box.y + box.height - view.height) < 1, `the sheet sits on the bottom edge (${JSON.stringify(box)})`); checks++;
      assert.ok(box.height <= view.height * 0.8 + 1, 'the sheet leaves the top of the chat visible'); checks++;
      // The sheet is the topmost thing where it is drawn: a tap in its middle lands inside it.
      const inside = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.notification-panel'), [view.width / 2, box.y + box.height / 2]);
      assert.ok(inside, 'nothing covers the sheet'); checks++;
    } else {
      assert.ok(box.width <= 321, 'on a laptop it stays a small panel'); checks++;
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no sideways scroll'); checks++;
    if (shots) await page.screenshot({ path: `${shots}/notifications-${width}.png` });
    assert.deepEqual(errors, []); checks++;
    await context.close();
  }
  console.log(`notifications browser test passed (${checks} checks)`);
} finally { await browser.close(); }
