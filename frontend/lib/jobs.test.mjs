import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as markdown from './markdown.ts';
import { translate } from './i18n.ts';
import { applyEvent, emptyTranscript, workspaceJobForTurn } from './transcript.ts';
import { isLatestAssistantMessage } from './reactions.ts';

const require = createRequire(import.meta.url);
function component(file, substitutes) {
  const compiled = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const componentModule = { exports: {} };
  new Function('require', 'module', 'exports', compiled)(name => name in substitutes ? substitutes[name] : require(name), componentModule, componentModule.exports);
  return componentModule.exports;
}
const Markdown = component('../components/chat/Markdown.tsx', {
  '@/lib/markdown': markdown, '@/lib/clipboard': {}, '@/lib/api': {},
});
let initialStates = [];
const ui = tag => function TestContainer({ children }) { return React.createElement(tag, null, children); };
const Jobs = component('../components/chat/Jobs.tsx', {
  react: { ...React, useState: initial => React.useState(initialStates.length ? initialStates.shift() : initial) },
  'next/link': { default: ui('a') }, '@/lib/api': {}, '@/lib/jobs': {},
  '@/lib/everyday': {}, '@/lib/use-i18n': { useT: () => (key, params) => translate('en', key, params) },
  '@/components/ui/Dialog': { Dialog: ui('section') }, '@/components/ui/Button': { Button: ui('button') },
  '@/components/ui/Select': {}, './PanelState': { EmptyPanel: ui('aside') }, './Markdown': Markdown,
});
const rich = '**Report**\n\n1. Read `report.txt`\n2. Check output\n\n<img src=x onerror=alert(1)> [unsafe](javascript:alert(1))';
const job = { id: 2, thread_id: 1, goal: 'Update report', workspace: '/workspace', status: 'waiting_for_approval', plan: rich, summary: rich };
function render(name, props, states = []) {
  initialStates = states;
  return renderToStaticMarkup(React.createElement(Jobs[name], props));
}
function formatted(html) {
  assert.match(html, /<strong>Report<\/strong>/);
  assert.match(html, /<code[^>]*>report.txt<\/code>/);
  assert.match(html, /<ol[^>]*>/);
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img|href="javascript:|<script/);
}
test('job cards render plans and summaries with chat Markdown and sanitisation', () => {
  formatted(render('JobCards', { threadId: 1 }, [[job]]));
});
test('Result renders the summary with chat Markdown and sanitisation', () => {
  formatted(render('JobResult', { jobId: 2, onClose() {} }, [job, []]));
});
test('planning replies start collapsed with localized status and expandable formatted text', () => {
  for (const [props, label] of [[{}, 'Plan ready; see Job #2 below'], [{ live: true }, 'Preparing the plan for Job #2'], [{ incomplete: true }, 'Planning reply stopped for Job #2']]) {
    const html = render('JobPlanningReply', { jobId: 2, text: rich, threadId: 1, workspacePath: '/workspace', ...props });
    assert.match(html, /<details[^>]*>/);
    assert.doesNotMatch(html, /<details[^>]*\bopen[= >]/);
    assert.ok(html.includes(label));
    assert.doesNotMatch(html, /<button/);
    formatted(html);
  }
});
const event = (seq, type, data, turn_id = 1) => ({ seq, type, data, turn_id, thread_id: 1 });
const metadata = phase => ({ id: 2, phase, goal: 'Owner goal with **literal markup**' });
test('planning and execution bubbles show only the owner goal, preserve attachments and replay metadata', () => {
  for (const phase of ['planning', 'execution']) {
    const attachment = { id: 'a'.repeat(32), name: 'report.txt', mime: 'text/plain', bytes: 4, kind: 'file' };
    const started = event(1, 'turn.started', { prompt_text: 'Internal engine instruction', workspace_job: metadata(phase), attachments: [attachment] });
    let state = applyEvent(emptyTranscript(), started);
    assert.equal(state.items[0].text, metadata(phase).goal);
    assert.deepEqual(state.items[0].attachments, [attachment]);
    assert.deepEqual(workspaceJobForTurn(state.items, 1), metadata(phase));
    state = applyEvent(state, event(2, 'assistant.message', { text: rich }));
    assert.deepEqual(state.items[1].workspaceJob, metadata(phase));
    assert.equal(applyEvent(state, started), state);
    assert.equal(started.data.prompt_text, 'Internal engine instruction');
  }
});
test('only job planning turns suppress generic replies, including earlier re-plans', () => {
  let state = emptyTranscript();
  for (const [index, phase] of ['planning', 'planning', 'execution', null].entries()) {
    const turn = index + 1;
    state = applyEvent(state, event(turn * 2 - 1, 'turn.started', { prompt_text: 'Ordinary text', ...(phase ? { workspace_job: metadata(phase) } : {}) }, turn));
    state = applyEvent(state, event(turn * 2, 'assistant.message', { text: 'Reply' }, turn));
    assert.equal(isLatestAssistantMessage(state.items.at(-1).key, state.items), phase !== 'planning');
  }
  assert.equal(isLatestAssistantMessage('e2', state.items), false);
  assert.equal(state.items.at(-2).text, 'Ordinary text');
  assert.equal(workspaceJobForTurn(state.items, null), undefined);
});
test('ordinary plan-like messages and malformed job metadata keep ordinary chat behavior', () => {
  for (const workspace_job of [undefined, {}, { ...metadata('planning'), id: -1 }, metadata('other')]) {
    const state = applyEvent(emptyTranscript(), event(1, 'turn.started', { prompt_text: 'Return a concrete plan for this goal.', workspace_job }));
    assert.equal(state.items[0].text, 'Return a concrete plan for this goal.');
    assert.equal(workspaceJobForTurn(state.items, 1), undefined);
  }
});
