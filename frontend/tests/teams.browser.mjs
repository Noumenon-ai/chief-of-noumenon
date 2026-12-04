// Several teams, each with its own chief: the chiefs row, the team panel, the
// strip and, on a phone, the header's bot switcher with its Bots sheet (no avatar
// rows there), against isolated fixtures; no live providers.
import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright/index.mjs';
const origin = process.env.TEAMS_URL || process.env.MESSENGER_URL || 'http://127.0.0.1:3935';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--disable-background-networking'] });
const stamp = '2026-12-01T12:00:00Z';
const MARKUP = '<img src=x onerror="window.__pwned=1">';
const words = {
  en: { solo: 'Solo', newTeam: 'New team', chief: 'Chief', waiting: 'Waiting', bots: 'Bots', current: (name, team) => `Switch bot. Current: ${name}, ${team === 'Solo' ? team : `Team: ${team}`}`, othersWaiting: 'Another bot has something waiting for you', soloHint: 'Bots in no team', addBot: 'Add bot', close: 'Close', cancel: 'Cancel', starter: 'Add the starter team', nameEmpty: 'Give the team a name.', blocked: 'Move or remove this team\'s bots first. A team with bots or running work cannot be deleted.', taken: 'A team already uses that name.' },
  he: { solo: 'עצמאיים', newTeam: 'צוות חדש', chief: 'ראש צוות', waiting: 'ממתין', bots: 'בוטים', current: (name, team) => `החלפת בוט. נוכחי: ${name}, ${team === 'עצמאיים' ? team : `צוות: ${team}`}`, othersWaiting: 'בוט אחר ממתין לך', soloHint: 'בוטים שאינם בצוות', addBot: 'הוספת בוט', close: 'סגירה', cancel: 'ביטול', starter: 'הוספת צוות ההתחלה', nameEmpty: 'תנו שם לצוות.', blocked: 'קודם העבירו או הסירו את הבוטים של הצוות. אי אפשר למחוק צוות שיש בו בוטים או עבודה פעילה.', taken: 'כבר יש צוות בשם הזה.' },
};
let checks = 0;

// The Social team template as GET /teams/templates lists it (backend/app/team/templates.py), in both languages.
const SOCIAL = {
  en: { name: 'Social team', description: 'A chief and four bots that plan, write, prepare and publish your posts. Nothing is published without your approval.',
    bots: [['chief', 'Social chief', 'Takes your goal for the week, splits the work, keeps one content calendar and brings everything to you for approval.'],
      ['writer', 'Writer', 'Drafts posts and captions for each network in your voice, from the material you give.'],
      ['visuals', 'Visuals', 'Prepares image and short-video briefs and, where this server has the tools, the assets. Says what it could not make.'],
      ['publisher', 'Publisher', 'Publishes only posts you approved, only through apps you connected, and asks you before every publish.'],
      ['analyst', 'Analyst', 'Reads results you provide or that a connected app shows, and reports what worked in plain language.']],
    will_not: ['Follow or unfollow accounts automatically.', "Comment on, like or react to other people's posts automatically.", 'Pretend to be a human or create fake engagement.',
      'Use several accounts or a disguised account.', 'Collect data from behind a login.', "Get around a network's rules, limits or checks.", 'Publish anything you did not approve.'],
    starter: 'My goal for this week is: ... Plan the posts and show me the calendar before anyone writes.',
    ui: { start: 'Start from a template', loading: 'Loading the templates…', loadError: 'The templates could not be loaded.', retry: 'Try again', count: '5 bots', bots: 'The bots in this team',
      willNot: 'What this team will not do', create: 'Create team', working: 'Creating…', back: 'Back', taken: 'A team already uses that name.',
      limitBots: 'This team needs 5 bots and you can have at most 24. Archive bots you no longer use, then try again.', failed: 'The team could not be created, and nothing was created. Try again.',
      done: name => `Team ${name} created with 5 bots.`, chief: 'Chief' } },
  he: { name: 'צוות רשתות חברתיות', description: 'ראש צוות וארבעה בוטים שמתכננים, כותבים, מכינים ומפרסמים את הפוסטים שלך. שום דבר לא מתפרסם בלי אישור שלך.',
    bots: [['chief', 'ראש צוות הרשתות', 'מקבל את המטרה שלך לשבוע, מחלק את העבודה, מנהל לוח תוכן אחד ומביא הכול לאישור שלך.'],
      ['writer', 'כותב התוכן', 'מנסח פוסטים וכיתובים לכל רשת בקול שלך, מתוך החומר שנתת.'],
      ['visuals', 'ויזואל', 'מכין בריפים לתמונות ולסרטונים קצרים, ואת הקבצים עצמם כשיש לשרת כלים לכך. אומר מה לא הצליח להכין.'],
      ['publisher', 'מפרסם', 'מפרסם רק פוסטים שאישרת, רק דרך אפליקציות שחיברת, ושואל אותך לפני כל פרסום.'],
      ['analyst', 'אנליסט', 'קורא תוצאות שנתת או שאפליקציה מחוברת מציגה, ומדווח בשפה פשוטה מה עבד.']],
    will_not: ['לעקוב או להסיר עוקבים באופן אוטומטי.', 'להגיב, לסמן לייק או להגיב ברגשון על פוסטים של אחרים באופן אוטומטי.', 'להתחזות לאדם או ליצור מעורבות מזויפת.',
      'להשתמש בכמה חשבונות או בחשבון מוסווה.', 'לאסוף מידע שנמצא מאחורי התחברות.', 'לעקוף כללים, מגבלות או בדיקות של רשת חברתית.', 'לפרסם דבר שלא אישרת.'],
    starter: 'המטרה שלי לשבוע הזה: ... תכנן את הפוסטים והראה לי את לוח התוכן לפני שמתחילים לכתוב.',
    ui: { start: 'התחלה מתבנית', loading: 'טוען את התבניות…', loadError: 'לא ניתן היה לטעון את התבניות.', retry: 'לנסות שוב', count: '5 בוטים', bots: 'הבוטים בצוות הזה',
      willNot: 'מה הצוות הזה לא יעשה', create: 'יצירת צוות', working: 'יוצר…', back: 'חזרה', taken: 'כבר יש צוות בשם הזה.',
      limitBots: 'הצוות הזה צריך 5 בוטים ואפשר להחזיק עד 24. העבירו לארכיון בוטים שאינם בשימוש ונסו שוב.', failed: 'לא ניתן היה ליצור את הצוות, ושום דבר לא נוצר. נסו שוב.',
      done: name => `הצוות ${name} נוצר עם 5 בוטים.`, chief: 'ראש צוות' } },
};
function socialTemplate(language) {
  const text = SOCIAL[language === 'he' ? 'he' : 'en'];
  return { id: 'social-team', name: text.name, description: text.description, will_not: text.will_not,
    bots: text.bots.map(([key, name, summary], i) => ({ key, lead: i === 0, name, title: name, summary, approval_mode: 'ask', starter_prompts: i === 0 ? [text.starter] : ['...'] })) };
}
const gate = () => { let release; const wait = new Promise(done => { release = done; }); return { wait, release }; };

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

// `state.threadless` lists bots with no conversation yet, `state.thread(id)` adds fields to a bot's
// conversation and `state.events(id)` gives its history; without them every bot has one short exchange.
async function open(width, theme, language, state, height = 1000, path = '/chat?thread=1') {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.addInitScript(({ theme, language }) => { localStorage.setItem('od-theme', theme); localStorage.setItem('od-language', language); }, { theme, language });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const threads = () => state.bots.filter(bot => !state.threadless?.includes(bot.id)).map(bot => ({ ...thread(bot), ...(state.thread?.(bot.id) ?? {}) }));
  const thread = bot => ({ id: bot.id, agent_id: bot.id, title: `Chat with ${bot.name}`, provider: 'claude', model: null, session_state: 'active', last_seq: 2, archived_at: null, created_at: stamp, updated_at: stamp, active_turn_id: null, turns: [{ id: bot.id, status: 'succeeded', prompt_text: 'Hello', result: `Reply from ${bot.name}` }], computer: null });
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.replace(/^\/api\/v1/, '');
    if (url.origin === origin && !url.pathname.startsWith('/api/v1/')) return route.continue();
    if (!url.pathname.startsWith('/api/v1/')) return route.abort();
    const method = request.method();
    let body = {}, status = 200;
    if (path === '/teams/templates' && method === 'GET') {
      state.requests.push({ method, path, language: url.searchParams.get('language') });
      if (state.templateGate) await state.templateGate;
      if (state.templatesFail) { state.templatesFail = false; return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ detail: 'fixture failure' }) }); }
      const blocked = state.templateBlocked ? { error_code: state.templateBlocked, message: 'fixture' } : null;
      body = { templates: [{ ...socialTemplate(url.searchParams.get('language')), available: !blocked, blocked }], limits: overview(state).limits, teams: state.teams.length, agents: state.bots.length };
    } else if (path === '/teams/from-template' && method === 'POST') {
      const sent = request.postDataJSON();
      state.requests.push({ method, path, body: sent });
      if (state.createGate) await state.createGate;
      if (state.templateRefusal) { status = 409; body = { detail: { error_code: state.templateRefusal, message: 'fixture refusal' } }; state.templateRefusal = null; }
      else {
        const template = socialTemplate(sent.language), team = { id: 40 + state.teams.length, name: sent.name, lead_agent_id: state.bots.length + 1, position: state.teams.length };
        const made = template.bots.map((bot, i) => ({ ...state.bots[0], id: state.bots.length + 1 + i, name: bot.name, title: bot.title, team_id: team.id }));
        state.teams.push(team); state.bots.push(...made); state.threadless = [...(state.threadless ?? []), ...made.map(bot => bot.id)];
        status = 201; body = { ...teamState(state, team.id), template: { id: template.id, bots: template.bots.map((bot, i) => ({ key: bot.key, agent_id: made[i].id, lead: bot.lead, starter_prompts: bot.starter_prompts })) } };
      }
    } else if (path === '/teams' && method === 'POST') {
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
      return route.fulfill({ contentType: 'text/event-stream', body: (state.events?.(id) ?? [{ seq: 1, thread_id: id, turn_id: id, type: 'turn.started', data: { prompt_text: 'Hello' }, ts: stamp }, { seq: 2, thread_id: id, turn_id: id, type: 'assistant.message', data: { text: 'Hello there' }, ts: stamp }]).map(e => `data: ${JSON.stringify(e)}\n\n`).join('') });
    } else if (path.endsWith('/events')) body = { events: [], has_more: false };
    else if (path === '/auth/status') body = { configured: true, owner_configured: true, signed_in: true, desktop: false };
    else if (path === '/auth/session') body = { kind: 'browser', scopes: ['admin', 'chat'], csrf_token: 'fixture-only' };
    else if (path.startsWith('/onboarding')) body = { status: 'configured', version: 1, existing_agents: true };
    else if (path === '/agents') body = state.bots;
    else if (/^\/agents\/\d+$/.test(path)) body = state.bots[Number(path.split('/').at(-1)) - 1];
    else if (path === '/threads') body = threads();
    else if (/^\/threads\/\d+$/.test(path)) body = threads().find(item => item.id === Number(path.split('/').at(-1)));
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
  await page.goto(`${origin}${path}`);
  // Up to 720 px there are no avatar rows: the conversation header's start side is the bot switcher.
  await page.locator(width > 720 ? '.team-row [role=tab]' : '.chat-heading .bot-switcher-team').first().waitFor().catch(async error => { console.error(await page.locator('body').innerText(), errors); throw error; });
  if (width > 720) await page.locator('.team-panel [role=tab]').first().waitFor();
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

// A phone has no avatar rows (owner's decision of 2026-12-02): the start side of the conversation
// header is one button with the open bot and its team; pressing it opens the Bots sheet, where a bot
// is chosen as it is in the team panel elsewhere.
const switcher = page => page.locator('.chat-heading .bot-switcher-button');
const switcherFocused = page => page.waitForFunction(() => document.activeElement?.classList.contains('bot-switcher-button'));
const shown = async page => ({ name: (await page.locator('.chat-heading h1').innerText()).trim(), team: (await page.locator('.chat-heading .bot-switcher-team').innerText()).trim() });
const shows = (page, name, team) => page.waitForFunction(([name, team]) => document.querySelector('.chat-heading h1')?.textContent === name && document.querySelector('.chat-heading .bot-switcher-team')?.textContent === team, [name, team]);
async function openSheet(page) {
  await switcher(page).click();
  await page.locator('.bot-sheet').waitFor();
  return page.getByRole('dialog');
}
async function pickBot(page, id) {
  const sheet = await openSheet(page);
  await sheet.locator(`.bot-sheet-bot[data-bot="${id}"]`).click();
  await sheet.waitFor({ state: 'hidden' });
}
const sections = sheet => sheet.locator('.bot-sheet-section').evaluateAll(nodes => nodes.map(node => [node.querySelector('h3').textContent.trim(), [...node.querySelectorAll('.bot-sheet-bot strong')].map(item => item.textContent.trim())]));
// No avatar row of any kind on a phone, in any state: no chiefs row, no bots row, no panel.
const noRows = page => page.evaluate(() => document.querySelectorAll('.team-row, .bot-channel, .team-panel, .team-bots, .control-room .team-bot, .control-room .rail-add').length === 0);
// The software keyboard, the way the app reads it: the visual viewport gets shorter than the window.
const keyboard = (page, visible) => page.evaluate(visible => {
  const viewport = window.visualViewport;
  if (visible === null) delete viewport.height; else Object.defineProperty(viewport, 'height', { configurable: true, get: () => visible });
  viewport.dispatchEvent(new Event('resize'));
}, visible);
const frames = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 120)))));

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

    const phone = width <= 720;
    const chiefs = page.locator('.team-row [role=tablist] [role=tab]');
    const panel = page.locator('.team-panel'), bots = page.locator('.team-panel [role=tablist] [role=tab]');
    if (!phone) {
      // The top row: one chief per team with the team name under the chief's name, then Solo.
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
      }
    } else {
      // A phone has no avatar rows at all: the conversation header's start side is the bot switcher.
      assert.equal(await noRows(page), true, 'no chiefs row, no bots row and no panel on a phone');
      const button = switcher(page), head = page.locator('.chat-heading');
      assert.deepEqual(await shown(page), { name: 'Chief', team: 'Main' }, 'the open bot, and its team instead of the engine line');
      assert.ok((await button.getAttribute('aria-label')).startsWith(word.current('Chief', 'Main')), 'the switcher says what it is, which bot and which team');
      assert.equal(await button.getAttribute('aria-haspopup'), 'dialog');
      assert.equal(await button.getAttribute('aria-expanded'), 'false');
      const face = await head.locator('.bot-switcher > span').first().boundingBox();
      assert.equal(Math.round(face.width), 32); assert.equal(Math.round(face.height), 32);
      assert.ok((await head.locator('.bot-switcher > svg').boundingBox()).width >= 14, 'a small chevron');
      // An amber dot says another bot (Editor, in Instagram) has something waiting for the owner.
      const mark = head.locator('.bot-switcher > .team-dot');
      assert.equal(await mark.count(), 1);
      assert.equal(await mark.evaluate(el => getComputedStyle(el).backgroundColor), theme === 'dark' ? 'rgb(251, 191, 36)' : 'rgb(146, 64, 14)');
      assert.ok((await mark.boundingBox()).width <= 16);
      assert.ok((await button.getAttribute('aria-label')).includes(word.othersWaiting), 'the dot is said in words too');
      // The header: right under the brand bar, one line with its controls, the switcher at the start, at least 44 px.
      const brand = await page.locator('.brand-bar').boundingBox(), bar = await head.boundingBox(), lead = await button.boundingBox(), chat = await page.locator('.control-chat').boundingBox();
      assert.ok(chat.width <= 760.5, 'the conversation keeps its max width');
      assert.ok(Math.abs(chat.width - width) < 1, 'the conversation spans the screen');
      assert.ok(Math.abs(bar.y - (brand.y + brand.height)) < 1, 'the conversation header is right under the brand bar');
      assert.ok(bar.height <= 56, `the header stays on one line at ${width} px (${bar.height})`);
      assert.ok(lead.height >= 44 && lead.width >= 44, 'the switcher is at least 44 px');
      const more = await head.getByRole('button').last().boundingBox();
      assert.ok(rtl ? lead.x > more.x : lead.x < more.x, 'the switcher is on the start side');
      for (const control of await head.locator('button:visible, a:visible').all()) {
        const box = await control.boundingBox();
        assert.ok(box.x >= -0.5 && box.x + box.width <= width + 0.5 && box.y >= bar.y - 0.5 && box.y + box.height <= bar.y + bar.height + 0.5, 'every header control is inside the one line');
        assert.ok(box.width >= 44 && box.height >= 44, 'header targets are at least 44 px');
      }
      assert.equal(await head.locator('.computer-toggle').count(), 1, 'the Computer control stays');
      assert.equal(await page.locator('.bot-switcher').evaluate(el => document.elementFromPoint(el.getBoundingClientRect().x + el.getBoundingClientRect().width / 2, el.getBoundingClientRect().y + 22)?.classList.contains('bot-switcher-button')), true, 'a press on the name reaches the button');

      // The Bots sheet: a section per team, the selected team first, its chief first; then Solo.
      const sheet = await openSheet(page);
      assert.equal(await button.getAttribute('aria-expanded'), 'true');
      assert.equal((await sheet.getByRole('heading', { level: 2 }).innerText()).trim(), word.bots);
      assert.deepEqual(await sections(sheet), [['Main', ['Chief', 'Builder', 'Inbox']], ['Instagram', ['Insta', 'Editor']], [word.solo, ['Hermit', 'Loner']]]);
      const rows = sheet.locator('.bot-sheet-bot');
      assert.deepEqual(await rows.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-current'))), ['true', null, null, null, null, null, null], 'the open bot is marked selected');
      assert.match(await rows.nth(0).getAttribute('aria-label'), new RegExp(word.chief));
      assert.match(await rows.nth(3).getAttribute('aria-label'), new RegExp(word.chief));
      for (let index = 0; index < 7; index++) {
        const avatar = await rows.nth(index).locator('.team-bot-avatar').boundingBox();
        assert.equal(Math.round(avatar.width), 40); assert.equal(Math.round(avatar.height), 40);
        const target = await rows.nth(index).boundingBox();
        assert.ok(target.width >= 44 && target.height >= 44, 'bot targets are at least 44 px');
        assert.ok((await rows.nth(index).locator('.channel-state').innerText()).trim().length > 0, 'a one-word state');
      }
      assert.equal((await rows.nth(0).locator('.channel-state').innerText()).trim().split(' · ').length, 2, 'the chief says so beside its state');
      assert.match((await rows.nth(0).locator('.team-bot-preview').innerText()).trim(), /Hello there|Reply from Chief/, 'the last line');
      assert.equal(await rows.nth(0).locator('.team-bot-avatar').evaluate(el => getComputedStyle(el).outlineWidth), '3px', 'the selected bot keeps the 3 px ring');
      // A small amber dot marks the bot that waits for the owner.
      assert.deepEqual(await rows.evaluateAll(nodes => nodes.map(node => node.querySelectorAll('.team-dot').length)), [0, 0, 0, 0, 1, 0, 0]);
      assert.match(await rows.nth(4).getAttribute('aria-label'), new RegExp(word.waiting), 'the waiting bot says so');
      const dot = rows.nth(4).locator('.team-dot');
      assert.equal(await dot.evaluate(el => getComputedStyle(el).backgroundColor), theme === 'dark' ? 'rgb(251, 191, 36)' : 'rgb(146, 64, 14)');
      assert.ok((await dot.boundingBox()).width <= 16);
      // Each team's options are at its section header; Solo is not a team to rename or delete.
      assert.deepEqual(await sheet.locator('.bot-sheet-section').evaluateAll(nodes => nodes.map(node => node.querySelectorAll('.bot-sheet-head .team-options').length)), [1, 1, 0]);
      for (const control of await sheet.locator('.team-options').all()) {
        const box = await control.boundingBox();
        assert.ok(box.width >= 44 && box.height >= 44, 'team options are at least 44 px');
      }
      // The controls of the chiefs row: New team, the add-bot control and the starter-team prompt, each a full-width row.
      assert.deepEqual(await names(sheet.locator('.bot-sheet-action')), [word.newTeam, word.addBot]);
      assert.equal((await sheet.locator('.starter-team button span').first().innerText()).trim(), word.starter);
      const inner = await sheet.locator('.bot-sheet').boundingBox();
      for (const control of await sheet.locator('.bot-sheet-action, .starter-team button').all()) {
        await control.scrollIntoViewIfNeeded();
        const box = await control.boundingBox();
        assert.ok(box.height >= 44 && Math.abs(box.width - inner.width) < 1, 'a control is a full-width row at least 44 px high');
        assert.ok(box.x >= 0 && box.x + box.width <= width, 'a control is not cut off at the edge');
      }
      const members = await sheet.locator('[data-starter-members]').boundingBox();
      assert.ok(members.x >= inner.x - 1 && members.x + members.width <= inner.x + inner.width + 1, 'the starter team text is not cut off');
      // Hebrew mirrors the sheet: the avatar leads from the right, the options sit at the other end.
      await rows.nth(0).scrollIntoViewIfNeeded();
      const picture = await rows.nth(0).locator('.team-bot-avatar').boundingBox(), copy = await rows.nth(0).locator('.team-bot-copy').boundingBox();
      assert.ok(rtl ? picture.x > copy.x : picture.x < copy.x, 'the sheet follows the reading direction');
      const title = await sheet.locator('.bot-sheet-head h3').first().boundingBox(), options = await sheet.locator('.team-options').first().boundingBox();
      assert.ok(rtl ? options.x < title.x : options.x > title.x, 'the section header mirrors');
      const place = await sheet.boundingBox(), screen = page.viewportSize();
      assert.ok(Math.abs(place.y + place.height - screen.height) < 1 && Math.abs(place.width - width) < 1, 'a sheet at the bottom of the screen');
      assert.equal(await noScroll(page), true, 'no horizontal page scroll with the sheet open');
      if (process.env.TEAMS_SHOTS) await page.screenshot({ path: `${process.env.TEAMS_SHOTS}/teams-${width}-${theme}-${language}-sheet.png` });
      // Escape closes it and so does the close button; focus returns to the header button.
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'hidden' });
      await switcherFocused(page);
      assert.equal(await button.getAttribute('aria-expanded'), 'false');
      await openSheet(page);
      await sheet.getByRole('button', { name: word.close, exact: true }).click();
      await sheet.waitFor({ state: 'hidden' });
      await switcherFocused(page);
      assert.equal(await noRows(page), true);
    }
    assert.equal(await noScroll(page), true, 'no horizontal page scroll');
    // Optional captures of the running build for a person to look at (TEAMS_SHOTS=<folder>).
    if (process.env.TEAMS_SHOTS) await page.screenshot({ path: `${process.env.TEAMS_SHOTS}/teams-${width}-${theme}-${language}.png` });

    if (!phone) {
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
    } else {
      // Keyboard on a phone: the header button is one tab stop with visible focus and Enter opens the
      // sheet. Focus starts on the open bot's row; up, down, Home and End move through the rows of every
      // section without opening anything; Enter opens the row, closes the sheet and returns focus.
      const button = switcher(page);
      await button.focus();
      await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
      assert.equal(await button.evaluate(el => el === document.activeElement && el.matches(':focus-visible')), true);
      assert.equal(await button.evaluate(el => getComputedStyle(el).outlineStyle + ' ' + getComputedStyle(el).outlineWidth), 'solid 2px', 'visible focus');
      await page.keyboard.press('Enter');
      await page.locator('.bot-sheet').waitFor();
      const sheet = page.getByRole('dialog'), rows = sheet.locator('.bot-sheet-bot');
      const focused = id => page.waitForFunction(id => document.activeElement?.matches(`.bot-sheet-bot[data-bot="${id}"]`), id);
      await focused(1);
      assert.deepEqual(await rows.evaluateAll(nodes => nodes.map(node => node.tabIndex)), [0, -1, -1, -1, -1, -1, -1], 'one tab stop for the bots');
      assert.equal(await page.evaluate(() => document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle + ' ' + getComputedStyle(document.activeElement).outlineWidth), 'solid 2px', 'visible focus in the sheet');
      await page.keyboard.press('ArrowDown'); await focused(3);
      await page.keyboard.press('End'); await focused(6);
      await page.keyboard.press('ArrowDown'); await focused(1);
      await page.keyboard.press('ArrowUp'); await focused(6);
      await page.keyboard.press('Home'); await focused(1);
      for (const id of [3, 2, 4]) { await page.keyboard.press('ArrowDown'); await focused(id); }
      assert.equal(threadOf(page.url()), '1', 'moving through the rows opens nothing');
      await page.keyboard.press('Enter');
      await page.waitForURL(url => threadOf(url) === '4');
      await sheet.waitFor({ state: 'hidden' });
      await switcherFocused(page);
      await shows(page, 'Insta', 'Instagram');
      assert.ok((await button.getAttribute('aria-label')).startsWith(word.current('Insta', 'Instagram')));
      assert.equal(await page.locator('.bot-switcher > .team-dot').count(), 1, 'Editor, another bot of this team, still waits');
      // The dot is for the others: with the waiting bot's own chat open there is none.
      await pickBot(page, 5);
      await page.waitForURL(url => threadOf(url) === '5');
      await shows(page, 'Editor', 'Instagram');
      assert.equal(await page.locator('.bot-switcher > .team-dot').count(), 0, "the open bot's own wait does not mark the switcher");
      assert.equal((await button.getAttribute('aria-label')).includes(word.othersWaiting), false);
      const second = await openSheet(page);
      assert.deepEqual(await sections(second), [['Instagram', ['Insta', 'Editor']], ['Main', ['Chief', 'Builder', 'Inbox']], [word.solo, ['Hermit', 'Loner']]], 'the selected team is the first section');
      assert.match(await second.locator('.bot-sheet-bot[data-bot="5"]').getAttribute('aria-label'), new RegExp(word.waiting), 'the waiting bot says so');
      assert.equal(await second.locator('.bot-sheet-bot[data-bot="5"] .team-dot').count(), 1);
      assert.equal(await second.locator('.bot-sheet-bot[data-bot="4"] .team-dot').count(), 0);
      assert.equal(await second.locator('.bot-sheet-bot[data-bot="5"]').getAttribute('aria-current'), 'true');
      // A bot in no team: the header says Solo, and Solo is listed first without options.
      await second.locator('.bot-sheet-bot[data-bot="7"]').click();
      await second.waitFor({ state: 'hidden' });
      await page.waitForURL(url => threadOf(url) === '7');
      await shows(page, 'Hermit', word.solo);
      assert.ok((await button.getAttribute('aria-label')).startsWith(word.current('Hermit', word.solo)));
      assert.equal(await page.locator('.bot-switcher > .team-dot').count(), 1);
      const third = await openSheet(page);
      assert.deepEqual(await sections(third), [[word.solo, ['Hermit', 'Loner']], ['Main', ['Chief', 'Builder', 'Inbox']], ['Instagram', ['Insta', 'Editor']]], 'Solo lists the bots in no team');
      assert.equal(await third.locator('.bot-sheet-section[data-team="solo"] .team-options').count(), 0, 'Solo is not a team to rename or delete');
      // Clicking: a bot opens its chat; a specialist keeps its team.
      await third.locator('.bot-sheet-bot[data-bot="3"]').click();
      await third.waitFor({ state: 'hidden' });
      await page.waitForURL(url => threadOf(url) === '3');
      await shows(page, 'Builder', 'Main');
      await pickBot(page, 2);
      await page.waitForURL(url => threadOf(url) === '2');
      await pickBot(page, 4);
      await page.waitForURL(url => threadOf(url) === '4');
      await shows(page, 'Insta', 'Instagram');
      await pickBot(page, 7);
      await shows(page, 'Hermit', word.solo);
      assert.equal(await noRows(page), true);
      assert.equal(await noScroll(page), true);
    }

    // Creating a team: name it, choose a bot that is in no team as its chief.
    if (phone) await (await openSheet(page)).locator('.bot-sheet-new-team').click(); else await page.locator('.rail-add-team').click();
    const dialog = page.getByRole('dialog');
    await page.locator('.team-create').waitFor();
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
    if (!phone) {
      await page.waitForFunction(() => document.querySelectorAll('.team-row [role=tab]').length === 4);
      assert.deepEqual(await names(page.locator('.team-row .channel-team')), ['Main', 'Instagram', 'Research']);
      assert.deepEqual(await names(page.locator('.team-row [role=tab] strong')), ['Chief', 'Insta', 'Loner', word.solo]);
      await page.waitForFunction(() => document.querySelector('.team-row [data-team="32"]')?.getAttribute('aria-selected') === 'true');
      assert.deepEqual(await names(page.locator('.team-panel .team-bot-copy strong')), ['Loner']);
    } else {
      await shows(page, 'Loner', 'Research');
      const sheet = await openSheet(page);
      assert.deepEqual(await sections(sheet), [['Research', ['Loner']], ['Main', ['Chief', 'Builder', 'Inbox']], ['Instagram', ['Insta', 'Editor']], [word.solo, ['Hermit']]]);
      assert.equal(await sheet.locator('.bot-sheet-bot[data-bot="6"]').getAttribute('aria-current'), 'true');
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'hidden' });
    }

    // Renaming: a name is plain text wherever it shows. Deleting a team with bots is refused plainly.
    if (phone) {
      // On a phone a team's options are reached from its section header in the sheet.
      const sheet = await openSheet(page);
      await sheet.locator('.bot-sheet-section[data-team="32"] .team-options').click();
    } else await page.locator('.team-options').click();
    await page.locator('.team-options-body').waitFor();
    await dialog.waitFor();
    assert.equal(await dialog.locator('.team-delete').isDisabled(), true);
    assert.ok((await dialog.locator('.team-options-body').innerText()).includes(word.blocked));
    await dialog.locator('input[name=team-name]').fill(MARKUP);
    await dialog.locator('.team-rename-save').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(state.requests.at(-1), { method: 'PATCH', path: '/teams/32', body: { name: MARKUP } });
    if (!phone) await page.waitForFunction(text => [...document.querySelectorAll('.team-row .channel-team')].some(node => node.textContent === text), MARKUP);
    else {
      // The long name is plain text in the header, cut with an ellipsis; the header stays one line.
      await shows(page, 'Loner', MARKUP);
      await switcherFocused(page);
      const line = page.locator('.chat-heading .bot-switcher-copy p');
      assert.deepEqual(await line.evaluate(el => [el.scrollWidth > el.clientWidth, getComputedStyle(el).textOverflow, getComputedStyle(el).whiteSpace]), [true, 'ellipsis', 'nowrap']);
      assert.deepEqual(await page.locator('.chat-heading h1').evaluate(el => [getComputedStyle(el).textOverflow, getComputedStyle(el).whiteSpace]), ['ellipsis', 'nowrap']);
      assert.ok((await page.locator('.chat-heading').boundingBox()).height <= 56, 'a long team name does not wrap the header');
      assert.ok((await page.locator('.bot-switcher > svg').boundingBox()).width >= 14, 'the chevron stays');
      assert.ok((await switcher(page).getAttribute('aria-label')).includes(MARKUP), 'the whole name is in the accessible name');
      const sheet = await openSheet(page);
      assert.equal((await sheet.locator('.bot-sheet-section h3').first().innerText()).trim(), MARKUP);
      assert.equal(await page.locator('.bot-sheet img, .chat-heading img').count(), 0);
      assert.equal(await noScroll(page), true);
      // Another team's options are reachable as well, and its dialog returns focus to the header button.
      await sheet.locator('.bot-sheet-section[data-team="10"] .team-options').click();
      await page.locator('.team-options-body').waitFor();
      assert.equal(await dialog.locator('input[name=team-name]').inputValue(), 'Main');
      await dialog.getByRole('button', { name: word.close, exact: true }).last().click();
      await dialog.waitFor({ state: 'hidden' });
      await switcherFocused(page);
    }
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
    if (width > 720) {
      assert.deepEqual(await names(page.locator('.team-row [role=tab] strong')), ['Chief']);
      assert.deepEqual(await names(page.locator('.team-row .channel-team')), ['Main']);
      assert.equal(await page.locator('.team-row .team-dot').count(), 0);
      assert.deepEqual(await names(page.locator('.team-panel .team-bot-copy strong')), ['Chief', 'Builder', 'Inbox']);
      assert.equal(await page.locator('.team-row [data-team="solo"]').count(), 0, 'no Solo without bots outside a team');
    } else {
      // On a phone the same structure is in the sheet: one section, the chief first; it is also the way to New team.
      assert.deepEqual(await shown(page), { name: 'Chief', team: 'Main' });
      assert.equal(await page.locator('.bot-switcher > .team-dot').count(), 0);
      assert.equal(await noRows(page), true);
      const sheet = await openSheet(page);
      assert.deepEqual(await sections(sheet), [['Main', ['Chief', 'Builder', 'Inbox']]]);
      assert.equal(await sheet.locator('.team-dot').count(), 0);
      assert.equal(await sheet.locator('[data-team="solo"]').count(), 0, 'no Solo without bots outside a team');
      assert.deepEqual(await names(sheet.locator('.bot-sheet-action')), ['New team', 'Add bot']);
      await sheet.locator('.bot-sheet-new-team').click();
      await page.locator('.team-create').waitFor();
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      await switcherFocused(page);
    }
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
  // The phone screen belongs to the conversation (owner's decision of 2026-12-02). At 360 x 640 and
  // 390 x 844: the brand bar and the conversation header together take at most about 115 px and there
  // is no avatar row in any state; "Jump to latest" shows only after scrolling up in a real thread;
  // the software keyboard and a pending approval keep their room.
  const shots = process.env.TEAMS_SHOTS;
  for (const [width, height] of [[360, 640], [390, 844]]) for (const language of ['en', 'he']) {
    const rtl = language === 'he', word = words[language];
    const box = async (page, selector) => page.locator(selector).first().boundingBox();
    const budget = async page => {
      const brand = await box(page, '.brand-bar'), head = await box(page, '.chat-heading');
      assert.ok(Math.abs(brand.y) < 1 && Math.abs(head.y - (brand.y + brand.height)) < 1, 'brand bar, then the conversation header');
      const top = head.y + head.height;
      assert.ok(top <= 115.5, `the top of the screen takes ${top} px, at most about 115`);
      return { brand: brand.height, head: head.height, top };
    };
    const jump = page => page.locator('.conversation-jump');
    const position = page => page.locator('.conversation-scroller').evaluate(el => ({ top: el.scrollTop, left: el.scrollHeight - el.scrollTop - el.clientHeight, height: el.clientHeight, all: el.scrollHeight }));

    // An empty conversation: the greeting and the ideas, nothing to jump to.
    {
      const state = world(false);
      state.threadless = [1];
      const { context, page, errors } = await open(width, 'light', language, state, height, '/chat?agent=1');
      await page.locator('.chat-starters button').first().waitFor();
      // A phone shows three ideas first (slimming pass of 2026-12-02); "More ideas" brings the rest without moving the view.
      assert.equal(await page.locator('.chat-starters button').count(), 3, 'three ideas at first');
      assert.equal(await page.locator('#conversation-log h3').count(), 0);
      await page.locator('.chat-more-ideas').click();
      await page.locator('#conversation-log h3').waitFor();
      assert.equal(await page.locator('.chat-starters button').count(), 11, 'every idea after "More ideas"');
      await frames(page);
      const sizes = await budget(page), composer = await box(page, '.chat-composer'), spot = await position(page);
      // The slimmer greeting and ideas (about 730 px) pass the short screen by far more than 80 px and the tall one by about 40.
      assert.ok(spot.all > spot.height + (height <= 640 ? 80 : 30), 'the greeting and the ideas are taller than a phone screen: the case that used to show the control');
      assert.equal(await jump(page).count(), 0, 'no jump control in an empty conversation');
      assert.equal(spot.top, 0, 'an empty conversation starts at its greeting');
      const greeting = await box(page, '#conversation-log p.text-lg'), view = await box(page, '.conversation-scroller');
      assert.ok(greeting.y >= view.y && greeting.y + greeting.height <= view.y + view.height, 'the greeting is in view, not covered');
      assert.ok(Math.abs(view.y - sizes.top) < 1 && view.height >= height - 115.5 - composer.height - 1, 'the thread gets the rest of the screen');
      assert.ok(Math.abs(composer.y + composer.height - height) < 1, 'the composer is at the bottom');
      console.log(`MEASURE ${width}x${height} ${language}: brand bar ${sizes.brand}, header ${sizes.head}, together ${sizes.top}; thread ${view.height}, composer ${composer.height}`);
      assert.equal(await noRows(page), true, 'no avatar row');
      assert.deepEqual(await shown(page), { name: 'Chief', team: 'Main' });
      const lead = await box(page, '.bot-switcher-button'), more = await page.locator('.chat-heading').getByRole('button').last().boundingBox();
      assert.ok(lead.height >= 44 && (rtl ? lead.x > more.x : lead.x < more.x), 'the switcher starts the header');
      assert.equal(await noScroll(page), true);
      if (shots) await page.screenshot({ path: `${shots}/phone-${width}x${height}-${language}-empty.png` });
      // Reading down the ideas and back up is not leaving a thread.
      for (const top of [300, 120, 0]) { await page.locator('.conversation-scroller').evaluate((el, top) => { el.scrollTop = top; }, top); await frames(page); }
      assert.equal(await jump(page).count(), 0, 'no jump control after moving inside the greeting');

      // The software keyboard is up: the header, the thread and the composer share what is left.
      const visible = Math.round(height * 0.55);
      await keyboard(page, visible);
      await page.waitForFunction(() => document.documentElement.hasAttribute('data-keyboard'));
      await frames(page);
      assert.deepEqual(await budget(page), sizes, 'the top is the same with the keyboard up');
      const typing = await box(page, '.chat-composer');
      assert.ok(Math.abs(typing.y + typing.height - visible) < 1, 'the composer sits on the keyboard');
      assert.ok((await box(page, '.chat-composer textarea')).height >= 40, 'the message box keeps its height');
      assert.ok((await box(page, '.conversation-scroller')).height >= 60, 'the thread keeps some room');
      assert.equal(await jump(page).count(), 0, 'the keyboard does not bring the jump control');
      assert.equal(await noRows(page), true, 'no avatar row with the keyboard up');
      assert.equal(await noScroll(page), true);
      await keyboard(page, null);
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-keyboard'));
      await frames(page);
      assert.deepEqual(await budget(page), sizes, 'the layout returns when the keyboard closes');

      // The Bots sheet over the conversation: it fits the screen and scrolls inside itself when long.
      const sheet = await openSheet(page);
      assert.equal((await sheet.getByRole('heading', { level: 2 }).innerText()).trim(), word.bots);
      const place = await sheet.boundingBox();
      assert.ok(Math.abs(place.y + place.height - height) < 1 && place.y >= 0 && Math.abs(place.width - width) < 1, 'the sheet fits the screen');
      const scroll = await page.locator('.bot-sheet').evaluate(el => ({ long: el.parentElement.scrollHeight > el.parentElement.clientHeight, overflow: getComputedStyle(el.parentElement).overflowY }));
      assert.equal(scroll.overflow, 'auto');
      if (height === 640) assert.equal(scroll.long, true, 'seven bots and the controls are longer than a 640 px screen');
      const last = sheet.locator('.starter-team button');
      await last.scrollIntoViewIfNeeded();
      const end = await last.boundingBox();
      assert.ok(end.x >= 0 && end.x + end.width <= width && end.y >= place.y && end.y + end.height <= height + 0.5, 'the last control is reached by scrolling inside the sheet');
      assert.equal(await noScroll(page), true);
      await sheet.locator('.bot-sheet-head').first().scrollIntoViewIfNeeded();
      await page.locator('.bot-sheet').evaluate(el => { el.parentElement.scrollTop = 0; });
      if (shots) await page.screenshot({ path: `${shots}/phone-${width}x${height}-${language}-sheet.png` });
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'hidden' });
      await switcherFocused(page);
      assert.deepEqual(errors, []);
      checks++; console.log(`PASS Teams phone ${width}x${height} ${language}: budget, empty conversation, keyboard, sheet`);
      await context.close();
    }

    // A real thread: nothing to jump to at its end, the control after scrolling up, and a pending approval.
    {
      const state = world(false);
      const long = id => Array.from({ length: 14 }, (_, turn) => [
        { seq: turn * 3 + 1, thread_id: id, turn_id: turn + 1, type: 'turn.started', data: { prompt_text: `Question ${turn + 1}` }, ts: stamp },
        { seq: turn * 3 + 2, thread_id: id, turn_id: turn + 1, type: 'assistant.message', data: { text: `Answer ${turn + 1}, with enough words to fill a bubble on a phone.` }, ts: stamp },
        { seq: turn * 3 + 3, thread_id: id, turn_id: turn + 1, type: 'turn.completed', data: {}, ts: stamp }]).flat();
      state.events = id => id === 2 ? long(2) : id === 1 ? [...long(1),
        { seq: 43, thread_id: 1, turn_id: 99, type: 'turn.started', data: { prompt_text: 'Open the issue' }, ts: stamp },
        { seq: 44, thread_id: 1, turn_id: 99, type: 'approval.requested', data: { approval_id: 'pending-one', tool: 'mcp__composio__apps_run', kind: 'other', summary: 'Create the issue', input: { Repository: 'owner/project', Title: 'Phone layout' } }, ts: stamp }] : null;
      state.thread = id => id === 1 ? { last_seq: 44, active_turn_id: 99, turns: [{ id: 99, status: 'running', prompt_text: 'Open the issue' }] } : id === 2 ? { last_seq: 42 } : {};
      const { context, page, errors } = await open(width, 'light', language, state, height, '/chat?thread=2');
      await page.locator('.bot-bubble').nth(13).waitFor();
      await frames(page);
      const sizes = await budget(page);
      const spot = await position(page);
      assert.ok(spot.all > spot.height * 2, 'a thread much longer than the screen');
      assert.ok(spot.left < 2, 'the thread opens at its end');
      assert.equal(await jump(page).count(), 0, 'no jump control at the end of a thread');
      // The view shrinking under a thread at its end (the keyboard) is not scrolling away either.
      await keyboard(page, Math.round(height * 0.55));
      await page.waitForFunction(() => document.documentElement.hasAttribute('data-keyboard'));
      await frames(page);
      assert.equal(await jump(page).count(), 0);
      assert.ok((await position(page)).left < 2, 'the thread stays at its end above the keyboard');
      await keyboard(page, null);
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-keyboard'));
      await frames(page);
      assert.equal(await jump(page).count(), 0);
      // Scrolling up in the thread brings the control; pressing it returns to the end.
      await page.locator('.conversation-scroller').evaluate(el => { el.scrollTop = el.scrollTop - 400; });
      await jump(page).waitFor();
      assert.ok((await jump(page).boundingBox()).height >= 44, 'the jump control is at least 44 px high');
      await jump(page).click();
      await jump(page).waitFor({ state: 'detached' });
      await frames(page);
      assert.ok((await position(page)).left < 2, 'the control returns to the end');
      assert.equal(await jump(page).count(), 0);

      // A pending approval in the chief's thread: the sheet above the composer, the same top.
      assert.equal(await page.locator('.bot-switcher > .team-dot').count(), 1, 'the chief and Editor wait while Inbox is open');
      await pickBot(page, 1);
      await page.waitForURL(url => threadOf(url) === '1');
      await page.locator('.approval-waiting').waitFor();
      await frames(page);
      assert.deepEqual(await budget(page), sizes, 'the same top with a pending approval');
      const dock = await box(page, '.approval-dock'), composer = await box(page, '.chat-composer'), area = await box(page, '.control-chat');
      assert.ok(Math.abs(dock.y + dock.height - composer.y) < 2, 'the approval sheet touches the composer');
      assert.ok(Math.abs(composer.y + composer.height - height) < 1, 'the composer stays at the bottom');
      assert.ok(dock.y >= sizes.top - 1, 'the approval sheet stays under the conversation header');
      assert.ok(dock.height <= area.height * 0.7 + 1, 'the approval sheet may use up to 70 percent of the conversation');
      for (const selector of ['.approval-allow', '.approval-deny']) {
        await page.locator(selector).scrollIntoViewIfNeeded();
        const button = await box(page, selector);
        assert.ok(button.height >= 48, `${selector} is at least 48 px high`);
        assert.ok(button.y >= dock.y - 1 && button.y + button.height <= composer.y + 1 && button.x >= 0 && button.x + button.width <= width, `${selector} is whole`);
        assert.equal(await page.locator(selector).evaluate(el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), true, `${selector} can be pressed`);
      }
      assert.equal(await jump(page).count(), 0, 'no jump control beside a pending approval at the end of the thread');
      assert.equal(await noRows(page), true, 'no avatar row with a pending approval');
      assert.equal(await noScroll(page), true);
      if (shots) await page.screenshot({ path: `${shots}/phone-${width}x${height}-${language}-approval.png` });
      // The keyboard with a pending approval: Allow and Deny stay reachable above the composer.
      const visible = Math.round(height * 0.55);
      await keyboard(page, visible);
      await page.waitForFunction(() => document.documentElement.hasAttribute('data-keyboard'));
      await frames(page);
      assert.deepEqual(await budget(page), sizes);
      const typing = await box(page, '.chat-composer');
      assert.ok(Math.abs(typing.y + typing.height - visible) < 1, 'the composer sits on the keyboard');
      assert.ok((await box(page, '.chat-composer textarea')).height >= 40);
      for (const selector of ['.approval-allow', '.approval-deny']) {
        await page.locator(selector).scrollIntoViewIfNeeded();
        const button = await box(page, selector), sheet = await box(page, '.approval-dock');
        assert.ok(button.y >= sheet.y - 1 && button.y + button.height <= typing.y + 1, `${selector} is reachable above the composer with the keyboard up`);
      }
      assert.equal(await noRows(page), true);
      assert.equal(await noScroll(page), true);
      await keyboard(page, null);
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-keyboard'));
      assert.deepEqual(errors, []);
      checks++; console.log(`PASS Teams phone ${width}x${height} ${language}: thread end, jump after scrolling up, pending approval, keyboard`);
      await context.close();
    }
  }
  // A team from a template (docs/TEAMS.md, "Team templates"): New team, Start from a template, the
  // template's summary with what the team will not do, then one press creates the team and opens its chief.
  for (const width of [1440, 390, 320]) for (const language of ['en', 'he']) {
    const phone = width <= 720, text = SOCIAL[language], ui = text.ui, state = world(false);
    const { context, page, errors } = await open(width, 'light', language, state, phone ? 844 : 1000);
    const shot = async name => { if (shots) await page.screenshot({ path: `${shots}/team-template-${width}-${language}-${name}.png` }); };
    const tall = async (locator, what) => { const box = await locator.boundingBox(); assert.ok(box.height >= 44, `${what} is ${box.height} px tall, at least 44`); };
    const focused = selector => page.waitForFunction(selector => document.activeElement?.matches(selector), selector);
    assert.equal(await page.evaluate(() => document.documentElement.dir), language === 'he' ? 'rtl' : 'ltr');
    if (phone) await (await openSheet(page)).locator('.bot-sheet-new-team').click(); else await page.locator('.rail-add-team').click();
    const dialog = page.getByRole('dialog');
    await page.locator('.team-create').waitFor();
    const start = dialog.locator('.team-from-template');
    assert.equal((await start.innerText()).trim(), ui.start);
    await tall(start, 'Start from a template');
    assert.equal(await noScroll(page), true);

    // Loading, then a failure that can be retried, then the list.
    let held = gate();
    state.templateGate = held.wait; state.templatesFail = true;
    if (width === 1440) { await start.focus(); await page.keyboard.press('Enter'); } else await start.click();
    const loading = dialog.locator('.team-templates-loading');
    await loading.waitFor();
    assert.equal(await loading.getAttribute('role'), 'status');
    assert.equal((await loading.innerText()).trim(), ui.loading);
    await focused('#team-templates-title');
    await shot('loading');
    held.release(); state.templateGate = null;
    assert.equal((await dialog.getByRole('alert').innerText()).trim(), ui.loadError);
    const retry = dialog.locator('.team-templates-retry');
    assert.equal((await retry.innerText()).trim(), ui.retry);
    await tall(retry, 'Try again');
    await retry.click();
    await focused('#team-templates-title');
    const card = dialog.locator('.team-template-card[data-template="social-team"]');
    await card.waitFor();
    assert.deepEqual(state.requests.filter(item => item.path === '/teams/templates').map(item => item.language), [language, language]);
    assert.equal(await dialog.locator('.team-template-card').count(), 1);
    assert.ok((await card.innerText()).includes(text.name) && (await card.innerText()).includes(text.description) && (await card.innerText()).includes(ui.count));
    await tall(card, 'the template');
    await tall(dialog.locator('.team-template-back'), 'Back');
    assert.equal(await noScroll(page), true);
    await shot('list');

    // The summary: the five bots with one line each, and what the team will not do.
    if (width === 1440) { await page.keyboard.press('Tab'); await focused('.team-template-card'); await page.keyboard.press('Enter'); } else await card.click();
    const summary = dialog.locator('.team-template');
    await summary.waitFor();
    await focused('#team-template-title');
    assert.equal((await dialog.locator('#team-template-title').innerText()).trim(), text.name);
    assert.deepEqual(await names(summary.locator('.team-template-bots li strong')), text.bots.map(bot => bot[1]));
    assert.deepEqual(await summary.locator('.team-template-bots li').evaluateAll(nodes => nodes.map(node => node.lastElementChild.textContent.trim())), text.bots.map(bot => bot[2]));
    assert.ok((await summary.locator('.team-template-bots li[data-bot=chief]').innerText()).includes(ui.chief));
    assert.equal((await summary.locator('#team-template-bots').innerText()).trim(), ui.bots);
    assert.equal((await summary.locator('#team-template-will-not').innerText()).trim(), ui.willNot);
    assert.equal(await summary.locator('.team-template-will-not').getAttribute('aria-labelledby'), 'team-template-will-not');
    assert.deepEqual(await names(summary.locator('.team-template-will-not li')), text.will_not);
    const input = summary.locator('input[name=template-team-name]');
    assert.equal(await input.inputValue(), text.name);
    const create = dialog.locator('.team-template-create');
    assert.equal((await create.innerText()).trim(), ui.create);
    for (const [locator, what] of [[input, 'the name'], [create, 'Create team'], [dialog.locator('.team-template-back'), 'Back']]) await tall(locator, what);
    assert.equal(await noScroll(page), true);
    assert.equal(await summary.evaluate(node => { const box = node.parentElement; return box.scrollWidth <= box.clientWidth + 1; }), true, 'the summary does not scroll sideways');
    await shot('summary');
    await summary.locator('.team-template-will-not').scrollIntoViewIfNeeded();
    await shot('will-not');

    // A name another team has is refused before anything is sent.
    await input.fill('main');
    assert.equal((await summary.getByRole('alert').innerText()).trim(), ui.taken);
    assert.equal(await create.isDisabled(), true);
    await input.fill(MARKUP);
    assert.equal(await create.isDisabled(), false);

    // Creating, then a refusal from the server: the dialog stays and says nothing was made.
    held = gate();
    state.createGate = held.wait; state.templateRefusal = 'agent_limit';
    await create.click();
    await page.waitForFunction(() => document.querySelector('.team-template-create')?.getAttribute('aria-busy') === 'true');
    assert.equal((await create.innerText()).trim(), ui.working);
    assert.equal(await input.isDisabled(), true);
    await shot('creating');
    held.release(); state.createGate = null;
    const refusal = dialog.locator('.team-template-error');
    await refusal.waitFor();
    assert.equal(await refusal.getAttribute('role'), 'alert');
    assert.equal((await refusal.innerText()).trim(), ui.limitBots);
    assert.equal(state.teams.length, 2);
    await shot('error');
    state.templateRefusal = 'something_else';
    await create.click();
    await page.waitForFunction(text => document.querySelector('.team-template-error')?.textContent === text, ui.failed);

    // Success: one press (or Enter in the name field) creates the team and opens its chief.
    if (width === 1440) { await input.focus(); await page.keyboard.press('Enter'); } else await create.click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(state.requests.filter(item => item.path === '/teams/from-template').map(item => item.body),
      Array(3).fill({ template_id: 'social-team', name: MARKUP, language }), 'only the template id, the name and the language are sent');
    await page.waitForURL(url => new URL(url).pathname.replace(/\/$/, '') === '/chat' && !threadOf(url));
    await page.waitForFunction(name => document.querySelector('.chat-heading h1')?.textContent === name, text.bots[0][1]);
    await page.waitForFunction(value => document.querySelector('.chat-composer textarea')?.value === value, text.starter);
    await page.getByText(ui.done(MARKUP)).first().waitFor();
    if (!phone) {
      await page.waitForFunction(() => document.querySelector('.team-row [data-team="42"]')?.getAttribute('aria-selected') === 'true');
      // The chief first; the panel orders the other bots itself.
      const listed = await names(page.locator('.team-panel .team-bot-copy strong'));
      assert.equal(listed[0], text.bots[0][1]);
      assert.deepEqual([...listed].sort(), text.bots.map(bot => bot[1]).sort());
      assert.equal(await page.locator('.team-panel [role=tab][aria-selected=true] strong').innerText(), text.bots[0][1]);
    } else {
      assert.equal((await shown(page)).team, MARKUP);
      const sheet = await openSheet(page);
      const [team, listed] = (await sections(sheet))[0];
      assert.equal(team, MARKUP);
      assert.equal(listed[0], text.bots[0][1]);
      assert.deepEqual([...listed].sort(), text.bots.map(bot => bot[1]).sort());
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'hidden' });
    }
    assert.equal(await page.evaluate(() => window.__pwned), undefined, 'a team name is plain text');
    assert.equal(await noScroll(page), true);
    await shot('landed');
    assert.deepEqual(errors, []);
    checks++; console.log(`PASS Team template ${width} ${language}: loading, retry, list, summary, refusal, create, lands on the chief`);
    await context.close();
  }
  // A template that does not fit under a limit says so and cannot be created.
  for (const [width, language] of [[1440, 'en'], [390, 'he']]) {
    const phone = width <= 720, ui = SOCIAL[language].ui, state = world(false);
    state.templateBlocked = 'agent_limit';
    const { context, page, errors } = await open(width, 'light', language, state, phone ? 844 : 1000);
    if (phone) await (await openSheet(page)).locator('.bot-sheet-new-team').click(); else await page.locator('.rail-add-team').click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('.team-from-template').click();
    await dialog.locator('.team-template-card').click();
    const limit = dialog.locator('.team-template-limit');
    await limit.waitFor();
    assert.equal(await limit.getAttribute('role'), 'alert');
    assert.equal((await limit.innerText()).trim(), ui.limitBots);
    assert.equal(await dialog.locator('.team-template-create').isDisabled(), true);
    assert.equal(await dialog.locator('input[name=template-team-name]').isDisabled(), true);
    assert.equal(state.requests.some(item => item.path === '/teams/from-template'), false, 'nothing is sent at a limit');
    assert.equal(await noScroll(page), true);
    if (shots) await page.screenshot({ path: `${shots}/team-template-${width}-${language}-limit.png` });
    // Back twice returns to the empty-team form, which is unchanged.
    await dialog.locator('.team-template-back').click();
    await dialog.locator('.team-template-card').waitFor();
    await dialog.locator('.team-template-back').click();
    await dialog.locator('.team-create input[name=team-name]').waitFor();
    assert.deepEqual(errors, []);
    checks++; console.log(`PASS Team template ${width} ${language}: limit reached`);
    await context.close();
  }
  console.log(`${checks} Teams browser cases passed`);
} finally { await browser.close(); }
