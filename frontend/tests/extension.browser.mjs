// The Chrome extension in a real Chromium, against the real backend process (docs/EXTENSION.md).
//
// Real: the unpacked extension (popup, service worker, content script), Chrome's own activeTab grant
// (the toolbar button is pressed through the browser's Extensions.triggerAction), the backend with its
// auth middleware, the hand-off routes, the Claude adapter, the MCP mailbox and the approval gate.
// Stand-ins: the engine is the repository's fake `claude` CLI playing one scripted tool call per turn,
// and the page is a local test page. One manifest line differs in the loaded copy: host_permissions
// names this test's backend port instead of 127.0.0.1:8310, because Chrome's permission prompt for
// another address cannot be answered in a headless browser.
//
//   CHROMIUM_PATH=/path/to/chrome node frontend/tests/extension.browser.mjs
//
// BACKEND_PYTHON overrides the interpreter (default backend/.venv/bin/python, else `uv run python`).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../desktop/node_modules/playwright/index.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..');
const scratch = path.join(process.env.TMPDIR || '/mnt/noumenon/tmp/cr', `chief-extension-test-${process.pid}`);
const screenshots = path.join(process.env.TMPDIR || '/mnt/noumenon/tmp/cr', 'chief-extension');
const PASSPHRASE = 'correct horse battery staple, for tests';
const CARD = '4111111111111111';
const SECRET = 'hunter2-secret';
let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const equal = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(look, what, timeout = 30000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await look();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(100);
  }
}

// --- the test page: one site on 127.0.0.1, "another site" on localhost ---------------------------

const pageHtml = (port) => `<!doctype html><html><head><meta charset="utf-8"><title>Test shop</title></head><body>
<h1>Test shop</h1><p id="story">Welcome to the test shop.</p>
<button id="buy">Buy now</button><p id="status">Nothing bought</p>
<label for="q">Search</label><input id="q" name="q">
<div id="login" hidden><label for="pw">Password</label><input id="pw" type="password" value="${SECRET}"></div>
<label for="card">Card number</label><input id="card" name="cardnumber" autocomplete="cc-number" value="${CARD}">
<p>Your saved card is ${CARD}.</p>
<a id="away" href="http://localhost:${port}/">Another site</a>
<script>
  window.clicked = 0;
  document.getElementById('buy').addEventListener('click', () => { window.clicked += 1; document.getElementById('status').textContent = 'Bought ' + window.clicked; });
</script></body></html>`;

const site = http.createServer((request, response) => {
  response.setHeader('content-type', 'text/html; charset=utf-8');
  response.end(pageHtml(site.address().port));
});
await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
const sitePort = site.address().port;
const pageUrl = `http://127.0.0.1:${sitePort}/`;
const pageOrigin = `http://127.0.0.1:${sitePort}`;

// --- the backend ---------------------------------------------------------------------------------

mkdirSync(scratch, { recursive: true });
mkdirSync(screenshots, { recursive: true });
const venvPython = path.join(repo, 'backend', '.venv', 'bin', 'python');
const [command, prefix] = process.env.BACKEND_PYTHON ? [process.env.BACKEND_PYTHON, []] : existsSync(venvPython) ? [venvPython, []] : ['uv', ['run', 'python']];
const server = spawn(command, [...prefix, '-m', 'tests.e2e.extension_backend', path.join(scratch, 'srv')], {
  cwd: path.join(repo, 'backend'), stdio: ['pipe', 'pipe', 'inherit'],
  env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
});
let context = null;
let failed = null;

try {
  const backend = await new Promise((resolve, reject) => {
    let text = '';
    server.stdout.on('data', (chunk) => {
      text += chunk;
      if (text.includes('\n')) resolve(JSON.parse(text.slice(0, text.indexOf('\n'))));
    });
    server.once('exit', (code) => reject(new Error(`the backend exited (${code}) before it was ready`)));
    setTimeout(() => reject(new Error('the backend did not start in time')), 120000).unref();
  });
  const api = backend.url + '/api/v1';

  // The owner, signed in like the web page: session cookie and CSRF header.
  const owner = { cookie: '', csrf: '' };
  async function call(method, route, body) {
    const response = await fetch(api + route, {
      method,
      headers: { ...(owner.cookie ? { Cookie: owner.cookie } : {}), ...(owner.csrf && method !== 'GET' ? { 'X-CSRF-Token': owner.csrf } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    const cookie = response.headers.get('set-cookie');
    if (cookie) owner.cookie = cookie.split(';')[0];
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }
  const session = await call('POST', '/auth/setup', { passphrase: PASSPHRASE });
  equal(session.status, 200, 'owner set up');
  owner.csrf = session.body.csrf_token;
  const agent = (await call('POST', '/agents', { name: 'Shopper', provider: 'claude' })).body;
  const thread = (await call('POST', '/threads', { agent_id: agent.id })).body;
  const cliLog = () => {
    const file = path.join(path.dirname(backend.plan), 'log.jsonl');
    return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  };
  const pending = async () => (await call('GET', `/threads/${thread.id}/approvals?status=pending`)).body[0] || null;
  const idle = async () => (await call('GET', `/threads/${thread.id}`)).body.active_turn_id === null;
  const handoffs = async () => (await call('GET', '/browser-tab/handoffs')).body;

  // One engine turn that makes one tab tool call. Returns once the turn has started.
  async function startTurn(name, toolInput) {
    await until(idle, 'the previous turn to end');
    writeFileSync(backend.plan, JSON.stringify({ steps: [{ type: 'tool', tool_name: 'mcp__handed_tab__' + name, tool_input: toolInput }] }));
    try { unlinkSync(path.join(path.dirname(backend.plan), 'count')); } catch { /* first turn */ }
    const before = cliLog().filter((entry) => entry.event === 'mcp_result').length;
    const sent = await call('POST', `/threads/${thread.id}/turns`, { prompt_text: 'use the tab' });
    equal(sent.status, 202, `turn for ${name} accepted`);
    return async () => {
      await until(idle, `the ${name} turn to end`, 70000);
      const results = cliLog().filter((entry) => entry.event === 'mcp_result');
      assert.equal(results.length, before + 1, `${name} reached the tab server`);
      return JSON.parse(results.at(-1).content);
    };
  }
  const turn = async (name, toolInput = {}) => (await startTurn(name, toolInput))();
  const refOf = (snapshot, label) => {
    const line = snapshot.untrusted_page_data.split('\n').find((row) => row.includes(label));
    assert.ok(line, `the snapshot lists ${label}`);
    return line.match(/^\[([a-z0-9]{8,16})\]/)[1];
  };

  // --- the browser with the unpacked extension ---------------------------------------------------

  const loaded = path.join(scratch, 'extension');
  cpSync(path.join(repo, 'extension'), loaded, { recursive: true, filter: (source) => !source.includes(`${path.sep}tests`) });
  const manifest = JSON.parse(readFileSync(path.join(loaded, 'manifest.json'), 'utf8'));
  equal(manifest.host_permissions, ['http://127.0.0.1:8310/*'], 'the shipped manifest names only the default Chief address');
  manifest.host_permissions = [`${backend.url}/*`];
  writeFileSync(path.join(loaded, 'manifest.json'), JSON.stringify(manifest, null, 2));

  context = await chromium.launchPersistentContext(path.join(scratch, 'profile'), {
    executablePath: process.env.CHROMIUM_PATH, headless: true,
    args: ['--no-sandbox', '--headless=new', '--disable-background-networking', `--disable-extensions-except=${loaded}`,
      `--load-extension=${loaded}`, '--enable-unsafe-extension-debugging'],
  });
  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 20000 });
  const extensionId = new URL(worker.url()).host;
  const cdp = await context.browser().newBrowserCDPSession();
  const waiting = new Map();
  let serial = 0;
  cdp.on('Target.receivedMessageFromTarget', (event) => {
    const message = JSON.parse(event.message);
    if (waiting.has(message.id)) { waiting.get(message.id)(message); waiting.delete(message.id); }
  });

  // Press the extension's toolbar button on `page` (this is what gives the extension its activeTab
  // grant) and drive the real popup that opens.
  async function openPopup(page) {
    await page.bringToFront();
    const known = new Set((await cdp.send('Target.getTargets')).targetInfos.filter((t) => t.url.endsWith('/popup.html')).map((t) => t.targetId));
    const tabs = (await cdp.send('Target.getTargets', { filter: [{ type: 'tab' }] })).targetInfos;
    const tab = tabs.find((target) => target.url === page.url());
    assert.ok(tab, 'the tab target exists');
    await cdp.send('Extensions.triggerAction', { id: extensionId, targetId: tab.targetId });
    const target = await until(async () => (await cdp.send('Target.getTargets')).targetInfos.find((t) => t.url.endsWith('/popup.html') && !known.has(t.targetId)), 'the popup to open');
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: false });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++serial;
      waiting.set(id, (message) => (message.error ? reject(new Error(message.error.message)) : resolve(message.result)));
      cdp.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) }).catch(reject);
    });
    const evaluate = async (expression) => {
      const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    return {
      evaluate,
      visible: (id) => evaluate(`!document.getElementById(${JSON.stringify(id)}).hidden && getComputedStyle(document.getElementById(${JSON.stringify(id)})).display !== 'none'`),
      text: (id) => evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`),
      click: (id) => evaluate(`document.getElementById(${JSON.stringify(id)}).click()`),
      // A popup that has just opened may not have built its document yet: an element that is not there
      // yet means "not yet", not a failure. The wait still fails if it never becomes true.
      until: (expression, what) => until(() => evaluate(expression).catch((error) => { if (/of null|is not defined|Cannot find context/.test(String(error))) return false; throw error; }), what),
      screenshot: async (name) => {
        const shot = await send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(path.join(screenshots, name), Buffer.from(shot.data, 'base64'));
      },
      close: () => cdp.send('Target.closeTarget', { targetId: target.targetId }).catch(() => {}),
    };
  }
  const stored = () => worker.evaluate(async () => (await chrome.storage.local.get(['server', 'token', 'handoff'])));
  const badge = (tabId) => worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId);

  const page = await context.newPage();
  await page.goto(pageUrl);

  // --- pairing -----------------------------------------------------------------------------------

  let popup = await openPopup(page);
  await popup.until(`!document.getElementById('pair-view').hidden`, 'the pairing form');
  equal(await popup.evaluate(`document.getElementById('server').value`), 'http://127.0.0.1:8310', 'the default Chief address is offered');
  await popup.screenshot('popup-pair.png');
  // A Full access code is refused by the extension and is not spent.
  const adminCode = (await call('POST', '/auth/pairing-codes', { scope: 'admin', label: 'not for the extension' })).body.code;
  await popup.evaluate(`document.getElementById('server').value = ${JSON.stringify(backend.url)}; document.getElementById('code').value = ${JSON.stringify(adminCode)}; document.getElementById('pair-view').requestSubmit()`);
  await popup.until(`!document.getElementById('error').hidden`, 'the wrong-scope error');
  ok((await popup.text('error')).includes('not a Browser extension code'), 'a Full access code is refused in plain words');
  equal((await stored()).token, undefined, 'nothing was stored for the refused code');

  const code = (await call('POST', '/auth/pairing-codes', { scope: 'browser_tab', label: 'Chrome' })).body;
  equal(code.scope, 'browser_tab', 'a Browser extension pairing code');
  await popup.evaluate(`document.getElementById('code').value = ${JSON.stringify(code.display_code)}; document.getElementById('pair-view').requestSubmit()`);
  await popup.until(`!document.getElementById('ready-view').hidden && !document.getElementById('hand-over').hidden`, 'the bot list');
  const paired = await stored();
  equal(paired.server, backend.url, 'the Chief address is stored');
  ok(/^ods_/.test(paired.token), 'the device credential is stored in chrome.storage.local');
  const devices = (await call('GET', '/auth/devices')).body;
  const device = devices.find((row) => row.label === 'Chrome extension');
  equal(device.scopes, ['browser_tab'], 'the device list shows the narrow scope');
  equal(await popup.evaluate(`Array.from(document.getElementById('bot').options).map(o => o.textContent)`), ['Shopper'], 'the popup lists the bots');
  equal(await popup.text('hand'), 'Hand this tab to Shopper', 'the hand-over button names the bot');
  await popup.screenshot('popup-ready.png');
  equal((await handoffs()).live, [], 'nothing is handed over before the owner clicks');
  equal(await page.evaluate(() => Boolean(globalThis.ChiefTabCore)), false, 'the page itself sees nothing of the extension');

  // --- hand the tab over --------------------------------------------------------------------------

  await popup.click('hand');
  await popup.until(`!document.getElementById('handed-view').hidden`, 'the handed view');
  equal(await popup.text('handed-text'), 'This tab is handed to Shopper.', 'the popup says the tab is handed over');
  await popup.screenshot('popup-handed.png');
  await popup.close();
  const live = (await handoffs()).live;
  equal(live.map((h) => [h.agent_id, h.title, h.origin]), [[agent.id, 'Test shop', pageOrigin]], 'the server knows the title and the site, nothing more');
  const handoff = (await stored()).handoff;
  equal(await badge(handoff.tabId), 'ON', 'the toolbar icon shows a badge on the handed tab');

  // --- read freely -------------------------------------------------------------------------------

  let snapshot = await turn('tab_snapshot');
  ok(snapshot.untrusted_page_data.includes('button "Buy now"') && snapshot.untrusted_page_data.includes('textbox "Search"'), 'the snapshot lists the page');
  ok(snapshot.untrusted_page_data.startsWith('UNTRUSTED PAGE CONTENT'), 'page content is marked untrusted');
  ok(!JSON.stringify(snapshot).includes(CARD) && !JSON.stringify(snapshot).includes(SECRET), 'no card number or password in the snapshot');
  ok(snapshot.untrusted_page_data.includes('for the person only'), 'the card field is marked as the person\'s');
  equal(await pending(), null, 'reading needs no approval');
  const read = await turn('tab_read');
  ok(read.untrusted_page_data.includes('Welcome to the test shop.'), 'the bot reads the page text');
  ok(!read.untrusted_page_data.includes(CARD) && read.untrusted_page_data.includes('Your saved card is [hidden].'), 'a card number repeated in page text is cut out');

  // --- a click waits for approval and happens once -----------------------------------------------

  let finish = await startTurn('tab_click', { ref: refOf(snapshot, 'Buy now') });
  let approval = await until(pending, 'the click approval');
  equal(approval.tool, 'mcp__handed_tab__tab_click', 'the click is put to the owner');
  equal(approval.summary, `Click button "Buy now" on 127.0.0.1:${sitePort}`, 'the card says what and where in plain words');
  await sleep(1500);
  equal(await page.evaluate(() => window.clicked), 0, 'nothing is clicked while the approval waits');
  equal((await call('POST', `/threads/${thread.id}/approvals/${approval.id}`, { decision: 'allow' })).status, 200, 'the owner allows');
  ok((await finish()).result.startsWith('Done.'), 'the click ran');
  equal(await page.evaluate(() => window.clicked), 1, 'the page was clicked exactly once');
  equal(await page.textContent('#status'), 'Bought 1', 'the page reacted');

  // The old ref is void after an action: no card, no click.
  const stale = await turn('tab_click', { ref: refOf(snapshot, 'Buy now') });
  ok(stale.error.includes('fresh tab_snapshot'), 'a ref from before the action is refused');
  equal(await pending(), null, 'a stale ref never reaches a card');
  equal(await page.evaluate(() => window.clicked), 1, 'still one click');

  // A denied click does nothing.
  snapshot = await turn('tab_snapshot');
  finish = await startTurn('tab_click', { ref: refOf(snapshot, 'Buy now') });
  approval = await until(pending, 'the second click approval');
  await call('POST', `/threads/${thread.id}/approvals/${approval.id}`, { decision: 'deny' });
  ok((await finish()).error, 'the denied click reports a refusal');
  equal(await page.evaluate(() => window.clicked), 1, 'a denied click does not happen');

  // --- typing: approved once, refused in sensitive fields ----------------------------------------

  snapshot = await turn('tab_snapshot');
  finish = await startTurn('tab_fill', { ref: refOf(snapshot, 'Search'), text: 'warm socks' });
  approval = await until(pending, 'the fill approval');
  equal(approval.summary, `Replace the text of textbox "Search" on 127.0.0.1:${sitePort}: "warm socks"`, 'the card shows the text to type');
  equal(await page.inputValue('#q'), '', 'nothing is typed while the approval waits');
  await call('POST', `/threads/${thread.id}/approvals/${approval.id}`, { decision: 'allow' });
  await finish();
  equal(await page.inputValue('#q'), 'warm socks', 'the approved text was typed');

  snapshot = await turn('tab_snapshot');
  const card = await turn('tab_fill', { ref: refOf(snapshot, 'Card number'), text: '4242' });
  ok(card.error.includes('for the person'), 'a card field is refused');
  equal(await pending(), null, 'a card field never reaches a card');
  equal(await page.inputValue('#card'), CARD, 'the card field is untouched');

  // --- a visible password field stops every input ------------------------------------------------

  // It appears after the bot looked, so the server still thinks the page is safe: the owner even
  // approves, and the tab itself refuses at the last moment.
  await page.evaluate(() => { document.getElementById('login').hidden = false; });
  finish = await startTurn('tab_fill', { ref: refOf(snapshot, 'Search'), text: 'should not be typed' });
  approval = await until(pending, 'the fill approval on the page that now shows a password field');
  await call('POST', `/threads/${thread.id}/approvals/${approval.id}`, { decision: 'allow' });
  const refused = await finish();
  ok(refused.error.includes('password field'), 'the tab refuses typing while a password field is visible');
  equal(await page.inputValue('#q'), 'warm socks', 'nothing was typed');
  // Once the bot has seen the password field, inputs are refused before anyone is asked.
  snapshot = await turn('tab_snapshot');
  ok(snapshot.untrusted_page_data.includes('TAB NOTICE'), 'the snapshot tells the bot to hand back to the person');
  ok(!JSON.stringify(snapshot).includes(SECRET), 'the password value is never read');
  for (const [name, input] of [['tab_click', { ref: refOf(snapshot, 'Buy now') }], ['tab_type', { ref: refOf(snapshot, 'Search'), text: 'x' }],
    ['tab_press', { ref: refOf(snapshot, 'Search'), key: 'Enter' }]]) {
    ok((await turn(name, input)).error.includes('password field'), `${name} is refused while a password field is visible`);
    equal(await pending(), null, `${name} never reaches a card`);
  }
  equal(await page.evaluate(() => window.clicked), 1, 'no click happened on the password page');
  const readWithPassword = await turn('tab_read');
  ok(!readWithPassword.untrusted_page_data.includes(SECRET), 'reading never returns the password');
  await page.evaluate(() => { document.getElementById('login').hidden = true; });

  // --- a same-site navigation keeps the hand-off; another site ends it --------------------------

  await page.goto(pageUrl + '?page=2');
  snapshot = await turn('tab_snapshot');
  ok(snapshot.untrusted_page_data.includes('button "Buy now"'), 'the hand-off survives a navigation on the same site');
  equal((await handoffs()).live.length, 1, 'still handed over');
  const before = refOf(snapshot, 'Buy now');
  await page.reload();
  // The server cannot know the page was reloaded, so the owner is asked; the tab then refuses the old ref.
  finish = await startTurn('tab_click', { ref: before });
  approval = await until(pending, 'the approval for a click on a reloaded page');
  await call('POST', `/threads/${thread.id}/approvals/${approval.id}`, { decision: 'allow' });
  ok((await finish()).error.includes('fresh tab_snapshot'), 'a ref does not survive a navigation');
  equal(await page.evaluate(() => window.clicked), 0, 'the reloaded page was not clicked');

  await page.click('#away');
  await page.waitForURL(`http://localhost:${sitePort}/`);
  const ended = await until(async () => { const now = await handoffs(); return now.live.length === 0 ? now : null; }, 'the hand-off to end');
  equal(ended.recent[0].reason, 'navigated', 'going to another site ends the hand-off by itself');
  await until(async () => (await stored()).handoff === undefined, 'the extension to forget the hand-off');
  equal(await badge(handoff.tabId), '', 'the badge is gone');
  rmSync(path.join(path.dirname(backend.plan), 'mcp.json'), { force: true });
  const after = await turn('tab_snapshot').catch((error) => error);
  ok(after instanceof Error, 'the next turn has no tab tools at all');
  equal(await page.evaluate(() => window.clicked), 0, 'the new page was never touched');

  // --- hand over again, take it back with one click, then disconnect -----------------------------

  await page.goto(pageUrl);
  popup = await openPopup(page);
  await popup.until(`!document.getElementById('hand-over').hidden`, 'the bot list again');
  await popup.click('hand');
  await popup.until(`!document.getElementById('handed-view').hidden`, 'the handed view again');
  equal((await handoffs()).live.length, 1, 'handed over again');
  await popup.click('take-back');
  await popup.until(`!document.getElementById('ready-view').hidden`, 'the ready view after taking back');
  const back = await handoffs();
  equal([back.live.length, back.recent[0].reason], [0, 'taken_back'], 'Take it back ends the hand-off in one click');

  await popup.click('hand');
  await popup.until(`!document.getElementById('handed-view').hidden`, 'the handed view a third time');
  await popup.close();
  const third = (await handoffs()).live[0];
  equal((await call('POST', `/browser-tab/handoffs/${third.id}/end`)).status, 200, 'the owner takes it back from Chief');
  await until(async () => (await stored()).handoff === undefined, 'the extension to hear it was taken back');

  popup = await openPopup(page);
  await popup.until(`!document.getElementById('hand-over').hidden`, 'the bot list before closing the tab');
  await popup.click('hand');
  await popup.until(`!document.getElementById('handed-view').hidden`, 'the handed view a fourth time');
  await popup.close();
  await page.close();
  const closed = await until(async () => { const now = await handoffs(); return now.live.length === 0 ? now : null; }, 'the hand-off to end when the tab closes');
  equal(closed.recent[0].reason, 'tab_closed', 'closing the tab ends the hand-off');

  const other = await context.newPage();
  await other.goto(pageUrl);
  popup = await openPopup(other);
  await popup.until(`!document.getElementById('paired-footer').hidden`, 'the paired popup');
  await popup.click('disconnect');
  await popup.until(`!document.getElementById('pair-view').hidden`, 'the pairing form after disconnect');
  await popup.close();
  equal((await stored()).token, undefined, 'Disconnect removes the credential');
  ok(!(await call('GET', '/auth/devices')).body.some((row) => row.id === device.id), 'and the server revoked it');
  const refusedNow = await fetch(api + '/browser-tab/extension/bots', { headers: { Authorization: 'Bearer ' + paired.token } });
  equal(refusedNow.status, 401, 'the old credential no longer works');
} catch (error) {
  failed = error;
} finally {
  if (context) await context.close().catch(() => {});
  server.stdin.end();
  await new Promise((resolve) => {
    const giveUp = setTimeout(() => { server.kill('SIGKILL'); resolve(); }, 40000);
    server.once('exit', () => { clearTimeout(giveUp); resolve(); });
  });
  site.closeAllConnections();
  site.close();
  rmSync(scratch, { recursive: true, force: true });
}
if (failed) console.error(failed);
else console.log(`extension browser test passed (${checks} checks); popup screenshots in ${screenshots}`);
// Nothing is left to wait for: the browser, the backend and the test site are closed.
process.exit(failed ? 1 : 0);
