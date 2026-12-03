// Voice chat with one bot (docs/EVERYDAY.md) against isolated fixtures; no live providers.
//
// The microphone, the transcription and the speech synthesizer are deterministic fakes put into
// the page before it loads:
//   microphone     getUserMedia returns the stream of an oscillator whose loudness the test sets,
//                  so the app's real level meter, voice activity detector and recorder all run;
//   transcription  POST /voice/transcribe is answered by the test with the next queued sentence;
//   synthesizer    window.speechSynthesis records every utterance and plays nothing; an utterance
//                  "ends" only when the test says so.
// A real microphone and a real speaker are not part of this test.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from '../../desktop/node_modules/playwright/index.mjs';

const origin = process.env.VOICE_CHAT_URL || process.env.CONTROL_ROOM_URL || 'http://127.0.0.1:3935';
const screenshots = (process.env.TMPDIR || '/mnt/noumenon/tmp/cr') + '/chief-voice-chat/';
await mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--no-sandbox', '--disable-background-networking', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
const stamp = '2026-12-02T12:00:00Z';
const TEXT = {
  en: {
    start: 'Start voice chat', listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking', paused: 'Waiting for you on screen', muted: 'Muted', reconnecting: 'Reconnecting',
    mute: 'Mute', unmute: 'Unmute', transcript: 'Show transcript', options: 'Voice options', hangUp: 'Hang up', phrase: 'I need your approval on screen.',
    spoken: 'Spoken', card: 'Voice chat', length: 'Length', lost: 'It ended because the connection was lost.', left: 'It ended when you left the conversation.',
    noVoice: 'This device has no built-in voice for English, so replies are shown as text. You can keep talking.',
    noSpeech: 'This browser cannot read replies aloud, so voice chat is unavailable.',
    noTranscription: 'Voice chat needs transcription on your computer, and it is not available to this sign-in.',
    denied: 'Microphone permission was denied. Allow it in browser settings to use voice chat.',
    said: ['What is next?', 'Stop there'], first: 'The plan is ready.', partial: 'The plan is ready. The second sentence is com',
    full: 'The plan is ready. The second sentence is complete.\n```js\nsecretCode();\n```\nSee https://example.com/x for more.',
    sentences: ['The plan is ready.', 'The second sentence is complete.', 'See for more.'], done: 'Done.', voice: 'Local English', second: 'Second Local English', remote: 'Remote English',
  },
  he: {
    start: 'התחלת שיחה קולית', listening: 'מקשיב', thinking: 'חושב', speaking: 'מדבר', paused: 'ממתין לכם על המסך', muted: 'מושתק', reconnecting: 'מתחבר מחדש',
    mute: 'השתקה', unmute: 'ביטול השתקה', transcript: 'הצגת התמליל', options: 'אפשרויות קול', hangUp: 'ניתוק', phrase: 'אני צריך את האישור שלכם על המסך.',
    spoken: 'נאמר בקול', card: 'שיחה קולית', length: 'משך', lost: 'היא הסתיימה כי החיבור אבד.', left: 'היא הסתיימה כשעזבתם את השיחה.',
    noVoice: 'במכשיר הזה אין קול מובנה עבור עברית, ולכן התשובות מוצגות כטקסט. אפשר להמשיך לדבר.',
    noSpeech: 'הדפדפן הזה לא יכול להקריא תשובות, ולכן שיחה קולית אינה זמינה.',
    noTranscription: 'שיחה קולית דורשת תמלול במחשב שלכם, והוא אינו זמין לכניסה הזאת.',
    denied: 'ההרשאה למיקרופון נדחתה. אשרו אותה בהגדרות הדפדפן כדי להשתמש בשיחה קולית.',
    said: ['מה הלאה?', 'עצור שם'], first: 'התוכנית מוכנה.', partial: 'התוכנית מוכנה. המשפט השני עוד בדר',
    full: 'התוכנית מוכנה. המשפט השני הושלם.\n```js\nsecretCode();\n```\nראו https://example.com/x לפרטים.',
    sentences: ['התוכנית מוכנה.', 'המשפט השני הושלם.', 'ראו לפרטים.'], done: 'בוצע.', voice: 'Local Hebrew', second: 'Second Local Hebrew', remote: 'Remote Hebrew',
  },
};

// Runs in the page before any of its code.
function installFakes({ voices, speech, microphone }) {
  const mic = window.__mic = { level: 0, opened: 0, stopped: 0, set(level) { this.level = level; if (this.gain) this.gain.gain.value = level * Math.SQRT2; } };
  navigator.mediaDevices.getUserMedia = async () => {
    if (microphone === 'denied') throw new DOMException('Permission denied', 'NotAllowedError');
    const context = new AudioContext();
    await context.resume();
    const oscillator = context.createOscillator(), gain = context.createGain(), destination = context.createMediaStreamDestination();
    oscillator.frequency.value = 440;
    gain.gain.value = mic.level * Math.SQRT2;
    oscillator.connect(gain).connect(destination);
    oscillator.start();
    mic.gain = gain;
    mic.opened++;
    for (const track of destination.stream.getTracks()) {
      const stop = track.stop.bind(track);
      track.stop = () => { mic.stopped++; stop(); };
    }
    return destination.stream;
  };
  if (speech === 'missing') {
    delete Window.prototype.speechSynthesis;
    delete window.speechSynthesis;
    delete window.SpeechSynthesisUtterance;
    return;
  }
  const synth = window.__synth = { calls: [], cancels: 0, queue: [], voices,
    // The utterance at the head of the queue finishes playing.
    finish(count = 1) { for (let i = 0; i < count; i++) { const next = this.queue.shift(); if (next && next.onend) next.onend({}); } },
    finishAll() { this.finish(this.queue.length); } };
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; this.voice = null; this.lang = ''; this.rate = 1; this.onend = null; this.onerror = null; } };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
    getVoices: () => synth.voices,
    speak(utterance) {
      synth.calls.push({ text: utterance.text, voice: utterance.voice ? utterance.voice.name : null, local: utterance.voice ? utterance.voice.localService : null, lang: utterance.lang, rate: utterance.rate });
      synth.queue.push(utterance);
    },
    cancel() { synth.cancels++; for (const utterance of synth.queue.splice(0)) if (utterance.onerror) utterance.onerror({ error: 'canceled' }); },
    addEventListener() {}, removeEventListener() {},
  } });
}

const voice = (name, lang, localService, isDefault = false) => ({ name, lang, localService, default: isDefault, voiceURI: `uri:${name}` });
const ALL_VOICES = [
  voice('Remote English', 'en-US', false, true), voice('Remote Hebrew', 'he-IL', false, true),
  voice('Local English', 'en-US', true), voice('Second Local English', 'en-GB', true),
  voice('Local Hebrew', 'he-IL', true), voice('Second Local Hebrew', 'he-IL', true),
];
const REMOTE_VOICES = ALL_VOICES.filter(v => !v.localService);

// One page with its own fixture server state.
async function open({ width, language, voices = ALL_VOICES, speech = 'fake', microphone = 'fake', transcription = true, reducedMotion = 'reduce' }) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion, serviceWorkers: 'block', permissions: ['microphone'] });
  await context.addInitScript(language => localStorage.setItem('od-language', language), language);
  await context.addInitScript(installFakes, { voices, speech, microphone });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const bots = ['Chief', 'Builder'].map((name, i) => ({ id: i + 1, name, provider: 'claude', model: null, archived_at: null, pinned: true, approval_mode: 'ask', memory_enabled: false, workspace_path: '/workspace', instructions: '' }));
  const threads = bots.map(bot => ({ id: bot.id, agent_id: bot.id, kind: 'chat', title: `Chat with ${bot.name}`, provider: 'claude', model: null, session_state: 'active', last_seq: 3, archived_at: null, created_at: stamp, updated_at: stamp, active_turn_id: null, turns: [], computer: null }));
  const server = {
    events: [], typing: null, streamDown: false, transcripts: [], transcribed: [], turns: [], approvals: [], ended: [], other: [],
    push(type, data, turn_id = null) { const seq = this.events.length + 1; this.events.push({ seq, thread_id: 1, turn_id, type, data, ts: stamp }); return seq; },
  };
  server.push('turn.started', { prompt_text: 'An earlier question' }, 1);
  server.push('assistant.message', { text: 'An earlier answer that must not be read aloud.' }, 1);
  server.push('turn.completed', {}, 1);
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.replace(/^\/api\/v1/, ''), method = request.method();
    if (url.origin === origin && !url.pathname.startsWith('/api/v1/')) return route.continue();
    if (!url.pathname.startsWith('/api/v1/')) return route.abort();
    let body = {};
    if (path === '/voice/transcribe') {
      server.transcribed.push({ language: url.searchParams.get('language'), type: request.headers()['content-type'], bytes: (request.postDataBuffer() || Buffer.alloc(0)).length });
      const text = server.transcripts.shift();
      if (text === undefined) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ detail: 'I could not hear speech in that voice note. Please send text or try again.' }) });
      body = { text };
    } else if (path === '/threads/1/turns' && method === 'POST') {
      server.turns.push(request.postDataJSON());
      body = { id: server.turns.length + 1, status: 'running' };
    } else if (/^\/threads\/1\/approvals\/[a-z-]+$/.test(path) && method === 'POST') {
      server.approvals.push({ id: path.split('/').at(-1), ...request.postDataJSON() });
      body = { status: 'recorded', decision: request.postDataJSON().decision };
    } else if (/^\/threads\/\d+\/voice-chat$/.test(path) && method === 'POST') {
      server.ended.push({ thread: Number(path.split('/')[2]), ...request.postDataJSON() });
      body = { status: 'recorded', seq: server.events.length + 1 };
    } else if (path === '/threads/1/events/stream') {
      if (server.streamDown) return route.abort('connectionfailed');
      const after = Number(request.headers()['last-event-id'] || 0);
      const frames = server.events.filter(event => event.seq > after);
      if (server.typing) frames.push({ thread_id: 1, turn_id: server.typing.turn, type: 'text.delta', data: { text: server.typing.text, mode: 'replace' } });
      return route.fulfill({ contentType: 'text/event-stream', body: frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join('') });
    } else if (path.endsWith('/events/stream')) return route.fulfill({ contentType: 'text/event-stream', body: '' });
    else if (path === '/threads/1/events') body = { events: server.events, has_more: false };
    else if (path.endsWith('/events')) body = { events: [], has_more: false };
    else if (path === '/auth/status') body = { configured: true, owner_configured: true, signed_in: true, desktop: false };
    else if (path === '/auth/session') body = { kind: 'browser', scopes: ['admin', 'chat'], csrf_token: 'fixture-only' };
    else if (path.startsWith('/onboarding')) body = { status: 'configured', version: 1, existing_agents: true };
    else if (path === '/agents') body = bots;
    else if (/^\/agents\/\d+$/.test(path)) body = bots[Number(path.split('/').at(-1)) - 1];
    else if (path === '/threads') body = threads;
    else if (/^\/threads\/\d+$/.test(path)) body = threads[Number(path.split('/').at(-1)) - 1];
    else if (path === '/engines') body = [{ id: 'claude', label: 'Claude', available: true, installed: true, signed_in: true, models: [], capabilities: { tools: true, approvals: true, computers: true, plan: true } }];
    else if (path === '/local/status') body = { available: true, enabled: true, tools_enabled: true, voice: transcription ? { languages: ['he', 'en'], default: 'auto', browser_speech: false } : null };
    else if (path === '/local/sandbox') body = { protected: true };
    else if (path === '/team') body = { enabled: true, team: { id: 1, lead_agent_id: 1 }, agents: bots, members: [], jobs: [], lead_ready: { ok: true } };
    else if (path === '/teams') body = { enabled: true, limits: { max_teams: 12 }, teams: [{ id: 1, name: 'Main', lead_agent_id: 1, position: 0, agent_ids: [1, 2], waiting: 0, waiting_agent_ids: [] }], solo_agent_ids: [], solo_waiting: 0, solo_waiting_agent_ids: [] };
    else if (path === '/attention/away') body = { items: [], total: 0, more: 0 };
    else if (path === '/notifications/unread-count') body = { unread: 0 };
    else if (path === '/notifications/preferences') body = { desktop_enabled: false };
    else if (path === '/computers/health') body = { available: false, error: 'Computer unavailable in fixture.' };
    else if (path.endsWith('/computer')) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    else if (/\/(skills|rooms|approvals|computers|notifications|accounts|devices|roles|activity|jobs|catalog\/starters)$/.test(path)) body = [];
    else if (method !== 'GET') server.other.push({ method, path });
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto(`${origin}/chat?thread=1`);
  await page.getByRole('log').getByText('An earlier answer that must not be read aloud.').waitFor();
  await page.evaluate(() => document.fonts.ready);
  const fits = async what => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `no horizontal page scroll: ${what}`);
  const state = page.getByTestId('voice-call-state');
  const until = (check, what) => page.waitForFunction(check, null, { timeout: 15000 }).catch(error => { throw new Error(`${what}: ${error.message}`); });
  const wait = async (check, what, timeout = 15000) => {
    const deadline = Date.now() + timeout;
    while (!(await check())) {
      if (Date.now() > deadline) throw new Error(`timed out: ${what}`);
      await page.waitForTimeout(50);
    }
  };
  // The owner says something: sound for a while, then silence.
  const say = async (level = 0.3, ms = 700) => {
    await page.evaluate(level => window.__mic.set(level), level);
    await page.waitForTimeout(ms);
    await page.evaluate(() => window.__mic.set(0));
  };
  const synth = () => page.evaluate(() => ({ calls: window.__synth.calls, cancels: window.__synth.cancels, playing: window.__synth.queue.length }));
  const done = async () => { assert.deepEqual(errors, [], 'no page errors'); await context.close(); };
  return { context, page, server, errors, fits, state, until, wait, say, synth, done };
}

const tall = async (locator, what) => {
  const box = await locator.boundingBox();
  assert.ok(box && box.width >= 44 && box.height >= 44, `${what} is at least 44 px (${box && Math.round(box.width)} x ${box && Math.round(box.height)})`);
};
const focusRing = locator => locator.evaluate(el => {
  const style = getComputedStyle(el);
  return el === document.activeElement && el.matches(':focus-visible') && style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 2;
});

// On a phone the start button is in the message box's "+" sheet (slimming pass of 2026-12-02); it is inline on a wider screen.
const isPhone = page => page.viewportSize().width <= 720;
const openMore = async page => { await page.locator('.composer-more').click(); await page.getByRole('dialog').waitFor(); };
const closeMore = async page => { await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'hidden' }); };
const startCall = async page => { if (isPhone(page)) await openMore(page); await page.getByTestId('voice-chat-start').click(); };

let checks = 0;
try {
  // --- the whole call, at every width and in both languages ----------------------------------
  for (const width of [1440, 390, 320]) for (const language of ['en', 'he']) {
    const text = TEXT[language];
    const { page, server, fits, state, wait, say, synth, done } = await open({ width, language });
    assert.equal(await page.locator('html').getAttribute('dir'), language === 'he' ? 'rtl' : 'ltr');
    await fits('before the call');

    // The button: only while the box is empty, named, large enough, reachable by keyboard.
    const phone = isPhone(page);
    const start = page.getByTestId('voice-chat-start');
    if (phone) { assert.equal(await start.count(), 0, 'not inline on a phone'); await openMore(page); }
    await start.waitFor();
    assert.equal(phone ? (await start.innerText()).trim() : await start.getAttribute('aria-label'), text.start);
    await tall(start, 'the start button');
    if (phone) await closeMore(page);
    const box = page.locator('.chat-composer textarea');
    await box.fill('typing instead');
    if (phone) await openMore(page);
    assert.equal(await start.count(), 0, 'no voice chat button while a message is being typed');
    if (phone) await closeMore(page);
    await box.fill('');
    if (phone) {
      // By keyboard: Enter on "+" opens the sheet, Tab reaches the button inside it.
      await page.locator('.composer-more').focus();
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor();
    } else {
      await start.waitFor();
      await box.focus();
    }
    for (let i = 0; i < 12 && !(await start.evaluate(el => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    assert.equal(await focusRing(start), true, 'the start button shows the focus ring');
    await page.screenshot({ path: `${screenshots}composer-${width}-${language}.png` });
    await page.keyboard.press('Enter');

    // The call bar replaces the composer; the thread stays.
    const bar = page.getByTestId('voice-call');
    await bar.waitFor();
    assert.equal(await page.locator('.chat-composer textarea').count(), 0, 'the call bar replaces the composer');
    assert.equal(await page.getByRole('log').getByText('An earlier answer that must not be read aloud.').isVisible(), true);
    await wait(async () => (await state.innerText()) === text.listening, 'listening');
    assert.equal(await page.evaluate(() => window.__mic.opened), 1);
    const hangUp = bar.getByRole('button', { name: text.hangUp }), mute = bar.getByRole('button', { name: text.mute });
    assert.equal(await hangUp.evaluate(el => el === document.activeElement), true, 'focus moves to the call bar');
    for (const name of [text.mute, text.transcript, text.options, text.hangUp]) await tall(bar.getByRole('button', { name, exact: true }), name);
    await fits('during the call');
    const inside = await bar.evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && [...el.querySelectorAll('button')].every(b => { const q = b.getBoundingClientRect(); return q.left >= r.left - 1 && q.right <= r.right + 1; }); });
    assert.equal(inside, true, 'the call bar and its buttons stay inside the page');
    assert.deepEqual((await synth()).calls, [], 'what was said before the call is not read aloud');
    // Reduced motion: the meter is a static indicator and is never animated.
    assert.equal(await bar.locator('.voice-meter').evaluate(el => el.style.getPropertyValue('--voice-level')), '', 'the meter does not move with reduced motion');

    // A spoken turn becomes an ordinary message, marked as spoken.
    server.transcripts.push(text.said[0]);
    await say();
    await wait(() => server.turns.length === 1, 'the spoken sentence is sent');
    assert.deepEqual(server.turns[0], { prompt_text: text.said[0], spoken: true });
    assert.equal(server.transcribed.length, 1);
    assert.ok(server.transcribed[0].bytes > 0 && server.transcribed[0].language === 'auto', 'the utterance went to the local transcription route');
    server.push('turn.started', { prompt_text: text.said[0], spoken: true }, 2);
    server.typing = { turn: 2, text: text.partial };
    const mine = page.locator('p.message-bubble', { hasText: text.said[0] });
    await mine.waitFor();
    assert.equal(await page.getByTestId('spoken-mark').count(), 1);
    assert.equal((await page.getByTestId('spoken-mark').innerText()).trim(), text.spoken);

    // The reply is spoken sentence by sentence as it streams, by a voice of this device.
    await wait(async () => (await synth()).calls.length === 1, 'the first finished sentence is spoken');
    assert.equal((await synth()).calls[0].text, text.first, 'only the finished sentence is spoken while the rest is being written');
    await wait(async () => (await state.innerText()) === text.speaking, 'speaking');
    server.typing = null;
    server.push('assistant.message', { text: text.full }, 2);
    server.push('turn.completed', {}, 2);
    await wait(async () => (await synth()).calls.length === 3, 'the rest of the reply is spoken');
    let heard = await synth();
    assert.deepEqual(heard.calls.map(call => call.text), text.sentences, 'code and the address are never read aloud');
    for (const call of heard.calls) {
      assert.equal(call.local, true, 'only a local voice speaks');
      assert.equal(call.voice, text.voice, 'the voice matches the language of the reply');
      assert.notEqual(call.voice, text.remote);
      assert.equal(call.rate, 1);
    }
    assert.equal(heard.playing, 3);
    await page.screenshot({ path: `${screenshots}speaking-${width}-${language}.png` });

    // The bot's own voice at the microphone does not interrupt it; the owner, clearly louder, does.
    await say(0.1, 900);
    assert.equal((await synth()).cancels, 0, 'the echo guard ignores the microphone while the bot speaks');
    assert.equal(await state.innerText(), text.speaking);
    assert.equal(server.transcribed.length, 1, 'nothing was recorded from the echo');
    server.transcripts.push(text.said[1]);
    await say(0.9, 900);
    await wait(async () => (await synth()).cancels >= 1, 'barge-in stops speech');
    assert.equal((await synth()).playing, 0);
    await wait(() => server.turns.length === 2, 'the interruption is sent');
    assert.deepEqual(server.turns[1], { prompt_text: text.said[1], spoken: true });
    assert.equal((await synth()).calls.length, 3, 'nothing more of the interrupted answer is spoken');

    // An approval pauses the call. It is answered on screen only.
    server.push('turn.started', { prompt_text: text.said[1], spoken: true }, 3);
    server.push('approval.requested', { approval_id: 'first-approval', tool: 'Bash', kind: 'shell', summary: 'Run a command', input: { command: 'echo spoken-never' } }, 3);
    await page.locator('.approval-waiting').waitFor();
    await wait(async () => (await state.innerText()) === text.paused, 'paused while the approval waits');
    await page.getByTestId('voice-call-paused').waitFor();
    await wait(async () => (await synth()).calls.length === 4, 'the fixed phrase is said');
    heard = await synth();
    assert.equal(heard.calls[3].text, text.phrase);
    assert.equal(heard.calls[3].local, true);
    assert.equal(heard.calls[3].voice, text.voice);
    await page.evaluate(() => window.__synth.finishAll());
    // "Yes", said aloud, goes nowhere: not transcribed, not sent, not an answer.
    server.transcripts.push('yes', 'allow', 'approve');
    for (const level of [0.3, 0.9]) { await say(level, 900); await page.waitForTimeout(1300); }
    assert.equal(server.transcribed.length, 2, 'nothing is recorded while an approval waits');
    assert.equal(server.turns.length, 2, 'nothing is sent to the bot while an approval waits');
    assert.deepEqual(server.approvals, [], 'voice never answers the approval');
    assert.equal(await page.locator('.approval-waiting').count(), 1);
    assert.equal(await state.innerText(), text.paused);
    assert.equal((await synth()).calls.filter(call => call.text === text.phrase).length, 1, 'the phrase is said once');
    server.transcripts.length = 0;
    await fits('with the approval sheet');
    await page.screenshot({ path: `${screenshots}paused-${width}-${language}.png` });

    // Voice options: a local voice and a speed, remembered on this device.
    const options = bar.getByRole('button', { name: text.options });
    await options.focus();
    await page.keyboard.press('Enter');
    assert.equal(await options.getAttribute('aria-expanded'), 'true');
    const selects = bar.locator('.voice-call-options select');
    assert.deepEqual(await selects.first().locator('option').allInnerTexts(), [text.voice, text.second], 'only local voices of the language are offered');
    await selects.first().selectOption({ label: text.second });
    await selects.nth(1).selectOption('1.2');
    for (const select of await selects.all()) await tall(select, 'a voice option');
    await fits('with the voice options open');
    const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('chief.voiceChat.speech')));
    assert.equal(saved.rate, 1.2);
    assert.equal(saved.voices[language], `uri:${text.second}`);
    await page.keyboard.press('Escape');
    assert.equal(await bar.count(), 0, 'Escape hangs up');
    // (Escape ended that call: the next part starts another one, with the approval still waiting.)
    await wait(() => server.ended.length === 1, 'the ended call is recorded');
    assert.equal(server.ended[0].reason, 'hang_up');
    assert.equal(server.ended[0].spoken_messages, 2);
    assert.equal(server.ended[0].thread, 1);
    assert.ok(Number.isInteger(server.ended[0].duration_seconds) && server.ended[0].duration_seconds >= 1);
    assert.deepEqual(Object.keys(server.ended[0]).sort(), ['duration_seconds', 'reason', 'spoken_messages', 'thread']);
    assert.ok((await page.evaluate(() => window.__mic.stopped)) >= 1, 'the microphone is released');
    const card = page.getByTestId('voice-chat-card');
    await card.waitFor();
    assert.ok((await card.innerText()).includes(text.card) && (await card.innerText()).includes(text.length));
    const minutes = Math.floor(server.ended[0].duration_seconds / 60), seconds = String(server.ended[0].duration_seconds % 60).padStart(2, '0');
    assert.ok((await page.getByTestId('voice-chat-length').innerText()).includes(`${minutes}:${seconds}`), 'the card shows the length of the call');
    // The stored card replaces the one shown from the page: still exactly one.
    server.push('voice.chat.ended', { duration_seconds: server.ended[0].duration_seconds, spoken_messages: 2, reason: 'hang_up' });
    await page.waitForTimeout(1500);
    assert.equal(await card.count(), 1, 'one card for one call');
    await fits('after the call');
    await page.screenshot({ path: `${screenshots}card-${width}-${language}.png` });

    // While the approval waits the composer is blocked, so no new call is offered: answer on screen.
    if (phone) await openMore(page);
    assert.equal(await page.getByTestId('voice-chat-start').count(), 0);
    if (phone) await closeMore(page);
    await page.locator('.approval-allow').click();
    await wait(() => server.approvals.length === 1, 'the approval is answered on screen');
    assert.deepEqual(server.approvals[0], { id: 'first-approval', decision: 'allow' });
    server.push('approval.resolved', { approval_id: 'first-approval', status: 'allow' }, 3);
    server.push('turn.completed', {}, 3);

    // A second call: the remembered voice and speed, mute, the transcript button, hang up by button.
    await startCall(page);
    await bar.waitFor();
    await wait(async () => (await state.innerText()) === text.listening, 'listening again');
    await mute.focus();
    await page.keyboard.press('Space');
    const unmute = bar.getByRole('button', { name: text.unmute });
    await unmute.waitFor();
    assert.equal(await unmute.getAttribute('aria-pressed'), 'true');
    assert.equal(await focusRing(unmute), true, 'the mute button shows the focus ring');
    assert.equal(await state.innerText(), text.muted);
    const before = server.transcribed.length;
    server.transcripts.push('said while muted');
    await say(0.5, 900);
    await page.waitForTimeout(1300);
    assert.equal(server.transcribed.length, before, 'nothing is recorded while muted');
    server.transcripts.length = 0;
    await page.keyboard.press('Space');
    await wait(async () => (await state.innerText()) === text.listening, 'listening after unmute');
    await bar.getByRole('button', { name: text.transcript }).click();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'conversation-log', 'Show transcript moves to the thread');
    server.transcripts.push(text.said[0]);
    await say();
    await wait(() => server.turns.length === 3, 'a sentence in the second call is sent');
    server.push('turn.started', { prompt_text: text.said[0], spoken: true }, 4);
    server.push('assistant.message', { text: text.done }, 4);
    server.push('turn.completed', {}, 4);
    const spokenBefore = (await synth()).calls.length;
    await wait(async () => (await synth()).calls.length === spokenBefore + 1, 'the reply of the second call is spoken');
    const last = (await synth()).calls.at(-1);
    assert.deepEqual([last.text, last.voice, last.local, last.rate], [text.done, text.second, true, 1.2], 'the remembered local voice and speed are used');
    await page.evaluate(() => window.__synth.finishAll());
    await wait(async () => (await state.innerText()) === text.listening, 'listening after the reply');
    await wait(async () => (await page.getByTestId('voice-call-time').innerText()) !== '0:00', 'the elapsed time runs');
    await hangUp.focus();
    await page.keyboard.press('Enter');
    await wait(() => server.ended.length === 2, 'the second call is recorded');
    assert.equal(server.ended[1].spoken_messages, 1);
    await page.locator('.chat-composer textarea').waitFor();
    assert.equal((await synth()).calls.every(call => call.local === true && call.voice !== text.remote), true, 'a voice that is not on this device was never chosen');
    // The page's own housekeeping (presence, the first greeting) is the only other writing; none of it comes from the call.
    assert.deepEqual(server.other.filter(write => !['/needs-you/presence', '/chief/welcome', '/attention/activity'].includes(write.path)), [], 'voice called nothing but transcription, the message route and the call card');
    await done();
    checks++; console.log(`PASS voice chat ${width}px ${language}`);
  }

  // --- no local voice: nothing is spoken, the call still works as dictation -------------------
  for (const language of ['en', 'he']) {
    const text = TEXT[language];
    const { page, server, fits, state, wait, say, synth, done } = await open({ width: 390, language, voices: REMOTE_VOICES });
    await startCall(page);
    await wait(async () => (await state.innerText()) === text.listening, 'listening');
    const note = page.getByTestId('voice-call-silent');
    await note.waitFor();
    assert.equal(await note.innerText(), text.noVoice);
    server.transcripts.push(text.said[0]);
    await say();
    await wait(() => server.turns.length === 1, 'dictation still sends the message');
    server.push('turn.started', { prompt_text: text.said[0], spoken: true }, 2);
    server.push('assistant.message', { text: text.full }, 2);
    server.push('approval.requested', { approval_id: 'first-approval', tool: 'Bash', kind: 'shell', summary: 'Run a command', input: { command: 'true' } }, 2);
    await page.getByRole('log').getByText(text.first, { exact: false }).first().waitFor();
    await wait(async () => (await state.innerText()) === text.paused, 'paused');
    await page.waitForTimeout(700);
    assert.deepEqual((await synth()).calls, [], 'with only remote voices nothing is spoken, not even the fixed phrase');
    await fits('no local voice');
    await page.screenshot({ path: `${screenshots}no-local-voice-${language}.png` });
    await page.keyboard.press('Escape');
    await page.getByTestId('voice-chat-card').waitFor();
    await done();
    checks++; console.log(`PASS no local voice ${language}`);
  }

  // --- where it cannot work, a plain sentence says why -----------------------------------------
  for (const language of ['en', 'he']) for (const [options, key] of [[{ speech: 'missing' }, 'noSpeech'], [{ transcription: false }, 'noTranscription']]) {
    const text = TEXT[language];
    const { page, server, fits, done } = await open({ width: 320, language, ...options });
    await startCall(page);
    const problem = page.getByTestId('voice-chat-problem');
    await problem.waitFor();
    assert.equal(await problem.innerText(), text[key]);
    assert.equal(await problem.getAttribute('role'), 'status');
    assert.equal(await page.getByTestId('voice-call').count(), 0, 'no call starts');
    assert.equal(await page.evaluate(() => window.__mic.opened), 0, 'the microphone is not opened');
    assert.equal(server.transcribed.length + server.turns.length + server.ended.length, 0);
    await fits(key);
    await page.screenshot({ path: `${screenshots}${key}-${language}.png` });
    await done();
    checks++; console.log(`PASS ${key} ${language}`);
  }
  for (const language of ['en', 'he']) {
    const { page, server, done } = await open({ width: 390, language, microphone: 'denied' });
    await startCall(page);
    await page.locator('.chat-composer').getByText(TEXT[language].denied).waitFor();
    assert.equal(await page.getByTestId('voice-call').count(), 0);
    assert.equal(await page.getByTestId('voice-chat-card').count(), 0, 'a call that never started leaves no card');
    assert.deepEqual(server.ended, []);
    await done();
    checks++; console.log(`PASS microphone denied ${language}`);
  }

  // --- the level meter moves, when motion is allowed -------------------------------------------
  {
    const { page, state, wait, done } = await open({ width: 1440, language: 'en', reducedMotion: 'no-preference' });
    await startCall(page);
    await wait(async () => (await state.innerText()) === 'Listening', 'listening');
    const level = () => page.locator('.voice-meter').evaluate(el => Number(el.style.getPropertyValue('--voice-level') || 0));
    await page.waitForTimeout(300);
    assert.equal(await level(), 0);
    await page.evaluate(() => window.__mic.set(0.2));
    await wait(async () => (await level()) > 0.5, 'the meter rises with the voice');
    assert.equal(await page.locator('.voice-meter').getAttribute('role'), 'img');
    await page.evaluate(() => window.__mic.set(0));
    await page.keyboard.press('Escape');
    await page.getByTestId('voice-chat-card').waitFor();
    await done();
    checks++; console.log('PASS level meter');
  }

  // --- another bot's conversation hangs up ------------------------------------------------------
  {
    const { page, server, state, wait, done } = await open({ width: 1440, language: 'en' });
    await startCall(page);
    await wait(async () => (await state.innerText()) === 'Listening', 'listening');
    await page.locator('[role=tab][data-bot="2"]').first().click();
    await wait(() => server.ended.length === 1, 'switching bot hangs up');
    assert.equal(server.ended[0].reason, 'left');
    assert.equal(server.ended[0].thread, 1);
    assert.equal(await page.getByTestId('voice-call').count(), 0);
    assert.ok((await page.evaluate(() => window.__mic.stopped)) >= 1, 'the microphone is released');
    await done();
    checks++; console.log('PASS switching bot hangs up');
  }

  // --- a dropped connection: recovered briefly, then ended with a plain reason ------------------
  {
    const text = TEXT.en;
    const { page, server, state, wait, done } = await open({ width: 390, language: 'en' });
    await startCall(page);
    await wait(async () => (await state.innerText()) === text.listening, 'listening');
    server.streamDown = true;
    await wait(async () => (await state.innerText()) === text.reconnecting, 'reconnecting');
    server.streamDown = false;
    await wait(async () => (await state.innerText()) === text.listening, 'recovered');
    assert.deepEqual(server.ended, []);
    server.streamDown = true;
    await wait(() => server.ended.length === 1, 'the call ends when the connection stays away', 30000);
    assert.equal(server.ended[0].reason, 'connection');
    const card = page.getByTestId('voice-chat-card');
    await card.waitFor();
    assert.ok((await card.innerText()).includes(text.lost));
    assert.equal(await page.getByTestId('voice-call').count(), 0);
    await done();
    checks++; console.log('PASS connection drop');
  }
  console.log(`${checks} voice chat browser cases passed`);
} finally { await browser.close(); }
