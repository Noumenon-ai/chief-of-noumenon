// The phone's compact layout (slimming pass of 2026-12-02) against isolated fixtures; no live providers.
// At 360x640 and 320x568, English and Hebrew: a 44 px top bar, a one-line conversation header with the
// Computer control as an icon, 15 px messages, three ideas before "More ideas", and a one-row message box
// whose other tools open from "+". At 1280 px the message box keeps its tools inline, as before.
import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright/index.mjs';
const origin = process.env.PHONE_COMPACT_URL || 'http://127.0.0.1:3935';
const shots = process.env.PHONE_COMPACT_SHOTS;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--disable-background-networking'] });
const stamp = '2026-12-01T12:00:00Z';
const WORDS = {
  en: { more: 'More tools', moreActive: 'More tools (one is in use)', moreIdeas: 'More ideas', ideas: 'Ideas', computer: 'Computer', job: 'Job', app: 'Choose an app', attach: 'Attach files',
    audio: 'Audio or podcast link (25 MB, 20 minutes)', skills: 'Pick skills', voiceChat: 'Start voice chat', language: 'Voice language', message: 'Message' },
  he: { more: 'כלים נוספים', moreActive: 'כלים נוספים (אחד בשימוש)', moreIdeas: 'עוד רעיונות', ideas: 'רעיונות', computer: 'מחשב', job: 'משימה', app: 'בחירת אפליקציה', attach: 'צירוף קובץ',
    audio: 'קישור לשמע או לפודקאסט (25 MB, 20 דקות)', skills: 'בחירת מיומנויות', voiceChat: 'התחלת שיחה קולית', language: 'שפת ההקלטה', message: 'הודעה' },
};
let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const equal = (actual, expected, message) => { assert.equal(actual, expected, message); checks++; };

async function open(width, height, language, path) {
  const phone = width < 721;
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block', hasTouch: phone, isMobile: phone });
  await context.addInitScript(language => { localStorage.setItem('od-theme', 'light'); localStorage.setItem('od-language', language); }, language);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const bots = ['Chief', 'Inbox', 'Builder', 'Local', 'Research', 'Calendar'].map((name, i) => ({ id: i + 1, name, provider: 'claude', model: null, archived_at: null, pinned: true, approval_mode: 'ask', memory_enabled: false, workspace_path: '/workspace', instructions: '' }));
  // Calendar (bot 6) has no conversation yet: opening it shows the greeting and the ideas.
  const threads = bots.slice(0, 5).map(bot => ({ id: bot.id, agent_id: bot.id, title: `Chat with ${bot.name}`, provider: 'claude', model: null, session_state: 'active', last_seq: 4, archived_at: null, created_at: stamp, updated_at: stamp, active_turn_id: 1, turns: [{ id: 1, status: 'running', prompt_text: 'Review the issue' }], computer: null }));
  const event = (seq, type, data) => ({ seq, thread_id: 1, turn_id: 1, type, data, ts: stamp });
  const events = [event(1, 'turn.started', { prompt_text: 'Review the issue' }), event(2, 'assistant.message', { text: 'The issue is ready. הפרטים מוכנים.' }), ...['oldest', 'newest'].map((id, i) => event(i + 3, 'approval.requested', { approval_id: id, tool: 'mcp__composio__apps_run', kind: 'other', summary: id, input: { Repository: 'owner/project', Title: id } }))];
  const jobs = [{ id: 1, thread_id: 1, agent_id: 1, goal: 'Review changes', status: 'running', workspace: '/workspace', plan: null, summary: null, outcome: null, error: null, skipped: 0, changed: 0, can_review: true, checkpoint_at: null, checkpoint_deleted_at: null, created_at: stamp, finished_at: null }];
  const skills = [{ name: 'summarize', description: 'Summarize a document', enabled: true, source: 'user' }];
  await page.route('**/*', async route => {
    const url = new URL(route.request().url()), path = url.pathname.replace(/^\/api\/v1/, '');
    if (url.origin === origin && !url.pathname.startsWith('/api/v1/')) return route.continue();
    if (!url.pathname.startsWith('/api/v1/')) return route.abort();
    let body = {};
    if (path.endsWith('/events/stream')) return route.fulfill({ contentType: 'text/event-stream', body: events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') });
    else if (path.endsWith('/events')) body = { events, has_more: false };
    else if (path === '/auth/status') body = { configured: true, owner_configured: true, signed_in: true, desktop: false };
    else if (path === '/auth/session') body = { kind: 'browser', scopes: ['admin', 'chat'], csrf_token: 'fixture-only' };
    else if (path.startsWith('/onboarding')) body = { status: 'configured', version: 1, existing_agents: true };
    else if (path === '/agents') body = bots;
    else if (/^\/agents\/\d+$/.test(path)) body = bots[Number(path.split('/').at(-1)) - 1];
    else if (path === '/threads') body = threads;
    else if (/^\/threads\/\d+$/.test(path)) body = threads[Number(path.split('/').at(-1)) - 1];
    else if (path === '/engines') body = [{ id: 'claude', label: 'Claude', available: true, installed: true, models: [], capabilities: { tools: true, approvals: true, computers: true, plan: true } }];
    else if (path === '/local/status') body = { available: true, enabled: true, tools_enabled: true, voice: { languages: ['he', 'en'], default: 'auto', browser_speech: true } };
    else if (path === '/local/sandbox') body = { protected: true };
    else if (path === '/team') body = { enabled: true, team: { id: 1, lead_agent_id: 1 }, agents: bots, members: [], jobs: [], lead_ready: { ok: true } };
    else if (path === '/teams') body = { enabled: true, limits: { max_teams: 12 }, teams: [
      { id: 1, name: 'Main', lead_agent_id: 1, position: 0, agent_ids: [1, 2, 3], waiting: 0, waiting_agent_ids: [] },
      { id: 2, name: 'Field', lead_agent_id: 4, position: 1, agent_ids: [4, 5, 6], waiting: 0, waiting_agent_ids: [] }], solo_agent_ids: [], solo_waiting: 0, solo_waiting_agent_ids: [] };
    else if (path === '/jobs') body = jobs;
    else if (path === '/attention/away') body = { items: [], total: 0, more: 0 };
    else if (path === '/notifications/unread-count') body = { unread: 0 };
    else if (path === '/notifications/preferences') body = { desktop_enabled: false };
    else if (path === '/integrations/connector') body = { providers: [], connections: [], oauth: [] };
    else if (path === '/computers/health') body = { available: false, error: 'Computer unavailable in fixture.' };
    else if (path.endsWith('/computer')) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    else if (path.endsWith('/skills')) body = skills;
    else if (/\/(rooms|approvals|computers|notifications|accounts|devices|roles|activity|catalog\/starters)$/.test(path)) body = [];
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto(`${origin}${path}`);
  return { context, page, errors };
}

const box = (page, selector) => page.locator(selector).first().boundingBox();
const noSideScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

// The top bar and the conversation header: their heights, and every header control on one line.
async function top(page, width, word, label) {
  const brand = await box(page, '.brand-bar'), head = await box(page, '.control-chat > header.chat-heading');
  ok(brand.height >= 44 && brand.height <= 48, `${label}: the top bar is ${brand.height} px, at most 48`);
  ok(head.height >= 44 && head.height <= 52, `${label}: the conversation header is ${head.height} px, at most 52`);
  ok(Math.abs(head.y - (brand.y + brand.height)) < 1, `${label}: the header is right under the top bar`);
  equal(await page.locator('.brand-bar > a').evaluate(el => getComputedStyle(el).fontSize), '16px', `${label}: the wordmark is 16 px`);
  const menu = await box(page, '.brand-menu');
  ok(menu.width >= 44 && menu.height >= 44, `${label}: the menu button keeps a 44 px target`);
  equal(await page.locator('.brand-menu').evaluate(el => { const shape = getComputedStyle(el, '::before'); return `${shape.width} ${shape.height}`; }), '36px 36px', `${label}: the menu button looks 36 px`);
  const controls = await page.locator('.chat-heading').locator('button:visible, a:visible').all();
  ok(controls.length >= 3, `${label}: the header has its controls`);
  for (const control of controls) {
    const place = await control.boundingBox();
    ok(place.y >= head.y - 0.5 && place.y + place.height <= head.y + head.height + 0.5 && place.x >= -0.5 && place.x + place.width <= width + 0.5, `${label}: a header control is inside the one line`);
    ok(place.width >= 44 && place.height >= 44, `${label}: a header control is at least 44 px`);
  }
  equal(await page.locator('.chat-heading h1').evaluate(el => getComputedStyle(el).fontSize), '16px', `${label}: the bot name is 16 px`);
  const face = await box(page, '.bot-switcher > span');
  equal(Math.round(face.width), 32, `${label}: the avatar is 32 px`);
  // Computer: the monitor alone, with its name kept for a screen reader.
  const computer = page.locator('.chat-heading').getByRole('button', { name: word.computer, exact: true });
  equal(await computer.count(), 1, `${label}: Computer keeps its accessible name`);
  ok(await computer.locator('svg').isVisible(), `${label}: Computer shows its icon`);
  const text = await computer.locator('span').boundingBox();
  ok(text.width <= 1 && text.height <= 1, `${label}: the word Computer is not drawn`);
  equal(Math.round((await computer.boundingBox()).width), 44, `${label}: Computer is a 44 px target`);
  return { brand: brand.height, head: head.height };
}

try {
  for (const [width, height] of [[360, 640], [320, 568]]) for (const language of ['en', 'he']) {
    const word = WORDS[language], rtl = language === 'he', label = `${width}x${height} ${language}`;
    const shot = async (page, name) => { if (shots && width === 360) await page.screenshot({ path: `${shots}/phone-compact-${width}-${language}-${name}.png` }); };

    // An empty conversation: the greeting, three ideas, the one-row message box and its "+" sheet.
    {
      const { context, page, errors } = await open(width, height, language, '/chat?agent=6');
      await page.locator('.chat-starters button').first().waitFor().catch(async error => { console.error(await page.locator('body').innerText(), errors); throw error; });
      await page.locator('.composer-more').waitFor();
      await page.evaluate(() => document.fonts.ready);
      equal(await page.locator('html').getAttribute('dir'), rtl ? 'rtl' : 'ltr');
      const sizes = await top(page, width, word, label);

      // The greeting is smaller, and only three ideas show before "More ideas".
      const face = await box(page, '.chat-empty > span');
      equal(Math.round(face.width), 40, `${label}: the greeting avatar is 40 px`);
      equal(await page.locator('.chat-empty > p.text-lg').evaluate(el => getComputedStyle(el).fontSize), '18px', `${label}: the greeting is 18 px`);
      const chips = page.locator('.chat-starters button');
      equal(await chips.count(), 3, `${label}: three ideas at first`);
      for (const chip of await chips.all()) {
        const place = await chip.boundingBox();
        ok(place.height >= 44 && place.height <= 64, `${label}: an idea is a short row with a 44 px target (${place.height})`);
        equal(await chip.evaluate(el => getComputedStyle(el).fontSize), '14px', `${label}: an idea is 14 px text`);
      }
      const moreIdeas = page.getByRole('button', { name: word.moreIdeas, exact: true });
      ok((await moreIdeas.boundingBox()).height >= 44, `${label}: More ideas is a 44 px target`);

      // The message box: one row, at most 68 px, in reading order "+", the text, the microphone, Send.
      const composer = await box(page, '.chat-composer');
      ok(composer.height <= 68, `${label}: the message box is ${composer.height} px, at most 68`);
      ok(Math.abs(composer.y + composer.height - height) < 1, `${label}: the message box is at the bottom`);
      const plus = page.locator('.composer-more'), field = page.locator('.chat-composer textarea'), mic = page.locator('.voice-recorder button'), send = page.locator('.composer-send');
      const row = [await plus.boundingBox(), await field.boundingBox(), await mic.boundingBox(), await send.boundingBox()];
      for (const [index, place] of row.entries()) {
        ok(place.y >= composer.y && place.y + place.height <= composer.y + composer.height, `${label}: part ${index} of the row is inside the message box`);
        if (index !== 1) ok(place.width >= 44 && place.height >= 44, `${label}: part ${index} of the row is a 44 px target`);
        if (index > 0) ok(rtl ? place.x + place.width <= row[index - 1].x + 0.5 : place.x >= row[index - 1].x + row[index - 1].width - 0.5, `${label}: the row reads "+", text, microphone, Send`);
      }
      ok(row[1].width >= 120, `${label}: the text field keeps room (${row[1].width})`);
      equal(await field.getAttribute('placeholder'), word.message, `${label}: a short placeholder`);
      equal(await page.locator('.chat-composer').locator('.app-mention, .voice-chat-start, select').count(), 0, `${label}: no second row of tools`);
      equal(await plus.getAttribute('aria-label'), word.more);
      equal(await plus.getAttribute('aria-haspopup'), 'dialog');
      equal(await plus.getAttribute('aria-expanded'), 'false');
      equal(await page.locator('.composer-more-dot').count(), 0, `${label}: no mark while nothing is on`);
      equal(await noSideScroll(page), true, `${label}: no sideways scroll`);
      await shot(page, 'empty');

      // The field still grows with its text, and the buttons stay on its last line.
      await field.fill('one\ntwo\nthree');
      await page.waitForFunction(() => document.querySelector('.chat-composer textarea').getBoundingClientRect().height > 60);
      const grown = await box(page, '.chat-composer'), sendGrown = await send.boundingBox(), fieldGrown = await field.boundingBox();
      ok(grown.height > composer.height + 30, `${label}: the message box grows with its text`);
      ok(Math.abs(sendGrown.y + sendGrown.height - (fieldGrown.y + fieldGrown.height)) < 2, `${label}: Send stays at the last line`);
      await field.fill('');
      await page.waitForFunction(limit => document.querySelector('.chat-composer').getBoundingClientRect().height <= limit, 68);

      // "+" by keyboard: the sheet opens, holds the tools that are inline on a wide screen, and Escape
      // closes it with focus back on "+".
      const sheet = page.getByRole('dialog', { name: word.more, exact: true });
      const plusFocused = () => page.waitForFunction(() => document.activeElement?.classList.contains('composer-more'));
      await plus.focus();
      await page.keyboard.press('Enter');
      await sheet.waitFor();
      equal(await plus.getAttribute('aria-expanded'), 'true');
      const names = [word.job, word.app, word.attach, word.audio, word.skills, word.voiceChat];
      for (const name of names) {
        const item = sheet.getByRole('button', { name, exact: true });
        equal(await item.count(), 1, `${label}: the sheet has "${name}"`);
        const place = await item.boundingBox();
        ok(place.height >= 44 && place.x >= 0 && place.x + place.width <= width, `${label}: "${name}" is a whole 44 px row`);
        equal(await item.isEnabled(), true, `${label}: "${name}" can be pressed`);
      }
      const choice = sheet.getByRole('combobox', { name: word.language, exact: true });
      await choice.waitFor();
      ok((await choice.boundingBox()).height >= 44, `${label}: the voice language is a 44 px field`);
      equal(await sheet.getByTestId('voice-chat-start').count(), 1);
      const place = await sheet.boundingBox();
      ok(Math.abs(place.x) < 1 && Math.abs(place.width - width) < 1 && Math.abs(place.y + place.height - height) < 1, `${label}: the sheet sits on the bottom edge`);
      ok(place.y > 0, `${label}: the sheet leaves the top of the chat visible`);
      const title = sheet.getByRole('heading', { name: word.more, exact: true });
      equal(await title.evaluate(el => getComputedStyle(el).fontSize), '15px', `${label}: a sheet title is 15 px`);
      equal(await sheet.locator('.composer-sheet').evaluate(el => getComputedStyle(el).direction), rtl ? 'rtl' : 'ltr', `${label}: the sheet follows the language direction`);
      const icon = await sheet.locator('.composer-sheet-action svg').first().boundingBox(), text = await sheet.locator('.composer-sheet-action span').first().boundingBox();
      ok(rtl ? icon.x > text.x : icon.x < text.x, `${label}: icon first in reading order`);
      // Tab stays inside the sheet and reaches its rows.
      const reached = new Set();
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press('Tab');
        reached.add(await page.evaluate(() => { const el = document.activeElement; return el?.closest('[role=dialog]') ? (el.textContent.trim() || el.getAttribute('aria-label')) : 'OUTSIDE'; }));
      }
      ok(!reached.has('OUTSIDE'), `${label}: Tab stays inside the sheet`);
      for (const name of [names[0], word.app, word.skills]) ok(reached.has(name), `${label}: Tab reaches "${name}"`);
      equal(await noSideScroll(page), true);
      await shot(page, 'menu');
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'hidden' });
      await plusFocused();
      equal(await plus.getAttribute('aria-expanded'), 'false');

      // A tap outside closes it too, and focus returns to "+".
      await plus.tap();
      await sheet.waitFor();
      await page.touchscreen.tap(width / 2, 10);
      await sheet.waitFor({ state: 'hidden' });
      await plusFocused();
      checks += 2;

      // Skills from the sheet: the picker opens above the row, and "+" says a tool is on.
      await plus.tap();
      await sheet.getByRole('button', { name: word.skills, exact: true }).tap();
      await sheet.waitFor({ state: 'hidden' });
      await plusFocused();
      const picker = page.locator('.chat-composer').getByRole('group', { name: word.skills, exact: true });
      await picker.waitFor();
      equal(await page.locator('.composer-more-dot').count(), 1, `${label}: "+" marks an open tool`);
      equal(await plus.getAttribute('aria-label'), word.moreActive, `${label}: and says it`);
      await picker.getByRole('checkbox').check();
      await plus.tap();
      equal(await sheet.getByRole('button', { name: new RegExp(`^${word.skills}`) }).getAttribute('aria-pressed'), 'true', `${label}: the sheet shows the tool as on`);
      equal((await sheet.locator('.composer-sheet-count').innerText()).trim(), '1', `${label}: with the number of chosen skills`);
      await sheet.getByRole('button', { name: new RegExp(`^${word.skills}`) }).tap();
      await picker.waitFor({ state: 'hidden' });
      equal(await page.locator('.composer-more-dot').count(), 1, `${label}: a chosen skill keeps the mark with the picker closed`);
      await page.locator('.chat-composer').getByRole('list').getByRole('button').tap();
      await page.locator('.composer-more-dot').waitFor({ state: 'detached' });
      equal(await plus.getAttribute('aria-label'), word.more);

      // The app picker from the sheet opens above the row and leaves the text alone.
      await plus.tap();
      await sheet.getByRole('button', { name: word.app, exact: true }).tap();
      await page.locator('.app-picker').waitFor();
      await plusFocused();
      const popup = await box(page, '.app-picker'), micNow = await mic.boundingBox();
      ok(popup.y + popup.height <= micNow.y + 1, `${label}: the app picker sits above the row`);
      equal(await page.locator('.composer-more-dot').count(), 1);
      await page.locator('.app-picker button').first().tap();
      await page.locator('.app-picker').waitFor({ state: 'hidden' });
      equal(await page.locator('.composer-more-dot').count(), 0);

      // More ideas: the rest appear and focus moves to the first of them.
      await moreIdeas.tap();
      const shelf = page.getByRole('region', { name: word.ideas, exact: true });
      await shelf.waitFor();
      equal(await shelf.getByRole('button').count(), 8, `${label}: the other ideas appear`);
      equal(await chips.count(), 11);
      equal(await moreIdeas.count(), 0, `${label}: the button is gone once the ideas are out`);
      equal(await shelf.getByRole('button').first().evaluate(el => el === document.activeElement), true, `${label}: focus moves to the first new idea`);
      const idea = await shelf.getByRole('button').nth(2).innerText();
      await shelf.getByRole('button').nth(2).tap();
      equal(await field.inputValue(), idea, `${label}: an idea still fills the message box`);
      equal(await noSideScroll(page), true);
      assert.deepEqual(await top(page, width, word, label), sizes, 'the top does not change');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // A conversation with messages, a job and two approvals.
    {
      const { context, page, errors } = await open(width, height, language, '/chat?thread=1');
      await page.locator('.approval-waiting').first().waitFor().catch(async error => { console.error(await page.locator('body').innerText(), errors); throw error; });
      await page.locator('.jobs-toggle').waitFor();
      await page.evaluate(() => document.fonts.ready);
      await top(page, width, word, label);
      for (const selector of ['p.message-bubble', '.bot-bubble']) equal(await page.locator(selector).first().evaluate(el => getComputedStyle(el).fontSize), '15px', `${label}: ${selector} is 15 px`);
      const mine = await box(page, 'p.message-bubble'), reply = await box(page, '.bot-bubble');
      ok(mine.height <= 40, `${label}: a one-line message is a short bubble (${mine.height})`);
      ok(rtl ? mine.x < reply.x : mine.x > reply.x, `${label}: the sides mirror`);
      // The jobs pill stays readable: whole, on one line, at least 12 px.
      const pill = page.locator('.jobs-toggle');
      ok(parseFloat(await pill.evaluate(el => getComputedStyle(el).fontSize)) >= 12, `${label}: the jobs pill is at least 12 px text`);
      equal(await pill.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().height <= 44.5), true, `${label}: the jobs pill shows its whole label on one line`);
      ok(parseFloat(await page.locator('.chat-heading h1').evaluate(el => String(el.getBoundingClientRect().width))) >= 30, `${label}: the bot name keeps some room beside the pill`);
      // Approvals: a smaller title, the answer buttons still tall.
      equal(await page.locator('.approval-waiting h3').first().evaluate(el => getComputedStyle(el).fontSize), '18px', `${label}: an approval title is 18 px`);
      const dock = await box(page, '.approval-dock'), composer = await box(page, '.chat-composer');
      ok(Math.abs(dock.y + dock.height - composer.y) < 2, `${label}: the approval sheet touches the message box`);
      ok(Math.abs(composer.y + composer.height - height) < 1, `${label}: the message box is at the bottom`);
      for (const selector of ['.approval-allow', '.approval-deny']) {
        await page.locator(selector).first().scrollIntoViewIfNeeded();
        const button = await box(page, selector);
        ok(button.height >= 44 && button.x >= 0 && button.x + button.width <= width, `${label}: ${selector} is whole and at least 44 px`);
      }
      // The one row holds while an answer is being written: "+", the text, the microphone, then Send or Stop.
      const plus = await box(page, '.composer-more'), mic = await box(page, '.voice-recorder button'), last = await page.locator('.composer-actions button').last().boundingBox();
      ok(Math.abs(plus.y + plus.height - (mic.y + mic.height)) < 2 && Math.abs(mic.y + mic.height - (last.y + last.height)) < 2, `${label}: one row while a turn runs`);
      ok(last.width >= 44 && last.height >= 44, `${label}: the last button is a 44 px target`);
      // The Bots sheet: tighter rows, still at least 44 px.
      await page.locator('.chat-heading .bot-switcher-button').tap();
      await page.locator('.bot-sheet').waitFor();
      for (const row of await page.locator('.bot-sheet-bot, .bot-sheet-action').all()) {
        const place = await row.boundingBox();
        ok(place.height >= 44 && place.height <= 62, `${label}: a Bots sheet row is between 44 and 62 px (${place.height})`);
      }
      await page.keyboard.press('Escape');
      await page.locator('.bot-sheet').waitFor({ state: 'hidden' });
      equal(await noSideScroll(page), true, `${label}: no sideways scroll`);
      await shot(page, 'chat');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }
    console.log(`PASS phone compact ${label}`);
  }

  // A wide screen is as it was: the tools inline under the text, the larger type, every idea out.
  for (const language of ['en', 'he']) {
    const word = WORDS[language], label = `1280 ${language}`;
    {
      const { context, page, errors } = await open(1280, 800, language, '/chat?agent=6');
      await page.locator('.chat-starters button').first().waitFor();
      await page.getByRole('region', { name: word.ideas, exact: true }).waitFor();
      equal(await page.locator('.composer-more, .composer-row, .chat-more-ideas').count(), 0, `${label}: no "+", no one-row layout, no More ideas`);
      equal(await page.locator('.chat-starters button').count(), 11, `${label}: every idea is out`);
      const composer = page.locator('.chat-composer'), field = await box(page, '.chat-composer textarea');
      for (const control of [composer.getByRole('button', { name: word.job, exact: true }), composer.locator('.app-mention'), composer.getByRole('button', { name: word.attach, exact: true }),
        composer.getByRole('button', { name: word.skills, exact: true }), composer.getByTestId('voice-chat-start')]) {
        equal(await control.count(), 1);
        const place = await control.boundingBox();
        ok(place !== null && place.y >= field.y + field.height - 1, `${label}: a tool is inline, under the text`);
      }
      equal(await composer.getByRole('combobox', { name: word.language, exact: true }).count(), 1, `${label}: the voice language is in the message box`);
      equal(await page.locator('.voice-recorder').evaluate(el => getComputedStyle(el).position), 'absolute');
      ok((await box(page, '.chat-composer')).height >= 100, `${label}: the message box keeps its two rows`);
      equal((await box(page, '.brand-bar')).height, 66, `${label}: the top bar is 66 px`);
      equal(await page.locator('.brand-bar > a').evaluate(el => getComputedStyle(el).fontSize), '21px');
      equal(await page.locator('.brand-menu').evaluate(el => `${getComputedStyle(el).width} ${getComputedStyle(el, '::before').content}`), '46px none', `${label}: the menu button is unchanged`);
      equal(await page.locator('.chat-empty > span').evaluate(el => getComputedStyle(el).width), '44px');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }
    {
      const { context, page, errors } = await open(1280, 800, language, '/chat?thread=1');
      await page.locator('.approval-waiting').first().waitFor();
      equal(await page.locator('p.message-bubble').evaluate(el => getComputedStyle(el).fontSize), '17px', `${label}: messages are 17 px`);
      equal(await page.locator('.approval-waiting h3').first().evaluate(el => getComputedStyle(el).fontSize), '26px', `${label}: approval titles are 26 px`);
      ok((await box(page, '.control-chat > header.chat-heading')).height >= 66, `${label}: the conversation header keeps its height`);
      equal(await page.locator('.chat-heading h1').evaluate(el => getComputedStyle(el).fontSize), '20px');
      const computer = page.locator('.computer-toggle-icon');
      equal((await computer.innerText()).trim(), word.computer, `${label}: Computer shows its word`);
      ok((await computer.locator('span').boundingBox()).width > 20, `${label}: the word is drawn`);
      equal(await page.locator('.composer-more').count(), 0);
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }
    console.log(`PASS wide screen ${label}`);
  }
  console.log(`phone compact browser test passed (${checks} checks)`);
} finally { await browser.close(); }
