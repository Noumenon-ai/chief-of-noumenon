import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { validResponse } from './response-shapes.ts';
import { request, ApiError } from './api.ts';

const config = { title: 'Inbox', duties: ['Triage'], timezone: 'UTC', days: [1], any_time: false, start: '09:00', end: '17:00', checkin_kind: 'manual', checkin_spec: { every_minutes: 60, days: [1], time: '09:00', expression: '0 9 * * 1', at: '2026-12-01T09:00' }, report_frequency: 'daily', report_day: 1, report_time: '17:00', max_items: 3 };
const role = { agent_id: 1, agent_name: 'Writer', config, status: 'off', next_checkin: null, open_count: 0, waiting_count: 0, last_report_thread_id: null, checkin_summary: 'Manual' };
const job = { id: 1, thread_id: 1, agent_id: 1, goal: 'Write', workspace: '/work', status: 'planning', plan: null, summary: null, outcome: null, error: null, skipped: 0, changed: 0, can_review: true, checkpoint_at: null, checkpoint_deleted_at: null, created_at: 'today', finished_at: null };
const botTest = { id: 1, agent_id: 1, name: 'Writer', thread_id: null, status: 'offered', sample: 'Sample', answer: '', missing_apps: [], finished_at: null, current: true, routine_ids: [] };
const folder = { name: 'Work', path: '/work', symlink: false, readable: true, allowed: true, reason: null };
const attentionItem = { key: '1', kind: 'approval', status: 'pending', at: 'today', bot: 'Writer', needs_owner: true, title: null, url: '/chat', thread_id: 1 };
const teamJob = { id: 1, root_id: null, parent_id: null, depth: 0, requester_agent_id: 1, requester_thread_id: null, assignee_agent_id: 2, assignee_thread_id: null, mode: 'task', brief: 'Work', status: 'queued', created_at: 'today', started_at: null, finished_at: null };
const cases = [
  ['/jobs?limit=100', [job]], ['/jobs/1', job],
  ['/jobs/1/files', { total: 1, files: [{ id: 1, path: 'x', before: null, after: { kind: 'file', size: 1, mode: 420, mtime_ns: 1 }, change: 'created', undo: null }] }],
  ['/jobs/1/files/1/diff', { text: 'diff', reason: null, truncated: false }],
  ['/roles', [role]], ['/roles/1', role], ['/roles/presets', { Inbox: config }],
  ['/roles/1/items', [{ id: 1, title: 'Task', column_key: 'ready', priority: 'normal', revision: 1 }]],
  ['/agent-tests/1', botTest], ['/agent-tests/agent/1', botTest],
  ...['away?history=true', 'events?offset=50'].map(path => [`/attention/${path}`, { items: [attentionItem], total: 1, more: 0 }]),
  ['/attention/settings', { options: { away_minutes: 30, vapid_subject: 'mailto:owner@localhost', urgent_bypass: false, approval: true, job_plan: false, job_result: false, routine_failed: true, routine_needs_input: true, routine_success: false, test_finished: false, delegated_finished: false, reminder: true, inbox_urgent: true }, can_edit: true }],
  ['/attention/push/key', { public_key: 'key' }],
  ['/attention/push/subscriptions', [{ id: 1, current: true, service: 'push', created_at: 'today', last_success_at: null, failure_count: 0 }]],
  ['/folders?path=/work', { ...folder, home: '/work', parent: null, entries: [folder], truncated: false }],
  ['/local-browser/settings', { setting: { effective_value: false, source: 'default', version: 0 }, reason: null }],
  ['/integrations/composio', { configured: true, apps: [] }],
  ['/integrations/composio/accounts', [{ id: 'ca_1', toolkit: 'gmail', status: 'ACTIVE', alias: null }]],
  ['/integrations/composio/route/gmail', { route: 'composio', reason: null }],
  ['/integrations/composio/catalog', { source: 'starter', complete: true, total: 1, categories: [{ name: 'Mail', count: 1 }], apps: [{ app: 'gmail', name: 'Gmail', description: 'Mail', categories: ['Mail'], icon: null, connection: 'managed', agent_actions: 'curated', curated_tools: [{ name: 'Read', kind: 'read', description: 'Read mail' }] }] }],
  ['/integrations/connector', { providers: [{ service: 'gmail', displayName: 'Gmail', category: 'Communication', authTypes: ['oauth2'], description: 'Mail' }], connections: [{ id: '1', service: 'gmail', connectionName: 'Work', status: 'active' }], oauth: [{ service: 'gmail', configured: true, callbackUrl: '/callback', defaultScopes: [] }] }],
  ['/integrations/connector/grants/1', { gmail: 'read' }],
  ['/agents/1', { id: 1, name: 'Writer', connector_scopes: { gmail: 'read' }, connector_account_scopes: { gmail: ['ca_1'] } }],
  ['/team', { team: null, agents: [{ id: 1, name: 'Writer', provider: 'claude', is_lead: false, state: 'idle', delegation_enabled: false, created_by_agent_id: null, instructions_reviewed: true }], lead_ready: { ok: false } }], ['/team/jobs', [teamJob]], ['/team/jobs/1', teamJob],
  ['/team/activity', [{ id: 1, kind: 'done', created_at: 'today' }]],
  ['/team/setup/receipt', { state: 'ready', undo_available: true, undo_reason: null }],
  ['/team/agents/1/undo-state', { available: false }],
];
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
for (const [path, valid] of cases) {
  test(`${path}: validates before returning API data, including every nested field`, async () => {
    assert.equal(validResponse(path, valid), true);
    const bad = [...(['/roles/1', '/agent-tests/agent/1'].includes(path) ? [] : [null]), 1, 'invalid', ...(Array.isArray(valid) ? [{}, [null], [{}], [1]] : [[]])];
    if (!path.includes('/presets') && !path.includes('/grants/')) bad.push({});
    // Corrupt field types recursively, including fields inside list rows.
    function* corrupt(value) {
      if (Array.isArray(value)) { for (let i = 0; i < value.length; i++) for (const changed of corrupt(value[i])) { const copy = [...value]; copy[i] = changed; yield copy; } }
      else if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) {
          yield { ...value, [key]: child !== null && typeof child === 'object' && !Array.isArray(child) ? 'wrong type' : {} };
          for (const changed of corrupt(child)) yield { ...value, [key]: changed };
        }
      } else yield {};
    }
    bad.push(...corrupt(valid));
    for (const body of bad) {
      assert.equal(validResponse(path, body), false, JSON.stringify(body));
      globalThis.fetch = async () => new Response(JSON.stringify(body), { status: 200 });
      await assert.rejects(request(path), error => error instanceof ApiError && error.code === 'invalid_response');
    }
    globalThis.fetch = async () => new Response(JSON.stringify(valid), { status: 200 });
    assert.deepEqual(await request(path), valid);
  });
}
test('empty lists, absent roles/tests, empty dictionaries and unknown fields remain compatible', () => {
  for (const path of ['/jobs', '/roles', '/roles/1/items', '/integrations/composio/accounts', '/attention/push/subscriptions']) assert.equal(validResponse(path, []), true);
  for (const path of ['/roles/1', '/agent-tests/agent/1']) assert.equal(validResponse(path, null), true);
  for (const path of ['/roles/presets', '/integrations/connector/grants/1']) assert.equal(validResponse(path, {}), true);
  assert.equal(validResponse('/jobs/1', { ...job, future: {} }), true);
  assert.equal(validResponse('/agents/1', { id: 1, name: 'Writer', connector_scopes: null }), true);
});

test('a bodyless success cannot supply a required API object or list', async () => {
  globalThis.fetch = async () => new Response(null, { status: 204 });
  for (const path of ['/jobs', '/attention/away', '/agent-tests/1']) {
    await assert.rejects(request(path), error => error instanceof ApiError && error.code === 'invalid_response');
  }
});
