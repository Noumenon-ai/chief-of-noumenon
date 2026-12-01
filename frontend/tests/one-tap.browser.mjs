// Static-export UI, with every provider/API request intercepted and no external traffic.
import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright/index.mjs';
const origin = process.env.CONTROL_ROOM_URL || 'http://127.0.0.1:3935';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--disable-background-networking'] });
const stamp = '2026-11-30T12:00:00Z';
const bot = {id:7,name:'Mail helper',provider:'claude',approval_mode:'ask',archived_at:null,instructions:'',workspace_path:'/fixture',connector_scopes:{},connector_account_scopes:{}};
const thread = {id:1,agent_id:1,title:'Connect',provider:'claude',session_state:'active',last_seq:1,active_turn_id:null,archived_at:null,created_at:stamp,updated_at:stamp,turns:[],computer:null};
const card = {seq:1,type:'chat.card',thread_id:1,turn_id:null,ts:stamp,data:{id:'a'.repeat(32),kind:'connect',provider:'gmail',name:'Gmail',agent_id:7}};
const catalog = {source:'composio',complete:true,stale:false,error:null,total:1,next_cursor:null,categories:[],apps:[{app:'gmail',name:'Gmail',description:'Mail',categories:[],icon:null,connection:'managed',agent_actions:'curated',curated_tools:[]}]};
let checks=0;
async function fits(page, target=page.locator('body')) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true,'no page overflow'); checks++;
  for(const button of await target.locator('button:visible').all()) {
    const box=await button.boundingBox();
    assert.ok(box.height>=44 && box.width>=44,`tap height: ${await button.innerText()} (${box.height})`); checks++;
  }
}
try {
  for(const width of [320,390,1440]) {
    const context=await browser.newContext({viewport:{width,height:1000},serviceWorkers:'block',reducedMotion:'reduce'}), page=await context.newPage();
    let configured=false, active=false, fail=false, routeKind='composio'; const writes=[],errors=[],logs=[];
    page.on('pageerror',e=>errors.push(e.message)); page.on('console',e=>logs.push(e.text()));
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin==='https://connect.composio.dev') { active=true; return route.fulfill({status:302,headers:{location:origin+'/apps/?connected=1'}}); }
      if(url.origin!==origin) return route.abort();
      if(!url.pathname.startsWith('/api/v1/')) return route.continue();
      const path=url.pathname.slice(7),method=req.method(); let body={};
      if(method!=='GET') writes.push({path,body:req.postDataJSON()});
      if(path==='/auth/status') body={configured:true,owner_configured:true,signed_in:true,desktop:false};
      else if(path==='/auth/session') body={kind:'browser',scopes:['admin','chat'],csrf_token:'PRIVATE_MARKER'};
      else if(path==='/onboarding'||path==='/onboarding/detect') body={version:1,status:'configured',existing_agents:true,agent_id:1};
      else if(path==='/integrations/composio') body={configured,apps:[]};
      else if(path==='/integrations/composio/catalog') body=catalog;
      else if(path==='/integrations/composio/route/gmail') body={route:configured?routeKind:'setup',reason:configured?'own_credentials':'key_required'};
      else if(path==='/integrations/composio/key') {assert.equal(req.postDataJSON().api_key,'ak_PRIVATE_MARKER');configured=true;body={configured,apps:[]};}
      else if(path==='/integrations/composio/connect') {
        assert.equal(req.postDataJSON().return_origin,origin);checks++;
        if(fail) return route.fulfill({status:502,json:{detail:{message:'Unavailable'}}});
        body={redirect_url:'https://connect.composio.dev/link/fixture',account_id:'ca_1',expires_in_seconds:600};
      }
      else if(path==='/integrations/composio/accounts') body=active?[{id:'ca_1',toolkit:'gmail',alias:'Work',status:'ACTIVE'}]:[];
      else if(path==='/integrations/connector') body={providers:[{service:'gmail',displayName:'Gmail',description:'Mail',authTypes:['oauth2'],category:'Communication'}],connections:[],oauth:[{service:'gmail',configured:false,callbackUrl:origin+'/callback',defaultScopes:[]}]};
      else if(path==='/agents') body=[{...bot,id:1,name:'Chief'},bot];
      else if(path==='/agents/7') {if(method==='PUT') Object.assign(bot,req.postDataJSON());body=bot;}
      else if(path==='/agents/1') body={...bot,id:1,name:'Chief'};
      else if(path==='/threads') body=[thread];
      else if(path==='/threads/1') body=thread;
      else if(path.endsWith('/events/stream')) return route.fulfill({contentType:'text/event-stream',body:`data: ${JSON.stringify(card)}\n\n`});
      else if(path.endsWith('/events')) body={events:[card],has_more:false};
      else if(path.includes('/cards/')) body={answered:true};
      else if(path==='/engines') body=[{id:'claude',label:'Claude',kind:'cli',available:true,installed:true,signed_in:true,models:[],capabilities:{tools:true,approvals:true,mcp:true}}];
      else if(path==='/team') body={team:{id:1,lead_agent_id:1},agents:[{...bot,is_lead:false,state:"idle",delegation_enabled:false}],members:[],jobs:[],limits:{},enabled:true,lead_ready:{ok:true}};
      else if(path==='/local/status') body={enabled:true,available:true,tools_enabled:true};
      else if(path==='/local/sandbox') body={protected:true};
      else if(path==='/notifications/unread-count') body={unread:0};
      else if(path.startsWith('/attention/away')) body={items:[],total:0,more:0,counts:{}};
      else if(path==='/agents/1/computer') return route.fulfill({status:404,json:{}});
      else if(/\/(skills|rooms|approvals|computers|notifications|accounts|jobs|devices)$/.test(path)) body=[];
      return route.fulfill({json:body});
    });
    // No key: a card opens guided setup and saving resumes its original Gmail action.
    await page.goto(origin+'/chat/?thread=1'); const connect=page.getByTestId('chat-connect'); await connect.waitFor();
    await connect.getByRole('button',{name:'Connect',exact:true}).click();
    const dialog=page.getByRole('dialog'); await dialog.getByText('Set up one-tap connections',{exact:true}).waitFor();
    assert.equal(await dialog.locator('input').count(),1);checks++;
    assert.match(await dialog.innerText(),/Never paste it in chat/);checks++;
    await fits(page,dialog);
    await dialog.locator('input').fill('ak_PRIVATE_MARKER'); await dialog.getByRole('button',{name:'Save and continue'}).click();
    await connect.getByRole('button',{name:'Save access and continue'}).waitFor();
    assert.equal(writes.filter(w=>w.path.startsWith('/agents/')).length,0);checks++;
    await fits(page,connect);
    await connect.getByRole('button',{name:'Save access and continue'}).click(); await page.getByTestId('answered-card').waitFor();
    const grant=writes.find(w=>w.path==='/agents/7'); assert.deepEqual(grant.body.connector_account_scopes.gmail,['ca_1']);checks++;
    assert.equal(writes.find(w=>w.path.includes('/cards/')).body.integration,'composio');checks++;
    assert.ok(!JSON.stringify(logs).includes('ak_PRIVATE_MARKER'));checks++;
    // Apps with key: one tap opens hosted sign-in without a credential dialog; retry is available on error.
    active=false; await page.goto(origin+'/apps/');
    await page.getByRole('heading',{name:'Gmail',exact:true}).waitFor();
    assert.match(await page.locator('main').innerText(),/Composio stores the app sign-in/); checks++;
    await fits(page,page.locator('main'));
    fail=true; await page.getByRole('button',{name:'Connect',exact:true}).click(); await page.getByRole('alert').filter({hasText:'Could not connect'}).waitFor();
    fail=false; await page.getByRole('button',{name:'Connect',exact:true}).click(); await page.getByRole('button',{name:'Disconnect Work',exact:true}).waitFor();
    assert.equal(await page.getByRole('dialog').count(),0); checks++;
    // Unsupported managed sign-in explains the local fallback, preserving the advanced Google form.
    active=false;routeKind='local';await page.reload();await page.getByRole('button',{name:'Connect',exact:true}).click();
    await dialog.getByTestId('google-app-setup').waitFor();assert.match(await dialog.innerText(),/does not provide managed sign-in/);checks++;
    await fits(page,dialog);
    assert.deepEqual(errors,[]);checks++;
    await context.close();
  }
  console.log(`${checks} one-tap browser assertions passed (320/390/1440).`);
} finally { await browser.close(); }
