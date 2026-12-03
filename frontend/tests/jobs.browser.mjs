// Browser acceptance against isolated API fixtures; never calls a provider.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const screenshots = (process.env.TMPDIR || "/mnt/noumenon/tmp/cr") + "/jobs-review/";
await mkdir(screenshots, { recursive:true });
import { chromium } from '../../desktop/node_modules/playwright/index.mjs';
const origin = process.env.JOBS_URL || 'http://127.0.0.1:3935';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--disable-background-networking'] });
const stamp = '2026-11-29T12:00:00Z';
const bot = { id:1, name:'Writer', provider:'claude', model:null, workspace_path:'/workspace', approval_mode:'ask', archived_at:null, pinned:true, instructions:'', memory_enabled:false, avatar:null };
const thread = { id:1, agent_id:1, title:'Job conversation', provider:'claude', model:null, workspace_path:'/workspace', kind:'chat', last_seq:0, session_state:'new', archived_at:null, active_turn_id:null, turns:[], created_at:stamp, updated_at:stamp };
let count = 0;
try {
  for (const width of [320, 390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 1000 } });
    const page = await context.newPage();
    const errors = []; page.on("pageerror", error => errors.push(error.message));
    let job = null, supported = true, failing = false, loading = false;
    const writes = [];
    let events = [], streamReads = 0;
    const richPlan = '**Report plan**\n\n1. Read `report.txt`\n2. Check output\n\n<img src=x onerror=alert(1)> [unsafe](javascript:alert(1))';
    const richSummary = '**Updated report**\n\n1. Wrote `report.txt`\n2. Checked output\n\n<script>alert(1)</script> [unsafe](javascript:alert(1))';
    const turnEvents = (turn, phase, answer) => {
      const seq = events.length;
      const event = (offset, type, data) => ({seq:seq + offset, type, data, thread_id:1, turn_id:turn, ts:stamp});
      return [event(1, 'turn.started', {prompt_text:phase === 'planning' ? "Return a concrete plan for this goal. Read only; do not change files. Wait for the person's separate approval before execution." : 'Execute the approved plan below for this goal.', workspace_job:{id:1, phase, goal:'Update the report'}}),
        event(2, 'assistant.message', {text:answer}), event(3, 'turn.completed', {status:'succeeded', result:answer})];
    };
    const baseJob = { id:1, thread_id:1, agent_id:1, goal:'Update the report', workspace:'/workspace', status:'planning', plan:null, summary:null, outcome:null, error:null, skipped:0, changed:0, can_review:true, checkpoint_at:null, checkpoint_deleted_at:null, finished_at:null, created_at:stamp };
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith('/api/v1/')) return route.continue();
      const path = url.pathname.slice(7), method = req.method();
      if (method === 'POST') writes.push({ path, body:req.postDataJSON() });
      let body = {};
      if (path === '/auth/status') body = { configured:true, owner_configured:true, signed_in:true, desktop:false };
      else if (path === '/auth/session') body = { kind:'browser', scopes:['admin','chat'], csrf_token:'fixture' };
      else if (path === '/onboarding' || path === '/onboarding/detect') body = { version:1, status:'configured', existing_agents:true, agent_id:1 };
      else if (path.startsWith('/attention/away')) body = { items:[], total:0, more:0, counts:{} };
      else if (path === '/agents') body = [bot];
      else if (path === '/agents/1') body = bot;
      else if (path === '/threads') body = [thread];
      else if (path === '/threads/1') body = thread;
      else if (path.endsWith('/events/stream')) { streamReads++; return route.fulfill({ contentType:'text/event-stream', body:events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') }); }
      else if (path.endsWith('/events')) body = { events, has_more:false };
      else if (path === '/engines') body = [{ id:'claude', label:'Claude', available:true, installed:true, models:[], capabilities:{tools:true, approvals:true, plan:supported} }];
      else if (path === '/local/status') body = { enabled:true, available:true, tools_enabled:true };
      else if (path === '/local/sandbox') body = { protected:true };
      else if (path === '/planner/board') body = {id:1, name:'Tasks', columns:[{id:1, key:'ready', name:'Ready', position:0}]};
      else if (path === '/planner/items') body = [{id:1, board_id:1, column_id:1, title:'Task card goal',description:'Include tests',agent_id:1,thread_id:1,priority:'normal',position:0,revision:1,archived:false,timezone:'UTC',created_at:stamp,updated_at:stamp}];
      else if (path === '/jobs' && method === 'POST') { job = {...baseJob, goal:req.postDataJSON().goal}; body = job; }
      else if (path === '/jobs') {
        if (loading) await new Promise(resolve => setTimeout(resolve, 400));
        if (failing) return route.fulfill({ status:500, contentType:'application/json', body:JSON.stringify({detail:'Fixture load failure'}) });
        body = job ? [job] : [];
      }
      else if (path === '/jobs/1') body = job;
      else if (path === '/jobs/1/change') { job = {...job, status:'planning'}; body = job; }
      else if (path === '/jobs/1/cancel') { job = {...job, status:'cancelled'}; body = job; }
      else if (path === '/jobs/1/approve') { job = {...job, status:'running', checkpoint_at:stamp}; body = job; }
      else if (path === '/jobs/1/accept' || path === '/jobs/1/undo') { job = {...job, status:path.endsWith('/undo') ? 'undone' : 'accepted', checkpoint_deleted_at:stamp}; body = job; }
      else if (path === '/jobs/1/files') body = { total:1, files:[{id:1, path:'nested/a-very-long-file-name-without-spaces-for-overflow-check.txt', before:{kind:'file', size:3,mode:420,mtime_ns:1},after:{kind:'file',size:5,mode:384,mtime_ns:2}, change:'changed',undo:job.status === 'undone' ? 'edited_after_job' : null}] };
      else if (path === '/jobs/1/files/1/diff') body = { text:'--- before\n+++ after\n-old\n+new', reason:null, truncated:true };
      else if (path === '/notifications/unread-count') body = { unread:0 };
      else if (path === '/team') body = { team:{id:1,lead_agent_id:1},agents:[bot],members:[],jobs:[],limits:{},enabled:true,lead_ready:{ok:true} };
      else if (path === '/integrations/composio') body = { configured: false, apps: [] };
      else if (path === '/integrations/connector') body = { providers:[], connections:[], oauth:[] };
      else if (/\/(skills|rooms|approvals|computers|notifications|accounts|devices)$/.test(path)) body = [];
      return route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
    });
    const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `no overflow at ${width}`);
    const taps = async scope => {
      await page.waitForTimeout(250); // Let the existing dialog entrance animation finish.
      for (const button of await scope.locator('button:visible, summary:visible').all()) {
        const box = await button.boundingBox();
        assert.ok(box && box.width >= 44 && box.height >= 44, `44px target: ${await button.getAttribute("aria-label") ?? await button.innerText()} ${JSON.stringify(box)} at ${width}`);
      }
    };
    if (!process.env.JOBS_TASK_ONLY) {
    await page.goto(`${origin}/chat?view=jobs`);
    await page.getByText('No jobs yet', {exact:true}).waitFor();
    await noOverflow();
    await page.getByRole('button', {name:'Close',exact:true}).click();
    await page.goto(`${origin}/chat?thread=1`);
    // On a phone the Job button is in the message box's "+" sheet; it is inline on a wider screen.
    const startJob = async () => {
      if (width <= 720) { await page.locator('.composer-more').click(); await page.getByRole('dialog').getByRole('button', {name:'Job',exact:true}).waitFor(); }
      else assert.equal(await page.locator('.composer-more').count(), 0);
      await page.getByRole('button', {name:'Job',exact:true}).click();
    };
    await startJob();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Goal', {exact:true}).fill('Update the report');
    await taps(dialog); await noOverflow();
    await dialog.getByRole('button', {name:'Create plan',exact:true}).focus();
    await page.keyboard.press('Enter');
    await page.locator('.jobs-toggle').click();
    await page.getByText('The bot is reading and preparing a plan. Workspace changes are refused.').waitFor();
    assert.equal(writes.filter(w => w.path === '/jobs').length, 1);
    job = {...job, status:'waiting_for_approval', plan:richPlan};
    const planningEvents = turnEvents(1, 'planning', richPlan);
    events = planningEvents.slice(0, 2);
    await page.reload();
    await page.locator('.jobs-toggle').click();
    const beforeReplay = streamReads;
    while (streamReads < beforeReplay + 2) await page.waitForResponse(response => response.url().includes('/events/stream'));
    assert.equal(await page.locator('.jobs-popover > div[data-job-surface]').count(), 1, 'one job list survives live replay when thread and turn IDs match');
    events = planningEvents;
    const reply = page.locator('[data-job-planning-reply]').first();
    const card = page.getByRole('article', {name:'Job #1',exact:true});
    await card.locator('strong', {hasText:'Report plan'}).waitFor();
    const checkMarkdown = async (scope, title) => {
      assert.equal(await scope.locator('strong', {hasText:title}).count(), 1);
      assert.equal(await scope.locator('ol > li').count(), 2);
      assert.equal(await scope.locator('code', {hasText:'report.txt'}).count(), 1);
      assert.equal(await scope.locator('img, script, a[href^="javascript:"]').count(), 0);
    };
    const noQuickReplies = async () => {
      assert.equal(await page.getByRole('button', {name:'Reply: Looks good, proceed',exact:true}).count(), 0);
      assert.equal(await page.getByRole('button', {name:'Reply: No, please revise',exact:true}).count(), 0);
    };
    await checkMarkdown(card, 'Report plan');
    await taps(card);
    await page.keyboard.press('Escape');
    assert.equal(await reply.getAttribute('open'), null);
    assert.equal(await reply.locator('strong').isVisible(), false);
    await page.getByText('Plan ready; see Job #1 below', {exact:true}).waitFor();
    assert.equal(await page.locator('p.message-bubble').innerText(), 'Update the report');
    assert.equal(await page.getByText(/Return a concrete plan|Wait for the person's separate approval/).count(), 0);
    await noQuickReplies();
    await taps(reply); await noOverflow();
    await reply.locator('summary').focus();
    await page.keyboard.press('Enter');
    assert.equal(await reply.locator('strong').isVisible(), true);
    await checkMarkdown(reply, 'Report plan');
    await noQuickReplies();
    await page.keyboard.press('Enter');
    assert.equal(await reply.locator('strong').isVisible(), false);
    await page.locator('.jobs-toggle').click();
    await page.getByRole('button', {name:'Change',exact:true}).click();
    await page.getByLabel('Correction to the plan').fill('Include tests');
    await page.getByRole('button', {name:'Send correction and re-plan'}).click();
    assert.equal(writes.at(-1).body.correction, 'Include tests');
    job = {...job,status:'waiting_for_approval',plan:richPlan};
    events.push(...turnEvents(2, 'planning', richPlan));
    await page.reload();
    await page.locator('[data-job-planning-reply]').nth(1).waitFor();
    assert.equal(await page.locator('[data-job-planning-reply][open]').count(), 0);
    await noQuickReplies();
    await page.locator('.jobs-toggle').click();
    await page.getByRole('button', {name:'Approve',exact:true}).click();
    await page.getByText('Work is running. Use the conversation\'s approvals and Stop controls.').waitFor();
    job = {...job,status:'ready_for_review',summary:richSummary,outcome:'succeeded',changed:1,skipped:1,finished_at:stamp};
    events.push(...turnEvents(3, 'execution', richSummary));
    await page.reload();
    await page.locator('p.message-bubble').nth(2).waitFor();
    assert.deepEqual(await page.locator('p.message-bubble').allInnerTexts(), Array(3).fill('Update the report'));
    assert.equal(await page.getByText(/Execute the approved plan|Return a concrete plan/).count(), 0);
    await page.getByRole('button', {name:'Reply: Looks good, proceed',exact:true}).waitFor();
    await page.locator('.jobs-toggle').click();
    await page.getByRole('button', {name:'Result',exact:true}).click();
    await dialog.locator('strong', {hasText:'Updated report'}).waitFor();
    await checkMarkdown(dialog, 'Updated report');
    await taps(dialog); await noOverflow();
    await page.screenshot({path:`${screenshots}result-${width}.png`});
    await dialog.getByRole('button', {name:'Text diff',exact:true}).click();
    await dialog.getByText('Diff limited to the first 2,000 lines and 256 KB.').waitFor();
    await dialog.getByRole('button', {name:'Undo all',exact:true}).click();
    await dialog.getByRole('button', {name:'Confirm Undo all',exact:true}).click();
    await dialog.getByText('Not restored: edited after the job ended').waitFor();
    await dialog.getByRole('button', {name:'Close',exact:true}).click();
    job = {...job, status:'ready_for_review', checkpoint_deleted_at:null, can_review:false};
    await page.getByRole('button', {name:'Result',exact:true}).click();
    await dialog.getByText('Accept, Undo and file content need the owner session or a device with file access.').waitFor();
    assert.equal(await dialog.getByRole('button', {name:'Accept',exact:true}).count(),0);
    assert.equal(await dialog.getByRole('button', {name:'Undo all',exact:true}).count(),0);
    await dialog.getByRole('button', {name:'Close',exact:true}).click();
    job = {...job, can_review:true};
    await page.getByRole('button', {name:'Result',exact:true}).click();
    await dialog.getByRole('button', {name:'Accept',exact:true}).click();
    await dialog.getByText('Accepted', {exact:true}).waitFor();
    await dialog.getByRole('button', {name:'Close',exact:true}).click();
    job = {...baseJob,status:'waiting_for_approval',plan:'Cancel this plan'};
    await page.getByRole('button', {name:'Cancel',exact:true}).click();
    await page.getByText(/Job #1 · Cancelled/).waitFor();
    await page.keyboard.press('Escape');
    supported = false;
    await startJob();
    await dialog.getByText('This engine cannot enforce read-only plan mode. Choose an engine with plan support.').waitFor();
    assert.equal(await dialog.getByRole('button', {name:'Create plan'}).isDisabled(),true);
    await dialog.getByRole('button', {name:'Close',exact:true}).click();
    await page.locator('.jobs-toggle').click();
    failing = true;
    await page.getByText('Fixture load failure', {exact:true}).waitFor();
    failing = false; loading = true;
    await page.getByRole('button', {name:'Try again',exact:true}).click();
    await page.getByText(/Job #1 · Cancelled/).waitFor();
    await noOverflow();
    }
    supported = true;
    await page.goto(`${origin}/chat?view=planner`);
    await page.getByRole('dialog').getByRole('button', {name:'Job',exact:true}).click().catch(async error => { console.error(await page.locator('body').innerText(), errors); throw error; });
    await page.waitForTimeout(500);
    await page.screenshot({path:`${screenshots}task-${width}.png`});
    const startDialog = page.getByRole('dialog').filter({hasText:'Start a job'});
    assert.equal(await startDialog.getByLabel('Goal', {exact:true}).inputValue(), ['Task card goal','Include tests'].join(String.fromCharCode(10,10)));
    await noOverflow();
    assert.deepEqual(errors, [], `page errors at ${width}px`);
    count++; await context.close();
  }
  console.log(`${count} viewport scenarios passed (320, 390, 1440): empty, error, planning, re-plan, approve, result, diff, undo refusal, cancel, unsupported engine, safe Markdown, collapsed planning replies, goal-only bubbles, correct quick replies and tap targets.`);
} finally { await browser.close(); }
