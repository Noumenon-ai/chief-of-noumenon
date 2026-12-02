// Several teams, each with its own chief: the chiefs row, the team panel, the
// strip and the phone row, against isolated fixtures; no live providers.
import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright/index.mjs';
const origin = process.env.TEAMS_URL || process.env.MESSENGER_URL || 'http://127.0.0.1:3935';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--disable-background-networking'] });
const stamp = '2026-12-01T12:00:00Z';
const MARKUP = '<img src=x onerror="window.__pwned=1">';
const words = {
  en: { solo: 'Solo', newTeam: 'New team', chief: 'Chief', waiting: 'Waiting', nameEmpty: 'Give the team a name.', blocked: 'Move or remove this team\'s bots first. A team with bots or running work cannot be deleted.', taken: 'A team already uses that name.' },
  he: { solo: 'עצמאיים', newTeam: 'צוות חדש', chief: 'ראש צוות', waiting: 'ממתין', nameEmpty: 'תנו שם לצוות.', blocked: 'קודם העבירו או הסירו את הבוטים של הצוות. אי אפשר למחוק צוות שיש בו בוטים או עבודה פעילה.', taken: 'כבר יש צוות בשם הזה.' },
};
let checks = 0;

// One owner: Main (Chief leads Builder and Inbox), Instagram (Insta leads Editor,
// who waits for the owner), and two bots in no team. `single` is one team and nothing else.
function world(single) {
  const names = single ? ['Chief', 'Inbox', 'Builder'] : ['Chief', 'Inbox', 'Builder', 'Insta', 'Editor', 'Loner', 'Hermit'];
  const bots = names.map((name, i) => ({ id: i + 1, name, provider: 'claude', model: null, archived_at: null, pinned: true, approval_mode: 'ask', memory_enabled: false, workspace_path: '/workspace', instructions: '', team_id: i < 3 ? 10 : i < 5 ? 20 : null }));
  const teams = [{ id: 10, name: 'Main', lead_agent_id: 1, position: 0 }, ...(single ? [] : [{ id: 20, name: 'Instagram', lead_agent_id: 4, position: 1 }])];
  return { bots, teams, waiting: single ? {} : { 20: [5] }, requests: [] };
}
function overview(state) {
  const order = team => state.bots.filter(bot => bot.team_id === team.id).sort((a, b) => Number(b.id === team.lead_agent_id) - Number(a.id === team.lead_agent_id) || a.id - b.id).map(bot => bot.id);
  return { enabled: true, limits: { max_teams: 12, max_agents: 24, max_depth: 3, max_parallel: 4 },
    teams: state.teams.map(team => ({ ...team, agent_ids: order(team), waiting: (state.waiting[team.id] ?? []).length, waiting_agent_ids: state.waiting[team.id] ?? [], lead_ready: { ok: true, reason: null } })),
    solo_agent_ids: state.bots.filter(bot => bot.team_id === null).map(bot => bot.id), solo_waiting: 0, solo_waiting_agent_ids: [] };
}
function teamState(state, id) {
  const team = state.teams.find(item => item.id === id) ?? state.teams[0];
  return { enabled: true, team, agents: state.bots.filter(bot => bot.team_id === team.id).map(bot => ({ ...bot, is_lead: bot.id === team.lead_agent_id, state: 'idle', delegation_enabled: true })), limits: {}, lead_ready: { ok: true } };
}

async function open(width, theme, language, state, height = 1000) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.addInitScript(({ theme, language }) => { localStorage.setItem('od-theme', theme); localStorage.setItem('od-language', language); }, { theme, language });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const threads = () => state.bots.map(bot => ({ id: bot.id, agent_id: bot.id, title: `Chat with ${bot.name}`, provider: 'claude', model: null, session_state: 'active', last_seq: 2, archived_at: null, created_at: stamp, updated_at: stamp, active_turn_id: null, turns: [{ id: bot.id, status: 'succeeded', prompt_text: 'Hello', result: `Reply from ${bot.name}` }], computer: null }));
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.replace(/^\/api\/v1/, '');
    if (url.origin === origin && !url.pathname.startsWith('/api/v1/')) return route.continue();
    if (!url.pathname.startsWith('/api/v1/')) return route.abort();
    const method = request.method();
    let body = {}, status = 200;
    if (path === '/teams' && method === 'POST') {
      const sent = request.postDataJSON();
      state.requests.push({ method, path, body: sent });
      const lead = state.bots.find(bot => bot.id === sent.lead_agent_id);
      if (!lead || lead.team_id !== null) { status = 409; body = { detail: { error_code: 'other_team', message: 'This bot already belongs to a team. A bot can be in one team only.' } }; }
      else {
        const team = { id: 30 + state.teams.length, name: sent.name, lead_agent_id: lead.id, position: state.teams.length };
        state.teams.push(team); lead.team_id = team.id; status = 201; body = teamState(state, team.id);
      }
    } else if (/^\/teams\/\d+$/.test(path) && method === 'PATCH') {
      const sent = request.postDataJSON(), team = state.teams.find(item => item.id === Number(path.split('/').at(-1)));
      state.requests.push({ method, path, body: sent });
      team.name = sent.name; body = teamState(state, team.id);
    } else if (/^\/teams\/\d+$/.test(path) && method === 'DELETE') {
      state.requests.push({ method, path });
      return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: { error_code: 'team_not_empty', message: 'This team still has bots. Move or remove them first, then delete the team.' } }) });
    } else if (path === '/agents' && method === 'POST') {
      const sent = request.postDataJSON();
      state.requests.push({ method, path, body: { name: sent.name, make_lead: sent.make_lead } });
      body = { ...state.bots[0], ...sent, id: state.bots.length + 1, team_id: null, archived_at: null };
      state.bots.push(body); status = 201;
    } else if (path === '/templates') body = { version: 1, categories: [], templates: [] };
    else if (path === '/teams') body = overview(state);
    else if (path === '/teams/attention') body = { items: [], total: 0 };
    else if (path === '/team') body = teamState(state, Number(url.searchParams.get('team_id')));
    else if (path.endsWith('/events/stream')) {
      const id = Number(path.split('/')[2]);
      return route.fulfill({ contentType: 'text/event-stream', body: [{ seq: 1, thread_id: id, turn_id: id, type: 'turn.started', data: { prompt_text: 'Hello' }, ts: stamp }, { seq: 2, thread_id: id, turn_id: id, type: 'assistant.message', data: { text: 'Hello there' }, ts: stamp }].map(e => `data: ${JSON.stringify(e)}\n\n`).join('') });
    } else if (path.endsWith('/events')) body = { events: [], has_more: false };
    else if (path === '/auth/status') body = { configured: true, owner_configured: true, signed_in: true, desktop: false };
    else if (path === '/auth/session') body = { kind: 'browser', scopes: ['admin', 'chat'], csrf_token: 'fixture-only' };
    else if (path.startsWith('/onboarding')) body = { status: 'configured', version: 1, existing_agents: true };
    else if (path === '/agents') body = state.bots;
    else if (/^\/agents\/\d+$/.test(path)) body = state.bots[Number(path.split('/').at(-1)) - 1];
    else if (path === '/threads') body = threads();
    else if (/^\/threads\/\d+$/.test(path)) body = threads()[Number(path.split('/').at(-1)) - 1];
    else if (path === '/engines') body = [{ id: 'claude', label: 'Claude', available: true, installed: true, models: [], capabilities: { tools: true, approvals: true, computers: true, plan: true, mcp: true } }];
    else if (path === '/local/status') body = { available: true, enabled: true, tools_enabled: true };
    else if (path === '/local/sandbox') body = { protected: true };
    else if (path === '/attention/away') body = { items: [], total: 0, more: 0 };
    else if (path === '/notifications/unread-count') body = { unread: 0 };
    else if (path === '/notifications/preferences') body = { desktop_enabled: false };
    else if (path === '/computers/health') body = { available: false, error: 'Computer unavailable in fixture.' };
    else if (path.endsWith('/computer')) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    else if (/\/(skills|rooms|approvals|computers|notifications|accounts|devices|roles|activity|jobs|catalog\/starters)$/.test(path)) body = [];
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto(`${origin}/chat?thread=1`);
  await page.locator('.team-row [role=tab]').first().waitFor().catch(async error => { console.error(await page.locator('body').innerText(), errors); throw error; });
  await page.locator('.team-panel [role=tab]').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  return { context, page, errors };
}

const names = locator => locator.evaluateAll(nodes => nodes.map(node => node.textContent.trim()));
const noScroll = async page => {
  const result = await page.evaluate(() => ({ ok: document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth,
    doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, width: innerWidth,
    scrollers: [...document.querySelectorAll('body, body *')].filter(el => el.scrollWidth > el.clientWidth + 1).slice(0, 14).map(el => `${el.tagName}.${String(el.className).slice(0, 40)}:${el.scrollWidth}/${el.clientWidth}:${getComputedStyle(el).overflowX}`),
    wide: [...document.querySelectorAll('body *')].filter(el => { const box = el.getBoundingClientRect(); return !el.closest('.team-row, .team-bots') && box.width > 0 && (box.right > innerWidth + 1 || box.left < -1); }).slice(0, 12).map(el => `${el.tagName}.${el.className}`) }));
  if (!result.ok) console.error('horizontal overflow', JSON.stringify(result));
  return result.ok;
};
const threadOf = url => new URL(url).searchParams.get('thread');

try {
  const cases = [];
  for (const width of [1440, 900, 390, 320]) for (const language of ['en', 'he']) cases.push([width, 'light', language]);
  cases.push([1440, 'dark', 'en'], [1440, 'dark', 'he']);
  for (const [width, theme, language] of cases) {
    const state = world(false), word = words[language], rtl = language === 'he';
    const { context, page, errors } = await open(width, theme, language, state);
    assert.equal(await page.locator('html').getAttribute('dir'), rtl ? 'rtl' : 'ltr');
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
    assert.equal(await page.locator('.bot-rail').count(), 0);

    // The top row: one chief per team with the team name under the chief's name, then Solo.
    const chiefs = page.locator('.team-row [role=tablist] [role=tab]');
    assert.equal(await chiefs.count(), 3);
    assert.deepEqual(await names(page.locator('.team-row [role=tab] strong')), ['Chief', 'Insta', word.solo]);
    assert.deepEqual(await names(page.locator('.team-row .channel-team')), ['Main', 'Instagram']);
    assert.equal(await chiefs.nth(0).getAttribute('aria-selected'), 'true');
    assert.equal(await chiefs.nth(1).getAttribute('aria-selected'), 'false');
    for (const index of [0, 1]) {
      const avatar = await chiefs.nth(index).locator('.channel-avatar').boundingBox();
      // 56 px where there is room; 44 px on a phone, where the rows must leave the screen to the conversation.
      const size = width <= 720 ? 44 : 56;
      assert.equal(Math.round(avatar.width), size); assert.equal(Math.round(avatar.height), size);
    }
    assert.equal(await chiefs.nth(0).locator('.channel-avatar').evaluate(el => getComputedStyle(el).outlineWidth), '3px', 'the selected chief keeps the 3 px ring');

    // A small amber dot marks the chief whose team has something waiting for the owner.
    assert.equal(await chiefs.nth(0).locator('.team-dot').count(), 0);
    const dot = chiefs.nth(1).locator('.team-dot');
    assert.equal(await dot.count(), 1);
    assert.equal(await dot.evaluate(el => getComputedStyle(el).backgroundColor), theme === 'dark' ? 'rgb(251, 191, 36)' : 'rgb(146, 64, 14)');
    assert.ok((await dot.boundingBox()).width <= 16);
    assert.ok((await dot.getAttribute('aria-label')).length > 0);
    assert.equal(await chiefs.nth(2).locator('.team-dot').count(), 0);

    // The controls at the end: New team, then the existing add-bot control.
    assert.equal((await page.locator('.rail-add-team .rail-add-label').innerText()).trim(), word.newTeam);
    assert.equal(await page.locator('.team-row .rail-add').count(), 2);

    // The selected team's bots, chief first.
    const panel = page.locator('.team-panel'), bots = page.locator('.team-panel [role=tablist] [role=tab]');
    assert.deepEqual(await names(page.locator('.team-panel .team-bot-copy strong')), ['Chief', 'Builder', 'Inbox']);
    assert.equal(await bots.nth(0).getAttribute('aria-selected'), 'true', "the chief's own chat is the default");
    assert.match(await bots.nth(0).getAttribute('aria-label'), new RegExp(word.chief));
    for (let index = 0; index < 3; index++) {
      const avatar = await bots.nth(index).locator('.team-bot-avatar').boundingBox();
      assert.equal(Math.round(avatar.width), 40); assert.equal(Math.round(avatar.height), 40);
    }
    const row = await page.locator('.team-row').boundingBox(), side = await panel.boundingBox(), chat = await page.locator('.control-chat').boundingBox();
    const room = await page.locator('.control-room').boundingBox();
    assert.ok(chat.width <= 760.5, 'the conversation keeps its max width');
    if (width > 720) {
      // Beside the conversation, on the start side.
      assert.equal(Math.round(side.width), width > 1100 ? 220 : 72);
      assert.ok(rtl ? side.x > chat.x + chat.width - 1 : side.x + side.width <= chat.x + 1, 'the panel is on the start side');
      assert.ok(side.y >= row.y + row.height - 1, 'the panel is under the chiefs row');
      assert.ok(Math.abs(side.y - chat.y) < 2, 'the panel starts level with the conversation');
      const free = rtl ? [room.x, side.x - 24] : [side.x + side.width + 24, room.x + room.width];
      assert.ok(Math.abs((chat.x + chat.width / 2) - (free[0] + free[1]) / 2) < 2, 'the conversation is centred in the remaining space');
      assert.equal(await page.locator('.team-bots').getAttribute('aria-orientation'), 'vertical');
      const first = await bots.nth(0).boundingBox(), second = await bots.nth(1).boundingBox();
      assert.ok(second.y > first.y + first.height - 1, 'the panel is a vertical list');
      if (width > 1100) {
        assert.ok(chat.width > 759, 'the conversation is 760 px wide');
        assert.equal((await page.locator('.team-panel-head strong').innerText()).trim(), 'Main');
        assert.equal((await bots.nth(0).locator('.channel-state').innerText()).trim().split(' · ').length, 2, 'name, one-word state');
        assert.match((await bots.nth(0).locator('.team-bot-preview').innerText()).trim(), /Hello there|Reply from Chief/);
        assert.ok((await bots.nth(1).locator('.team-bot-copy').boundingBox()).width > 80);
      } else {
        // A 72 px strip of avatars; the name and state come as a tooltip.
        assert.ok((await bots.nth(1).locator('.team-bot-copy').boundingBox()).width <= 1);
        await bots.nth(1).hover();
        const tip = page.getByRole('tooltip');
        await tip.waitFor();
        assert.match(await tip.innerText(), /Builder/);
        await page.mouse.move(5, 5);
        await bots.nth(1).focus();
        await page.getByRole('tooltip').waitFor();
        await page.keyboard.press('Escape');
      }
    } else {
      // No side panel on a phone: a second, smaller avatar row under the chiefs row.
      assert.ok(side.y >= row.y + row.height - 1, 'the bots row is under the chiefs row');
      assert.ok(side.y + side.height <= chat.y + 1, 'the bots row is above the conversation');
      assert.ok(Math.abs(side.width - width) < 1, 'the bots row spans the screen');
      assert.equal(await page.locator('.team-bots').getAttribute('aria-orientation'), 'horizontal');
      const first = await bots.nth(0).boundingBox(), second = await bots.nth(1).boundingBox();
      assert.ok(Math.abs(first.y - second.y) < 1, 'the bots are in one row');
      assert.ok(rtl ? second.x < first.x : second.x > first.x, 'the row follows the reading direction');
      for (let index = 0; index < 3; index++) {
        const box = await bots.nth(index).boundingBox();
        assert.ok(box.width >= 44 && box.height >= 44, 'bot targets are at least 44 px');
      }
      for (let index = 0; index < 3; index++) {
        const box = await chiefs.nth(index).boundingBox();
        assert.ok(box.width >= 44 && box.height >= 44, 'chief targets are at least 44 px');
      }
      for (const selector of ['.rail-add-team', '.team-options']) {
        const box = await page.locator(selector).boundingBox();
        assert.ok(box.width >= 44 && box.height >= 44, `${selector} is at least 44 px`);
      }
      // Both rows scroll sideways inside themselves; the page never does.
      for (const selector of ['.team-row', '.team-bots']) assert.equal(await page.locator(selector).evaluate(el => getComputedStyle(el).overflowX), 'auto');
      if (width === 320) assert.equal(await page.locator('.team-row').evaluate(el => el.scrollWidth > el.clientWidth), true, 'the chiefs row scrolls sideways at 320 px');
    }
    assert.equal(await noScroll(page), true, 'no horizontal page scroll');
    // Optional captures of the running build for a person to look at (TEAMS_SHOTS=<folder>).
    if (process.env.TEAMS_SHOTS) await page.screenshot({ path: `${process.env.TEAMS_SHOTS}/teams-${width}-${theme}-${language}.png` });

    // Keyboard: the chiefs row is a tablist; arrows mirror in Hebrew; focus is visible.
    await chiefs.nth(0).focus();
    await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
    assert.equal(await chiefs.nth(0).evaluate(el => el === document.activeElement && el.matches(':focus-visible')), true);
    assert.equal(await chiefs.nth(0).evaluate(el => getComputedStyle(el).outlineStyle + ' ' + getComputedStyle(el).outlineWidth), 'solid 2px', 'visible focus');
    assert.deepEqual(await chiefs.evaluateAll(nodes => nodes.map(node => node.tabIndex)), [0, -1, -1], 'one tab stop in the row');
    await page.keyboard.press(rtl ? 'ArrowLeft' : 'ArrowRight');
    await page.waitForURL(url => threadOf(url) === '4');
    await page.waitForFunction(() => document.querySelector('.team-panel')?.getAttribute('data-team') === '20');
    assert.equal(await chiefs.nth(1).getAttribute('aria-selected'), 'true');
    assert.deepEqual(await names(page.locator('.team-panel .team-bot-copy strong')), ['Insta', 'Editor']);
    assert.match(await bots.nth(1).getAttribute('aria-label'), new RegExp(word.waiting), 'the waiting bot says so');
    assert.equal(await bots.nth(1).locator('.team-dot').count(), 1);
    assert.equal(await bots.nth(0).locator('.team-dot').count(), 0);
    await chiefs.nth(1).focus();
    await page.keyboard.press('End');
    await page.waitForURL(url => threadOf(url) === '7');
    await page.waitForFunction(() => document.querySelector('.team-panel')?.getAttribute('data-team') === 'solo');
    assert.equal(await chiefs.nth(2).getAttribute('aria-selected'), 'true');
    assert.deepEqual(await names(page.locator('.team-panel .team-bot-copy strong')), ['Hermit', 'Loner'], 'Solo lists the bots in no team');
    assert.equal(await page.locator('.team-options').count(), 0, 'Solo is not a team to rename or delete');
    await chiefs.nth(2).focus();
    await page.keyboard.press('Home');
    await page.waitForURL(url => threadOf(url) === '1');
    await page.waitForFunction(() => document.querySelector('.team-panel')?.getAttribute('data-team') === '10');

    // Keyboard: the panel is a list too (down and up beside the conversation, sideways on a phone).
    await bots.nth(0).focus();
    assert.deepEqual(await bots.evaluateAll(nodes => nodes.map(node => node.tabIndex)), [0, -1, -1]);
    await page.keyboard.press(width > 720 ? 'ArrowDown' : rtl ? 'ArrowLeft' : 'ArrowRight');
    await page.waitForURL(url => threadOf(url) === '3');
    await page.waitForFunction(() => document.querySelector('.team-panel [data-bot="3"]')?.getAttribute('aria-selected') === 'true');
    assert.equal(await chiefs.nth(0).getAttribute('aria-selected'), 'true', 'a specialist keeps its team selected');
    assert.equal(await page.locator('.team-panel [data-bot="3"]').evaluate(el => getComputedStyle(el).outlineStyle), 'solid');
    await page.locator('.team-panel [data-bot="3"]').focus();
    await page.keyboard.press(width > 720 ? 'ArrowUp' : rtl ? 'ArrowRight' : 'ArrowLeft');
    await page.waitForURL(url => threadOf(url) === '1');
    if (width > 720) {
      // Left and right do nothing in the vertical list.
      await bots.nth(0).focus(); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowLeft');
      assert.equal(threadOf(page.url()), '1');
    }

    // Clicking: a bot opens its chat; a chief opens its own chat.
    await page.locator('.team-panel [data-bot="2"]').click();
    await page.waitForURL(url => threadOf(url) === '2');
    await chiefs.nth(1).click();
    await page.waitForURL(url => threadOf(url) === '4');
    await page.waitForFunction(() => document.querySelector('.team-panel [data-bot="4"]')?.getAttribute('aria-selected') === 'true');
    await chiefs.nth(2).click();
    await page.waitForFunction(() => document.querySelector('.team-panel')?.getAttribute('data-team') === 'solo');
    assert.equal(await noScroll(page), true);

    // Creating a team: name it, choose a bot that is in no team as its chief.
    await page.locator('.rail-add-team').click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    assert.deepEqual(await names(dialog.locator('.team-chief-select option')), ['Hermit', 'Loner'], 'only bots in no team can lead');
    await dialog.locator('.team-create-submit').click();
    assert.equal((await dialog.getByRole('alert').innerText()).trim(), word.nameEmpty);
    assert.equal(state.requests.length, 0, 'nothing is sent without a name');
    await dialog.locator('input[name=team-name]').fill('main');
    assert.equal((await dialog.getByRole('alert').innerText()).trim(), word.taken);
    await dialog.locator('input[name=team-name]').fill('  Research  ');
    await dialog.locator('.team-chief-select').selectOption({ label: 'Loner' });
    assert.equal(await noScroll(page), true);
    await page.keyboard.press('Enter');
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(state.requests, [{ method: 'POST', path: '/teams', body: { name: 'Research', lead_agent_id: 6 } }]);
    await page.waitForFunction(() => document.querySelectorAll('.team-row [role=tab]').length === 4);
    assert.deepEqual(await names(page.locator('.team-row .channel-team')), ['Main', 'Instagram', 'Research']);
    assert.deepEqual(await names(page.locator('.team-row [role=tab] strong')), ['Chief', 'Insta', 'Loner', word.solo]);
    await page.waitForFunction(() => document.querySelector('.team-row [data-team="32"]')?.getAttribute('aria-selected') === 'true');
    assert.deepEqual(await names(page.locator('.team-panel .team-bot-copy strong')), ['Loner']);

    // Renaming: a name is plain text wherever it shows. Deleting a team with bots is refused plainly.
    await page.locator('.team-options').click();
    await dialog.waitFor();
    assert.equal(await dialog.locator('.team-delete').isDisabled(), true);
    assert.ok((await dialog.locator('.team-options-body').innerText()).includes(word.blocked));
    await dialog.locator('input[name=team-name]').fill(MARKUP);
    await dialog.locator('.team-rename-save').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(state.requests.at(-1), { method: 'PATCH', path: '/teams/32', body: { name: MARKUP } });
    await page.waitForFunction(text => [...document.querySelectorAll('.team-row .channel-team')].some(node => node.textContent === text), MARKUP);
    assert.equal(await page.locator('.team-row img, .team-panel img').count(), 0);
    assert.equal(await page.evaluate(() => window.__pwned), undefined);
    assert.equal(await noScroll(page), true);
    assert.deepEqual(errors, []);
    checks++; console.log(`PASS Teams ${width}px ${theme} ${language}`);
    await context.close();
  }

  // An owner with one team and no other bots sees the same structure.
  for (const width of [1440, 390]) {
    const { context, page, errors } = await open(width, 'light', 'en', world(true));
    assert.deepEqual(await names(page.locator('.team-row [role=tab] strong')), ['Chief']);
    assert.deepEqual(await names(page.locator('.team-row .channel-team')), ['Main']);
    assert.equal(await page.locator('.team-row .team-dot').count(), 0);
    assert.deepEqual(await names(page.locator('.team-panel .team-bot-copy strong')), ['Chief', 'Builder', 'Inbox']);
    assert.equal(await page.locator('.team-row [data-team="solo"]').count(), 0, 'no Solo without bots outside a team');
    assert.equal(await noScroll(page), true);
    assert.deepEqual(errors, []);
    checks++; console.log(`PASS Teams one team ${width}px`);
    await context.close();
  }

  // The other way to make a team: name it, then create its chief through the usual bot form.
  {
    const state = world(false), { context, page, errors } = await open(1440, 'light', 'en', state);
    await page.locator('.rail-add-team').click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('input[name=team-name]').fill('Podcast');
    await dialog.getByRole('radio', { name: 'A new bot', exact: true }).check();
    assert.equal((await dialog.locator('.team-create-submit').innerText()).trim(), 'Continue to the bot');
    await dialog.locator('.team-create-submit').click();
    await page.getByRole('button', { name: 'Fill in a form', exact: true }).click();
    assert.deepEqual(state.requests, [], 'no team exists before its chief does');
    await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Host');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.team-row [data-team="32"]')?.getAttribute('aria-selected') === 'true');
    assert.deepEqual(state.requests, [{ method: 'POST', path: '/agents', body: { name: 'Host', make_lead: false } }, { method: 'POST', path: '/teams', body: { name: 'Podcast', lead_agent_id: 8 } }]);
    assert.deepEqual(await names(page.locator('.team-row .channel-team')), ['Main', 'Instagram', 'Podcast']);
    assert.deepEqual(await names(page.locator('.team-panel .team-bot-copy strong')), ['Host']);
    assert.deepEqual(errors, []);
    checks++; console.log('PASS Teams new team with a new bot as chief');
    await context.close();
  }

  // An older server without the teams overview: the one team the older route describes still shows.
  {
    const state = world(false), { context, page, errors } = await open(1440, 'light', 'en', state);
    await page.route('**/api/v1/teams', route => route.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Not Found"}' }));
    await page.goto(`${origin}/chat?thread=1`);
    await page.locator('.team-panel [role=tab]').first().waitFor();
    assert.deepEqual(await names(page.locator('.team-row [role=tab] strong')), ['Chief', 'Solo']);
    assert.deepEqual(await names(page.locator('.team-panel .team-bot-copy strong')), ['Chief', 'Builder', 'Inbox']);
    assert.deepEqual(errors, []);
    checks++; console.log('PASS Teams older server');
    await context.close();
  }
  console.log(`${checks} Teams browser cases passed`);
} finally { await browser.close(); }
