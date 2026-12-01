// Real UI with isolated API fixtures; no providers or external requests.
import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright/index.mjs';
const origin = process.env.ROLES_URL || 'http://127.0.0.1:3935';
const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH, args:['--no-sandbox','--disable-background-networking'] });
const config = {title:'Inbox manager',duties:['Triage granted mail'],timezone:'UTC',days:[1,2,3,4,5],any_time:false,start:'09:00',end:'17:00',checkin_kind:'interval',checkin_spec:{every_minutes:60},report_frequency:'daily',report_day:5,report_time:'17:00',max_items:3};
const base = {agent_id:1,agent_name:'Inbox',config,status:'off',next_checkin:null,open_count:0,waiting_count:0,last_report_thread_id:12,checkin_summary:'Every 60 minutes'};
let checks=0;
try {
for (const width of [320,390,1440]) {
  const context=await browser.newContext({viewport:{width,height:1000}}), page=await context.newPage();
  const pageErrors=[]; page.on("pageerror", error => pageErrors.push(error.message));
  let role=null, items=[], error=false, delay=false, running=false, scope='admin'; const writes=[];
  await context.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url());
    if(url.origin!==origin) return route.abort();
    if(!url.pathname.startsWith('/api/v1/')) return route.continue();
    const path=url.pathname.slice(7), method=req.method(); let body={};
    if(method!=='GET') writes.push({path,method,body:req.postDataJSON()});
    if(path==='/auth/status') body={configured:true,owner_configured:true,signed_in:true,desktop:false};
    else if(path==='/auth/session') body={kind:'browser',scopes:[scope,'chat'],csrf_token:'fixture'};
    else if(path==='/onboarding'||path==='/onboarding/detect') body={version:1,status:'configured',existing_agents:true,agent_id:1};
    else if(path.startsWith('/attention/away')) body={items:[],total:0,more:0,counts:{}};
    else if(path==='/agents') body=[{id:1,name:'Inbox',provider:'claude',approval_mode:'ask',instructions:'',archived_at:null}];
    else if(path==='/agent-tests/agent/1') body=null;
    else if(path==='/local-browser/settings') body={setting:{effective_value:false,source:'default',version:0},reason:null};
    else if(path==='/agents/1/browser') body={enabled:false,available:false};
    else if(path==='/roles') {if(delay) await new Promise(r=>setTimeout(r,500));if(error) return route.fulfill({status:500,json:{detail:'Failed'}});body=role?[role]:[];}
    else if(path==='/roles/presets') body={Inbox:config};
    else if(path==='/roles/1'&&method==='PUT') {role={...(role??base),config:req.postDataJSON()};body=role;}
    else if(path==='/roles/1') body=role;
    else if(path==='/roles/1/status') {const data=req.postDataJSON();role={...role,status:data.status};body=role;}
    else if(path==='/roles/1/check-in'||path==='/roles/1/report') {if(running) return route.fulfill({status:409,json:{detail:'This job already has a run in progress. Wait for it to finish.'}});running=true;body={id:1,state:'queued'};}
    else if(path==='/roles/1/items'&&method==='POST') {items.push({id:1,title:req.postDataJSON().title,column_key:'backlog',priority:'normal',revision:1});body=items[0];}
    else if(path==='/roles/1/items') body=items;
    else if(path==='/roles/1/items/1') {items[0]={...items[0],...req.postDataJSON()};body=items[0];}
    else if(path==='/team') body={team:{id:1,lead_agent_id:1},agents:[],members:[],jobs:[],limits:{},enabled:true,lead_ready:{ok:true}};
    else if(path==='/local/status') body={enabled:true,available:true,tools_enabled:true};
    else if(path==='/local/sandbox') body={protected:true};
    else if(path==='/notifications/unread-count') body={unread:0};
      else if (path === '/integrations/composio') body = { configured: false, apps: [] };
    else if(path==='/integrations/connector') body={providers:[],connections:[],oauth:[]};
    else if(path.endsWith('/events/stream')) return route.fulfill({contentType:'text/event-stream',body:''});
    else if(/\/(threads|engines|rooms|notifications|jobs|skills|accounts|activity)$/.test(path)) body=[];
    return route.fulfill({json:body});
  });
  const overflow=async()=>{assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`overflow at ${width}`);checks++;};
  const taps=async(scope)=>{for(const b of await scope.locator('button:visible,select:visible,input:not([type=checkbox]):visible,summary:visible').all()){const box=await b.boundingBox();assert.ok(box&&box.width>=44&&box.height>=44,`tap ${await b.getAttribute('aria-label')??await b.innerText()}: ${JSON.stringify(box)}`);}checks++;};
  delay=true;
  await page.goto(origin+'/chat?view=roles');
  await page.getByText('Loading jobs…',{exact:true}).waitFor(); checks++;delay=false;
  await page.getByText('No standing jobs yet. Add a job in bot settings.').waitFor();checks++;
  error=true;await page.getByRole('button',{name:'Retry',exact:true}).click();await page.getByRole('alert').filter({hasText:'Could not load or save'}).waitFor();checks++;
  error=false;role={...base};await page.getByRole('button',{name:'Retry',exact:true}).click();
  const overview=page.getByRole('region',{name:'Team at work',exact:true});
  await overview.getByRole('switch',{name:'Job status'}).click();
  assert.equal(writes.filter(w=>w.path.endsWith('/status')).length,0);checks++;
  await page.getByRole('button',{name:'Confirm and turn on'}).focus();await page.keyboard.press('Enter');
  await page.getByRole('switch').filter({hasText:'On'}).waitFor();assert.equal(writes.filter(w=>w.path.endsWith('/status'))[0].body.confirmed,true);checks++;
  await page.getByRole('switch').click();await page.getByRole('switch').filter({hasText:'Paused'}).waitFor();checks++;
  await page.getByRole('button',{name:'Job',exact:true}).click();
  const job=page.getByRole('region',{name:'Job',exact:true});
  for (const action of ['Check in now','Report now']) {
    running=false;
    await job.getByRole('button',{name:action,exact:true}).click();
    await job.getByRole('status').filter({hasText:'Run queued.'}).waitFor();checks++;
    await job.getByRole('button',{name:action,exact:true}).click();
    await job.getByRole('alert').filter({hasText:'already has a run'}).waitFor();checks++;
  }
  await job.getByLabel('New to-do',{exact:true}).fill('A task with a long title '.repeat(6));await job.getByRole('button',{name:'Add to Backlog'}).click();await job.getByRole('heading',{name:'Backlog',exact:true}).waitFor();checks++;
  await job.getByLabel(/^Priority for/).selectOption('high');await page.getByText('Job updated.',{exact:true}).waitFor();checks++;
  await job.locator('summary').click();await job.getByLabel('Job title',{exact:true}).fill('Inbox keeper');await job.getByRole('button',{name:'Save job'}).click();await page.getByText('Job saved. Status unchanged.').waitFor();checks++;
  assert.equal(role.status,'paused');checks++;
  await job.getByRole('switch').click();await job.getByRole('button',{name:'Confirm and turn on'}).click();
  await job.getByRole('switch').filter({hasText:'On'}).waitFor();
  await job.getByRole('button',{name:'Save job',exact:true}).click();await job.getByText('Job saved. Status unchanged.').waitFor();
  assert.equal(role.status,'on');checks++;
  await job.getByRole('button',{name:'Turn off',exact:true}).click();
  await job.getByText('This job is Off. Turn it on before running it.').waitFor();
  assert.equal(await job.getByRole('button',{name:'Check in now'}).isDisabled(),true);
  assert.equal(await job.getByRole('button',{name:'Report now'}).isDisabled(),true);checks++;
  await overflow();await taps(job);
  role=null;
  const activations=writes.filter(w=>w.path.endsWith('/status')).length;
  await page.goto(origin+'/chat?view=agents');
  await page.getByRole('button',{name:'Edit',exact:true}).first().click();
  await page.getByRole('tab',{name:'Job',exact:true}).click();
  await page.getByRole('button',{name:'Apply Inbox manager preset'}).click();
  await page.getByText('Job saved. Status unchanged.').waitFor();
  assert.equal(role.status,'off');assert.equal(writes.filter(w=>w.path.endsWith('/status')).length,activations);checks++;
  await overflow();
  scope='chat';await page.goto(origin+'/chat?view=roles');await page.getByRole('button',{name:'Job',exact:true}).click();await page.getByText('Bot management access is required to change job settings.').waitFor();assert.equal(await page.getByRole('switch').first().isDisabled(),true);assert.equal(await page.getByRole('button',{name:'Check in now'}).count(),0);assert.equal(await page.getByRole('button',{name:'Report now'}).count(),0);checks++;
  await overflow();
  assert.deepEqual(pageErrors,[],`browser errors at ${width}`);checks++;
  await context.close();
}
console.log(`${checks} role browser checks passed (320, 390, 1440)`);
} finally {await browser.close();}
