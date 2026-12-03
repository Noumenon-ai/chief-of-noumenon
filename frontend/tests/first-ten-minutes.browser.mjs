// Built UI, isolated APIs and no external connections. Run at desktop and phone widths in both languages.
import assert from 'node:assert/strict';
import { chromium } from '../../desktop/node_modules/playwright/index.mjs';
const origin = process.env.CONTROL_ROOM_URL || 'http://127.0.0.1:3935';
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-background-networking']});
const stamp='2026-12-01T12:00:00Z';
const bot={id:1,name:'Chief',provider:'claude',approval_mode:'ask',archived_at:null,memory_enabled:false,instructions:'',workspace_path:'/fixture',created_at:stamp,updated_at:stamp};
const thread={id:1,agent_id:1,title:'First steps',provider:'claude',session_state:'active',last_seq:0,active_turn_id:null,archived_at:null,created_at:stamp,updated_at:stamp,turns:[],computer:null};
const names=['summarize','editor','explain','step-by-step','pressure-test','humanize','extra-helpful','skill-maker'];
const labels={en:{ideas:'Ideas',starters:'Starter skills',preview:'Preview',add:'Add',added:'Already added',safety:'Before you connect',got:'Got it',safe:'Staying safe',cheat:'Cheat sheet',shortcuts:'Keyboard shortcuts',local:'Use my own credentials instead',connect:'Connect',save:'Save and continue'},he:{ideas:'רעיונות',starters:'מיומנויות להתחלה',preview:'תצוגה מקדימה',add:'הוספה',added:'כבר נוספה',safety:'לפני שמחברים',got:'הבנתי',safe:'שומרים על בטיחות',cheat:'דף עזר',shortcuts:'קיצורי מקלדת',local:'שימוש בפרטי כניסה משלי במקום',connect:'חיבור',save:'שמירה והמשך'}};
let checks=0;
async function fits(page) {assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no horizontal page scroll');checks++;}
try {
  for(const width of [1280,390]) for(const language of ['en','he']) {
    const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
    await context.addInitScript(language=>localStorage.setItem('od-language',language),language);
    console.log(`Checking ${width}px ${language}`);
    const page=await context.newPage(),writes=[],errors=[]; const text=labels[language];
    let configured=false,hasMessage=false;const saved=new Map();
    page.on('pageerror',e=>errors.push(e.message));
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),method=req.method();
      if(url.origin!==origin) return route.abort();
      if(!url.pathname.startsWith('/api/v1/')) return route.continue();
      const path=url.pathname.slice(7); let body={};
      if(method!=='GET') writes.push({path,body:req.postData()?req.postDataJSON():null});
      if(path==='/auth/status') body={configured:true,owner_configured:true,signed_in:true};
      else if(path==='/auth/session') body={kind:'browser',scopes:['admin','chat'],csrf_token:'fixture'};
      else if(path==='/onboarding'||path==='/onboarding/detect') body={version:1,status:'configured',existing_agents:true,agent_id:1};
      else if(path==='/agents') body=[bot];
      else if(path==='/agents/1') body=bot;
      else if(path==='/threads') body=[thread];
      else if(path==='/threads/1') body={...thread,last_seq:hasMessage?1:0};
      else if(path.endsWith('/events/stream')) return route.fulfill({contentType:'text/event-stream',body:hasMessage?`data: ${JSON.stringify({seq:1,type:'turn.started',thread_id:1,turn_id:1,ts:stamp,data:{prompt_text:'A real request'}})}\n\n`:''});
      else if(path.endsWith('/events')) body={events:hasMessage?[{seq:1,type:'turn.started',thread_id:1,turn_id:1,ts:stamp,data:{prompt_text:'A real request'}}]:[],has_more:false};
      else if(path==='/agents/1/skills/catalog/starters') body=names.map(name=>({name,title:language==='he'?'מיומנות '+name:name,description:language==='he'?'הוראות לדוגמה':'Example instructions',body:language==='he'?'1. בדקו את המקור.\n2. סכמו.\n3. אמתו עובדות.\n4. בקשו אישור לשינויים.':'1. Read the source.\n2. Summarize it.\n3. Check facts.\n4. Ask before changes.',added:saved.has(name)}));
      else if(path.startsWith('/agents/1/skills/catalog/starters/')) {
        const name=path.split('/').at(-1);assert.equal(url.searchParams.get('language'),language);checks++;
        if(saved.has(name)) return route.fulfill({status:409,json:{detail:{error_code:'skill_exists',message:'Already exists'}}});
        body={name,description:'Saved starter',body:'Owner copy',enabled:true,source:'starter:'+name,warnings:[],redacted:0};saved.set(name,body);
      }
      else if(path==='/agents/1/skills') body=[...saved.values()];
      else if(path==='/engines') body=[{id:'claude',label:'Claude',kind:'cli',available:true,installed:true,signed_in:true,models:[],capabilities:{tools:true,approvals:true,mcp:true}}];
      else if(path==='/team') body={team:{id:1,lead_agent_id:1},agents:[{...bot,is_lead:true,state:'idle',delegation_enabled:false}],members:[],jobs:[],limits:{},enabled:true,lead_ready:{ok:true}};
      else if(path==='/local/status') body={enabled:true,available:true,tools_enabled:true};
      else if(path==='/local/sandbox') body={protected:true};
      else if(path==='/notifications/unread-count') body={unread:0};
      else if(path.startsWith('/attention/away')) body={items:[],total:0,more:0,counts:{}};
      else if(path.endsWith('/computer')) return route.fulfill({status:404,json:{}});
      else if(path==='/integrations/composio') body={configured,apps:[]};
      else if(path==='/integrations/composio/catalog') body={source:'composio',complete:true,stale:false,error:null,total:1,next_cursor:null,categories:[],apps:[{app:'gmail',name:'Gmail',description:'Mail',categories:[],icon:null,connection:'managed',agent_actions:'curated',curated_tools:[]}]};
      else if(path==='/integrations/composio/route/gmail') body={route:configured?'composio':'setup',reason:configured?'own_credentials':'key_required'};
      else if(path==='/integrations/composio/key') {configured=true;body={configured,apps:[]};}
      else if(path==='/integrations/composio/connect') body={redirect_url:'https://connect.composio.dev/link/fixture',account_id:'ca_fixture',expires_in_seconds:600};
      else if(path==='/integrations/connector') body={providers:[{service:'gmail',displayName:'Gmail',description:'Mail',authTypes:['oauth2'],category:'Communication'}],connections:[],oauth:[{service:'gmail',configured:false,callbackUrl:origin+'/callback',defaultScopes:[]}]};
      else if(/\/(skills|rooms|approvals|computers|notifications|accounts|jobs|devices)$/.test(path)) body=[];
      return route.fulfill({json:body});
    });
    await page.goto(origin+'/chat/?thread=1');
    const shelf=page.getByRole('region',{name:text.ideas}),box=page.locator('.chat-composer textarea');
    // A phone shows three ideas first; "More ideas" brings the shelf.
    if(width<=720){await page.locator('.chat-more-ideas').waitFor();assert.equal(await shelf.count(),0);assert.equal(await page.locator('.chat-starters button').count(),3);await page.locator('.chat-more-ideas').click();}
    await shelf.waitFor();assert.equal(await shelf.getByRole('button').count(),8);checks++;
    const idea=shelf.getByRole('button').nth(4),prompt=await idea.innerText();await idea.focus();await page.keyboard.press('Enter');
    assert.equal(await box.inputValue(),prompt);assert.equal(await box.evaluate(el=>el===document.activeElement),true);
    assert.equal(await box.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),prompt.match(/\[[^\]]+\]/)[0]);
    assert.equal(writes.filter(w=>w.path.endsWith('/turns')).length,0);checks+=4;await fits(page);
    await box.fill('typing');await page.keyboard.press('/');assert.equal(await box.inputValue(),'typing/');checks++;
    await box.evaluate(el=>el.blur());await page.keyboard.press('/');assert.equal(await box.evaluate(el=>el===document.activeElement),true);assert.equal(await box.inputValue(),'typing/');checks+=2;
    hasMessage=true;await page.reload();await page.locator('#conversation').getByText('A real request',{exact:true}).waitFor();assert.equal(await shelf.count(),0);checks++;
    await page.goto(origin+'/chat/?thread=1&panel=skills');
    const starters=page.getByRole('region',{name:text.starters});await starters.getByRole('button',{name:text.preview,exact:true}).first().waitFor();
    assert.equal(await starters.locator('li').count(),8);checks++;await fits(page);
    await starters.getByRole('button',{name:text.preview,exact:true}).first().click();
    const preview=page.getByRole('dialog').last();await preview.getByText(/1\./).waitFor();assert.equal(saved.size,0);checks++;await fits(page);
    await preview.getByRole('button',{name:text.add,exact:true}).click();await starters.getByRole('button',{name:text.added,exact:true}).waitFor();
    assert.equal(saved.get('summarize').enabled,true);assert.equal(saved.get('summarize').source,'starter:summarize');assert.equal(await starters.getByRole('button',{name:text.added,exact:true}).isDisabled(),true);checks+=3;assert.equal(await page.getByRole('checkbox').first().isChecked(),true);checks++;
    await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});assert.equal(await page.getByRole('dialog').count(),0);checks++;
    await page.goto(origin+'/apps/');await page.getByRole('heading',{name:'Gmail',exact:true}).waitFor().catch(async error=>{console.log(await page.locator('body').innerText(),errors);throw error;});
    // Local form is usable while the safety reminder remains undismissed.
    await page.getByRole('button',{name:text.local,exact:true}).first().click();
    const dialog=page.getByRole('dialog');await dialog.getByRole('region',{name:text.safety}).waitFor();
    assert.ok(await dialog.locator('input:enabled').count());checks++;await fits(page);
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:text.connect,exact:true}).first().click();
    await dialog.getByRole('region',{name:text.safety}).waitFor();
    await dialog.locator('input[type=password]').fill('ak_fixture_secret');
    const connected=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/v1/integrations/composio/connect');
    await dialog.getByRole('button',{name:text.save,exact:true}).click();
    await connected;await dialog.waitFor({state:'hidden'});
    await page.getByRole('region',{name:text.safety}).waitFor();
    assert.equal(writes.filter(w=>w.path==='/integrations/composio/connect').length,1);checks++;
    await page.getByRole('button',{name:text.got,exact:true}).click();assert.equal(await page.getByRole('region',{name:text.safety}).count(),0);checks++;
    await page.reload();await page.getByRole('heading',{name:'Gmail',exact:true}).waitFor();
    await page.getByRole('button',{name:text.local,exact:true}).first().click();await dialog.locator('input').first().waitFor();assert.equal(await dialog.getByRole('region',{name:text.safety}).count(),0);checks++;
    await page.keyboard.press('Escape');await page.getByRole('button',{name:text.safe,exact:true}).click();await page.getByRole('region',{name:text.safety}).waitFor();await fits(page);
    await page.goto(origin+'/settings/');await page.locator('a:visible').filter({hasText:text.cheat}).first().click();await page.getByRole('heading',{name:text.shortcuts,exact:true}).waitFor();
    assert.match(await page.locator('main').innerText(),/Escape/);assert.match(await page.locator('main').innerText(),/Shift \+ Enter/);checks+=2;await fits(page);
    assert.deepEqual(errors,[]);checks++;
    await context.close();
  }
  console.log(`${checks} first-ten-minutes browser assertions passed (1280/390, English/Hebrew).`);
} finally {await browser.close();}
