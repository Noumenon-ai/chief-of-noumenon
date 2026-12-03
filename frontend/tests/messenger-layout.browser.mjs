// Messenger layout and interactions against isolated fixtures; no live providers.
import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright/index.mjs';
const origin = process.env.MESSENGER_URL || 'http://127.0.0.1:3935';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--disable-background-networking'] });
const stamp = '2026-12-01T12:00:00Z';
let checks = 0;
try {
  for (const width of [1440, 900, 390]) for (const theme of ['light', 'dark']) for (const language of ['en', 'he']) {
    const context = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.addInitScript(({ theme, language }) => { localStorage.setItem('od-theme', theme); localStorage.setItem('od-language', language); }, { theme, language });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [], decisions = [], fonts = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (request.resourceType() === 'font') fonts.push(request.url()); });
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
      else if (path === '/notifications/unread-count') body = { unread: 0 };
      else if (path === '/notifications/preferences') body = { desktop_enabled: false };
      else if (path === '/computers/health') body = { available: false, error: 'Computer unavailable in fixture.' };
      else if (path.endsWith('/computer')) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
      else if (/\/(skills|rooms|approvals|computers|notifications|accounts|devices|roles|activity|catalog\/starters)$/.test(path)) body = [];
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.goto(`${origin}/chat?thread=1`);
    await page.locator('.approval-waiting').first().waitFor().catch(async error => { console.error(await page.locator('body').innerText(), errors); throw error; });
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.locator('.bot-rail').count(), 0);
    const dir = await page.locator('html').getAttribute('dir');
    assert.equal(dir, language === 'he' ? 'rtl' : 'ltr');
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
    if (width > 720) {
      // The top row holds one avatar per team; every bot stays reachable through its team's panel.
      const tabs = page.locator('.team-row [role=tablist] [role=tab]');
      assert.equal(await tabs.count(), 2);
      const members = page.locator('.team-panel [role=tablist] [role=tab]');
      await members.first().waitFor();
      assert.equal(await members.count(), 3);
      const reachable = new Set(await members.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-bot'))));
      const nextHref = await tabs.nth(1).getAttribute('href');
      const firstHref = await tabs.first().getAttribute('href');
      await tabs.first().focus();
      await page.keyboard.press(language === 'he' ? 'ArrowLeft' : 'ArrowRight');
      await page.waitForURL(url => url.search === new URL(nextHref, origin).search);
      assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true');
      await page.waitForFunction(() => document.querySelector('.team-panel')?.getAttribute('data-team') === '2');
      for (const id of await members.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-bot')))) reachable.add(id);
      assert.equal(reachable.size, 6, 'all six bots are reachable');
      // The panel is a list as well: down and up beside the conversation, sideways (mirrored) on a phone.
      const memberHref = await members.nth(1).getAttribute('href');
      await members.first().focus();
      await page.keyboard.press(width > 720 ? 'ArrowDown' : language === 'he' ? 'ArrowLeft' : 'ArrowRight');
      await page.waitForURL(url => url.search === new URL(memberHref, origin).search);
      assert.equal(await members.nth(1).getAttribute('aria-selected'), 'true');
      assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true');
      await tabs.nth(1).focus();
      await page.keyboard.press('Home');
      await page.waitForURL(url => url.search === new URL(firstHref, origin).search);
    } else {
      // A phone has no avatar rows (owner's decision of 2026-12-02): every bot stays reachable through
      // the Bots sheet that the conversation header opens, one section per team.
      assert.equal(await page.locator('.team-row, .team-panel, .team-bots').count(), 0);
      const opener = page.locator('.chat-heading .bot-switcher-button');
      const openerFocused = () => page.waitForFunction(() => document.activeElement?.classList.contains('bot-switcher-button'));
      const sheet = page.getByRole('dialog'), rows = sheet.locator('.bot-sheet-bot');
      await opener.click();
      await page.locator('.bot-sheet').waitFor();
      assert.equal(await sheet.locator('.bot-sheet-section').count(), 2);
      assert.equal(await sheet.locator('.bot-sheet-section').first().locator('.bot-sheet-bot').count(), 3);
      assert.equal(new Set(await rows.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-bot')))).size, 6, 'all six bots are reachable');
      // The rows are a list: down, up, Home and End move through them and Enter opens one.
      const hrefs = await rows.evaluateAll(nodes => nodes.map(node => node.getAttribute('href')));
      await page.waitForFunction(() => document.activeElement?.matches('.bot-sheet-bot[aria-current=true]'));
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForURL(url => url.search === new URL(hrefs[1], origin).search);
      await sheet.waitFor({ state: 'hidden' });
      await openerFocused();
      assert.equal((await page.locator('.chat-heading .bot-switcher-team').innerText()).trim(), 'Main');
      await page.keyboard.press('Enter');
      await page.locator('.bot-sheet').waitFor();
      await page.waitForFunction(() => document.activeElement?.matches('.bot-sheet-bot[aria-current=true]'));
      assert.equal(await rows.nth(1).getAttribute('aria-current'), 'true');
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await page.waitForURL(url => url.search === new URL(hrefs[5], origin).search);
      await sheet.waitFor({ state: 'hidden' });
      await openerFocused();
      await page.waitForFunction(() => document.querySelector('.chat-heading .bot-switcher-team')?.textContent === 'Field');
    }
    await page.goto(`${origin}/chat?thread=1`);
    await page.locator('.approval-waiting').first().waitFor();
    await page.locator('.jobs-toggle').waitFor();
    assert.equal(await page.locator('.jobs-popover').count(), 0);
    await page.locator('.jobs-toggle').click();
    await page.locator('.jobs-popover').waitFor();
    assert.equal(await page.getByRole('article').count(), 1);
    await page.keyboard.press('Escape');
    await page.locator('.jobs-popover').waitFor({ state: 'hidden' });
    const conversation = await page.locator('.control-chat').boundingBox();
    const dock = await page.locator('.approval-dock').boundingBox(), composer = await page.locator('.chat-composer').boundingBox();
    assert.ok(Math.abs(dock.y + dock.height - composer.y) < 2, 'approval sheet touches composer');
    assert.ok(composer.y + composer.height <= 1000, 'composer stays within viewport');
    assert.equal(await page.locator('.approval-count').innerText(), language === 'he' ? 'ממתין לך · 2' : 'Waiting for you · 2');
    for (const selector of ['.approval-allow', '.approval-deny']) {
      const box = await page.locator(selector).first().boundingBox();
      assert.ok(box.height >= 48);
    }
    assert.equal(Math.round((await page.locator('.approval-allow').first().boundingBox()).width), Math.round((await page.locator('.approval-deny').first().boundingBox()).width));
    // A phone reads 15 px messages (slimming pass of 2026-12-02); wider screens keep 17 px.
    assert.equal(await page.locator('p.message-bubble').evaluate(el => getComputedStyle(el).fontSize), width > 720 ? '17px' : '15px');
    assert.equal(await page.locator('p.message-bubble').evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)');
    const owner = await page.locator('p.message-bubble').boundingBox();
    const bot = await page.locator('.bot-bubble').boundingBox();
    assert.ok(language === 'he' ? owner.x < bot.x : owner.x > bot.x, 'message alignment mirrors');
    await page.locator('.computer-toggle').click();
    if (width > 720) {
      const computer = page.locator('.control-room > aside'); await computer.waitFor();
      assert.equal(await computer.evaluate(el => getComputedStyle(el).position), 'fixed');
      assert.equal(Math.round((await computer.boundingBox()).width), width === 900 ? 260 : 300);
      assert.deepEqual(await page.locator('.control-chat').boundingBox(), conversation, 'computer does not move conversation');
      await computer.getByRole('button').first().click();
    } else { await page.getByRole('dialog').waitFor(); await page.keyboard.press('Escape'); }
    await page.locator('.approval-allow').first().click();
    await page.waitForFunction(() => document.querySelectorAll('.approval-waiting').length === 1);
    assert.deepEqual(decisions[0], { id: 'oldest', decision: 'allow' });
    await page.locator('.approval-deny').click();
    await page.locator('.approval-dock').waitFor({ state: 'hidden' });
    assert.deepEqual(decisions[1], { id: 'newest', decision: 'deny' });
    assert.equal(await page.locator('.approval-receipt').count(), 2);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.locator('.brand-menu').focus(); await page.keyboard.press('Enter');
    await page.getByRole('menu').waitFor(); await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('role')), 'menuitem');
    await page.keyboard.press('Escape');
    assert.ok(fonts.length > 0 && fonts.every(url => new URL(url).origin === origin), 'fonts are self-hosted');
    assert.deepEqual(errors, []);
    checks++; console.log(`PASS Messenger ${width}px ${theme} ${language}`);
    await context.close();
  }
  console.log(`${checks} Messenger browser cases passed`);
} finally { await browser.close(); }
