import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeAccess, deviceAccess, PAIRING_CHOICES } from './access-label.ts';

test('a code is described by what it grants', () => {
  assert.equal(codeAccess('assistant'), 'Assistant (cannot approve)');
  assert.equal(codeAccess('chat'), 'Chat only');
  assert.equal(codeAccess('files'), 'Chat and files');
  assert.equal(codeAccess('manage'), 'Chat, files and bots');
  assert.equal(codeAccess('admin'), 'Full access');
});

test('a device row says the same from its scopes, and admin wins', () => {
  assert.equal(deviceAccess(['chat']), 'chat only');
  assert.equal(deviceAccess(['chat', 'files']), 'chat and files');
  assert.equal(deviceAccess(['chat', 'files', 'manage']), 'chat, files and bots');
  // A session that has manage always reads as agents, whatever else it lists.
  assert.equal(deviceAccess(['chat', 'manage']), 'chat, files and bots');
  assert.equal(deviceAccess(['admin', 'chat', 'files']), 'full access');
});

test('the Access menu offers every scope the server accepts, once', () => {
  assert.deepEqual(PAIRING_CHOICES.map((choice) => choice.value).sort(), ['admin', 'assistant', 'browser_tab', 'chat', 'files', 'manage']);
});

test('the browser extension is named by its one narrow scope, never as anything broader', () => {
  assert.equal(codeAccess('browser_tab'), 'Browser extension (one handed tab)');
  assert.equal(deviceAccess(['browser_tab']), 'browser extension: one handed tab only');
  assert.equal(deviceAccess(['browser_tab', 'admin', 'chat']), 'browser extension: one handed tab only');
  assert.match(PAIRING_CHOICES.find((choice) => choice.value === 'browser_tab').label, /cannot chat or approve/);
});
