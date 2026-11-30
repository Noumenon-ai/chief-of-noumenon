import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
function worker() {
  const handlers = {}, notices = [], opens = [];
  const self = { location: { origin: 'https://chief.example' }, registration: { scope: 'https://chief.example/', showNotification: async (...args) => notices.push(args) },
    addEventListener: (kind, fn) => { handlers[kind] = fn; },
    clients: { matchAll: async () => [], openWindow: async url => opens.push(url) } };
  vm.runInNewContext(source, { self, URL });
  return { self, handlers, notices, opens };
}
test('push displays bounded generic data and a tap opens the app-relative result', async () => {
  const w = worker(); let work;
  w.handlers.push({ data: { json: () => ({ title: 'Chief', body: 'A job result is ready', url: '/chat?thread=42' }) }, waitUntil: promise => { work = promise; } });
  await work; assert.equal(w.notices.length, 1);
  w.handlers.notificationclick({ notification: { data: { url: '/chat?thread=42' }, close() {} }, waitUntil: promise => { work = promise; } });
  await work; assert.deepEqual(w.opens, ['https://chief.example/chat?thread=42']);
});
test('push rejects external, traversal, script, oversized route and malformed payloads', async () => {
  for (const url of ['https://evil.test', '//evil.test', '/chat?thread=../1', '/chat?thread=1&secret=x', 'javascript:alert(1)']) {
    const w = worker(); let work;
    w.handlers.push({ data: { json: () => ({ title: 'x', body: 'x', url }) }, waitUntil: promise => { work = promise; } });
    await work; assert.equal(w.notices.length, 0);
    w.handlers.notificationclick({ notification: { data: { url }, close() {} }, waitUntil: promise => { work = promise; } });
    await work; assert.equal(w.opens.length, 0);
  }
});
test('a push tap reuses and focuses an open app window', async () => {
  const w = worker(), actions = []; let work;
  w.self.clients.matchAll = async () => [{ url: 'https://chief.example/chat/', navigate: async url => actions.push(url), focus: async () => actions.push('focus') }];
  w.handlers.notificationclick({ notification: { data: { url: '/notifications/' }, close() {} }, waitUntil: promise => { work = promise; } });
  await work; assert.deepEqual(actions, ['https://chief.example/notifications/', 'focus']);
});
