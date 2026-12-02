import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import * as React from 'react';
import { translate } from './i18n.ts';
import * as helpers from './first-ten-minutes.ts';
import { firstMessages, firstHebrew } from './locales/first-ten-minutes.ts';
import { SETTINGS_PAGES } from './settings-nav.ts';
const require = createRequire(import.meta.url);
const button = props => React.createElement('button', props);
function load(file, extra = {}, globals = {}) {
  const output = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const componentModule = {exports:{}};
  const mocks = {'@/lib/use-i18n':{useT:()=>key=>translate('en',key)}, '@/lib/first-ten-minutes':helpers, '@/components/ui/Button':{Button:button}, ...extra};
  vm.runInNewContext(output, {module:componentModule, exports:componentModule.exports, require:key=>key in mocks?mocks[key]:require(key), ...globals});
  return componentModule.exports;
}
function nodes(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(nodes);
  return [node,...nodes(node.props?.children)];
}
const {IdeasShelf} = load('../components/chat/IdeasShelf.tsx');
test('ideas insert translated text through the draft callback, never send, and hide after any message', () => {
  const drafts=[];
  const tree=IdeasShelf({messageCount:0,typing:false,loading:false,onChoose:text=>drafts.push(text),onSend:()=>assert.fail('must not send')});
  const buttons=nodes(tree).filter(n=>n.type==='button');
  assert.equal(buttons.length,8);
  buttons[0].props.onClick();
  assert.deepEqual(drafts,[firstMessages['first.idea1']]);
  for(const props of [{messageCount:1},{typing:true},{loading:true}]) assert.equal(IdeasShelf({messageCount:0,typing:false,loading:false,onChoose:()=>{},...props}),null);
});
test('ideas focus and select only the first bracket in English and Hebrew', () => {
  for(const locale of ['en','he']) for(const key of helpers.IDEA_KEYS) {
    const value=translate(locale,key), match=/\[[^\]]+\]/.exec(value); let focused=false, selection;
    helpers.focusIdea({value,focus(){focused=true;},setSelectionRange(...range){selection=range;}});
    assert.equal(focused,true); assert.deepEqual(selection,[match.index,match.index+match[0].length]);
  }
});
test('slash never steals typing, modifiers, composition or dialog input', () => {
  const event={key:'/',defaultPrevented:false,isComposing:false,ctrlKey:false,metaKey:false,altKey:false,shiftKey:false};
  assert.equal(helpers.shouldFocusMessage(event,false,false),true);
  assert.equal(helpers.shouldFocusMessage(event,true,false),false);
  assert.equal(helpers.shouldFocusMessage(event,false,true),false);
  for(const flag of ['defaultPrevented','isComposing','ctrlKey','metaKey','altKey','shiftKey']) assert.equal(helpers.shouldFocusMessage({...event,[flag]:true},false,false),false);
  assert.equal(helpers.shouldFocusMessage({...event,key:'n',ctrlKey:true},false,false),false);
});
function safetyHarness(storage) {
  return load('../components/ConnectionSafety.tsx', {react:{...React,useSyncExternalStore:(_subscribe,snapshot)=>snapshot()}}, {window:{localStorage:storage}}).ConnectionSafety;
}
test('safety shows until Got it, remembers across mounts, and reopens on request', () => {
  const data=new Map(), storage={getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)};
  const Safety=safetyHarness(storage);
  const tree=Safety({}); assert.ok(tree);
  assert.equal(nodes(tree).filter(n=>n.type==='li').length,5);
  nodes(tree).find(n=>n.type===button).props.onClick();
  assert.equal(Safety({}),null);
  assert.equal(safetyHarness(storage)({}),null);
  let closed=false;
  const reopened=Safety({reopen:true,onDismiss:()=>{closed=true;}});
  assert.ok(reopened); nodes(reopened).find(n=>n.type===button).props.onClick(); assert.equal(closed,true);
});
test('safety storage failures are guarded and dismissal still works in this session', () => {
  const fail=()=>{throw Error('blocked');};
  assert.equal(helpers.safetyDismissed(fail),false); assert.equal(helpers.dismissSafety(fail),false);
  const Safety=safetyHarness({getItem:fail,setItem:fail});
  const tree=Safety({}); nodes(tree).find(n=>n.type===button).props.onClick(); assert.equal(Safety({}),null);
});
test('one-tap starts connecting while safety is undismissed', async () => {
  let connected=0,navigated=0;
  const {OneTapConnect}=load('../components/OneTapConnect.tsx', {
    react:{...React,useState:initial=>[initial,()=>{}],useRef:value=>({current:value}),useEffect:()=>{}},
    './ConnectionSafety':{ConnectionSafety:()=>null},
    '@/components/AuthGate':{useSession:()=>({session:{scopes:['admin']}})},
    '@/components/ui/Input':{Input:()=>null},'@/components/ui/Dialog':{Dialog:()=>null},'@/components/LocalApps':{LocalApps:()=>null},
    '@/lib/api':{request:async()=>({route:'composio'}),api:{connectComposioApp:async()=>{connected++;return {redirect_url:'https://fixture.invalid',expires_in_seconds:60};}}},
    '@/lib/connected-apps':{reservePage:()=>({cancel(){},navigate:async()=>{navigated++;}})},
  },{window:{open(){}}});
  const tree=OneTapConnect({provider:'gmail'});
  nodes(tree).find(n=>n.type===button).props.onClick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(connected,1);assert.equal(navigated,1);
});
test('Apps retains a quiet reopen control and cheat sheet is in Settings navigation', () => {
  const source=readFileSync(new URL('../components/AppsApp.tsx',import.meta.url),'utf8');
  assert.match(source,/onClick=\{\(\) => setSafetyOpen\(true\)\}/);
  assert.match(source,/<ConnectionSafety reopen/);
  assert.ok(SETTINGS_PAGES.some(p=>p.href==='/settings/cheat-sheet/'));
});
test('every first-ten-minutes string has Hebrew and English, with translated brackets', () => {
  assert.deepEqual(Object.keys(firstMessages),Object.keys(firstHebrew));
  for(const key of Object.keys(firstMessages)) {
    assert.equal(translate('he',key),firstHebrew[key]);
    assert.equal(translate('en',key),firstMessages[key]);
  }
});

test('Settings dynamic labels and phone navigation include the cheat sheet', () => {
  for (const locale of ['en', 'he']) {
    assert.equal(translate(locale, 'settings.nav.cheat-sheet'), translate(locale, 'Cheat sheet'));
    assert.notEqual(translate(locale, 'settings.summary.cheat-sheet'), 'settings.summary.cheat-sheet');
  }
  assert.match(readFileSync(new URL('../components/settings/PhoneSettingsMenu.tsx',import.meta.url),'utf8'), /"Cheat sheet", "\/settings\/cheat-sheet\/"/);
});
