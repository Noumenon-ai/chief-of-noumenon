// Fixture-driven browser acceptance; no provider calls or external network.
import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright/index.mjs';
const origin = process.env.FOLDERS_URL || 'http://127.0.0.1:3940';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--disable-background-networking'] });
let checks = 0;
try {
  for (const width of [320, 390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 1000 } });
    const page = await context.newPage();
    const errors = []; page.on("pageerror", error => errors.push(error.message));
    const bot = {id:1, name:'Writer', provider:'claude', model:null, workspace_path:null, approval_mode:'ask', archived_at:null, pinned:true, instructions:'', memory_enabled:false, local_browser_enabled:false};
    const row = (name, path, allowed = true) => ({name, path, allowed, readable:true, symlink:false, reason:allowed ? null : 'Protected credentials folder'});
    let failing = false, loading = false, created = false, browserEnabled = true, missing = false, runtimeMissing = false, sandboxWarning = false;
    const mutations = [];
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith('/api/v1/')) return route.continue();
      const path = url.pathname.slice(7), method = req.method();
      let body = {};
      if (['POST','PUT','PATCH','DELETE'].includes(method)) mutations.push({path, body:req.postData() ? req.postDataJSON() : null});
      if (path === '/auth/status') body = {configured:true, owner_configured:true, signed_in:true, desktop:false};
      else if (path === '/auth/session') body = {kind:'browser', scopes:['admin','chat'], csrf_token:'fixture'};
      else if (path === '/agents') body = [bot];
      else if (path === '/agents/1') body = bot;
      else if (path === '/threads' || path === '/rooms' || path.endsWith('/skills') || path.endsWith('/accounts')) body = [];
      else if (path === '/local/status') body = {enabled:true,available:true,tools_enabled:true};
      else if (path === '/local/sandbox') body = {protected:true};
      else if (path === '/engines') body = [{id:'claude',label:'Claude',available:true,installed:true,models:[],capabilities:{tools:true,approvals:true,plan:true,mcp:true}}];
      else if (path === '/onboarding' || path === '/onboarding/detect') body = {version:1,status:'configured',existing_agents:true,agent_id:1};
      else if (path === '/notifications/unread-count') body = {unread:0};
      else if (path === '/team') body = {team:null,agents:[{...bot,is_lead:false,state:"idle",delegation_enabled:false}],members:[],jobs:[],limits:{},enabled:false,lead_ready:{ok:false}};
      else if (path === '/integrations/composio') body = { configured: false, apps: [] };
      else if (path === '/integrations/connector') body = {providers:[],connections:[],oauth:[]};
      else if (path === '/local-browser/settings') {
        if (method === 'PUT') browserEnabled = req.postDataJSON().value;
        body = {setting:{key:'LOCAL_BROWSER_ENABLED',value:browserEnabled,effective_value:browserEnabled,source:'database',version:0},reason:missing ? 'Chrome or Chromium was not found on this computer. Install Google Chrome or your distribution’s Chromium. Playwright’s own browser download is not used by default.' : runtimeMissing ? 'The Python Playwright browser runtime is missing from this installation.' : null, warning:sandboxWarning ? "Chromium's own sandbox is unavailable with this browser; prefer Google Chrome or your distribution's Chromium" : null};
      }
      else if (path === '/folders') {
        if (loading) await new Promise(resolve => setTimeout(resolve, 500));
        if (failing) return route.fulfill({status:422,contentType:'application/json',body:JSON.stringify({detail:'Fixture folder unavailable'})});
        const current = url.searchParams.get('path') || '/home/person';
        if (method === 'POST') { created = true; body = row('New work', '/home/person/New work'); }
        else {
          let entries = current === '/home/person' ? [row('Documents', '/home/person/Documents'), row('.ssh','/home/person/.ssh',false), ...(created ? [row('New work','/home/person/New work')] : [])] : [];
          if (url.searchParams.get('hidden') !== 'true') entries = entries.filter(e => !e.name.startsWith('.'));
          entries = entries.filter(e => e.name.toLowerCase().includes((url.searchParams.get('search') || '').toLowerCase()));
          body = {...row(current.split('/').at(-1),current,current !== '/home/person' && !current.endsWith('.ssh')),home:'/home/person',parent:'/home/person',entries,truncated:false};
        }
      }
      else if (/\/(jobs|notifications|computers|approvals|activity|devices)$/.test(path)) body = [];
      return route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
    });
    const overflow = async () => { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false,`overflow ${width}`); checks++; };
    const taps = async scope => {
      await page.waitForTimeout(250);
      for (const target of await scope.locator('button:visible, summary:visible').all()) {
        const box = await target.boundingBox();
        assert.ok(box && box.height >= 44 && box.width >= 44,`tap ${await target.textContent()} ${JSON.stringify(box)} at ${width}`); checks++;
      }
    };
    await page.goto(`${origin}/chat?view=agents`);
    await page.getByRole('button',{name:'Edit',exact:true}).click({timeout:10000}).catch(async error => { console.error(await page.locator('body').innerText()); throw error; });
    await page.getByRole('button',{name:'Choose folder',exact:true}).click();
    let dialog = page.getByRole('dialog').last();
    await dialog.getByRole('button',{name:'Documents',exact:true}).waitFor();
    await taps(dialog); await overflow();
    await dialog.getByLabel('Show hidden folders').check();
    await dialog.getByText('.ssh',{exact:true}).waitFor(); checks++;
    await dialog.getByLabel('Search this folder').fill('nothing');
    await dialog.getByText('No matching folders',{exact:true}).waitFor(); checks++;
    await dialog.getByLabel('Search this folder').fill('Doc');
    await dialog.getByRole('button',{name:'Documents',exact:true}).click();
    await dialog.getByRole('button',{name:'Review folder access',exact:true}).click();
    await dialog.getByText('The bot can read files here. Editing, creating and deleting files require your approval.').waitFor();
    await taps(dialog); await overflow();
    await dialog.getByRole('button',{name:'Use this folder',exact:true}).focus(); await page.keyboard.press('Enter');
    await page.getByText('Folder selected',{exact:true}).waitFor(); checks++;
    await page.getByRole('button',{name:'Choose folder',exact:true}).click();
    dialog = page.getByRole('dialog').last();
    await dialog.getByText('Recent folders',{exact:true}).click();
    await dialog.getByRole('button',{name:'/home/person/Documents',exact:true}).waitFor(); checks++;
    await dialog.getByLabel('New folder name').fill('New work');
    await dialog.getByRole('button',{name:'New folder',exact:true}).click();
    await dialog.getByText('Folder created',{exact:true}).waitFor();
    assert.ok(mutations.some(m => m.path === '/folders' && m.body.name === 'New work')); checks++;
    failing = true;
    await dialog.getByRole('button',{name:'Home',exact:true}).click();
    await dialog.getByText('Fixture folder unavailable',{exact:true}).waitFor(); checks++;
    failing = false; loading = true;
    await dialog.getByRole('button',{name:'Retry',exact:true}).click();
    await dialog.getByText('Reading folders…',{exact:true}).waitFor(); checks++;
    await dialog.getByRole('button',{name:'Documents',exact:true}).waitFor(); loading = false;
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
    const local = page.getByRole('region',{name:'Browser on this computer',exact:true});
    await local.getByRole('switch').check();
    await local.getByRole('button',{name:'Clear this bot’s browser data',exact:true}).click();
    dialog = page.getByRole('dialog').last();
    await dialog.getByRole('button',{name:'Clear this bot’s browser data',exact:true}).click();
    await local.getByText('Browser data cleared',{exact:true}).waitFor(); checks++;
    await taps(local); await overflow();
    await page.goto(`${origin}/settings`);
    const global = page.getByRole('region',{name:'Browser on this computer',exact:true});
    await global.getByRole('switch').click();
    await global.getByText('Browser setting saved',{exact:true}).waitFor();
    assert.equal(browserEnabled,false); assert.equal(await global.getByRole('switch').isChecked(),false); checks++;
    missing = true; await page.reload();
    await global.getByText('Chrome or Chromium was not found on this computer. Install Google Chrome or your distribution’s Chromium. Playwright’s own browser download is not used by default.').waitFor();
    assert.ok(await global.getByRole('switch').isDisabled()); checks++;
    await taps(global); await overflow();
    missing = false; runtimeMissing = true; await page.reload();
    await global.getByText('The Python Playwright browser runtime is missing from this installation.').waitFor();
    assert.ok(await global.getByRole('switch').isDisabled()); checks++;
    await taps(global); await overflow();
    runtimeMissing = false; sandboxWarning = true; await page.reload();
    await global.getByText("Chromium's own sandbox is unavailable with this browser; prefer Google Chrome or your distribution's Chromium").waitFor();
    assert.ok(await global.getByRole('switch').isEnabled()); checks++;
    await taps(global); await overflow();
    assert.deepEqual(errors, [], `page errors at ${width}px`); checks++;
    await context.close();
  }
  console.log(`${checks} assertions passed across 320, 390 and 1440 px`);
} finally { await browser.close(); }
