import { createApi } from '@/lib/api';
import { validResponse } from '@/lib/response-shapes';
const config = { title: 'Inbox', duties: ['Triage'], timezone: 'UTC', days: [1], any_time: false, start: '09:00', end: '17:00', checkin_kind: 'manual', checkin_spec: { every_minutes: 60, days: [1], time: '09:00', expression: '0 9 * * 1', at: '2026-12-01T09:00' }, report_frequency: 'daily', report_day: 1, report_time: '17:00', max_items: 3 };
const role = { agent_id: 1, agent_name: 'Writer', config, status: 'off', next_checkin: null, open_count: 0, waiting_count: 0, last_report_thread_id: null, checkin_summary: 'Manual' };
const job = { id: 1, thread_id: 1, goal: 'Work', status: 'planning', plan: null, summary: null, error: null, can_review: true, checkpoint_deleted_at: null };
const botTest = { id: 1, agent_id: 1, name: 'Writer', thread_id: null, status: 'offered', sample: 'Sample', answer: '', missing_apps: [], finished_at: null, current: true, routine_ids: [] };
const item = { key: '1', kind: 'approval', status: 'pending', at: 'today', bot: 'Writer', needs_owner: true, title: null, thread_id: 1 };
const summary = { items: [item], total: 1, more: 0 };
const cases: [string, unknown, (api: ReturnType<typeof createApi>) => Promise<unknown>][] = [
  ['/jobs', [job], api => api.listJobs(1)],
  ['/roles', [role], api => api.listRoles()],
  ['/roles/1/items', [{ id: 1, title: 'Task', column_key: 'ready', priority: 'normal', revision: 1 }], api => api.roleItems(1)],
  ['/agent-tests/1', botTest, api => api.botTest(1)],
  ['/agent-tests/agent/1', botTest, api => api.botTestStatus(1)],
  ['/attention/away', summary, api => api.awaySummary()],
  ['/attention/events', summary, api => api.attentionEvents('start', 'end')],
  ['/team', { enabled: true, team: { lead_agent_id: 1 }, lead_ready: { ok: true } }, api => api.setupTeam()],
  ['/templates', { templates: [{ id: 'inbox', name: 'Inbox', role: 'Mail', description: 'Triage', instructions: 'Read', available: true }] }, api => api.botTemplates()],
];
function* corrupt(value: unknown): Generator<unknown> {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) for (const changed of corrupt(value[i])) { const copy = [...value]; copy[i] = changed; yield copy; }
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      yield { ...value, [key]: child !== null && typeof child === 'object' && !Array.isArray(child) ? 'wrong type' : {} };
      for (const changed of corrupt(child)) yield { ...value, [key]: changed };
    }
  } else yield {};
}
for (const [path, valid, read] of cases) {
  test(`${path} rejects malformed responses before screens receive them`, async () => {
    const fetchImpl = (body: unknown) => (async () => ({ ok: true, status: 200, json: async () => body })) as unknown as typeof fetch;
    const api = (body: unknown) => createApi({ server: 'https://example.test', token: 'test' }, { fetchImpl: fetchImpl(body) });
    expect(await read(api(valid))).toEqual(valid);
    const bad = [{}, 1, 'bad', ...(Array.isArray(valid) ? [[{}], [null]] : [[]]), ...corrupt(valid)];
    for (const body of bad) {
      expect(validResponse(path, body)).toBe(false);
      await expect(read(api(body))).rejects.toThrow('unexpected response');
    }
  });
}
test('empty lists and an absent test remain valid; unknown fields are ignored', () => {
  expect(validResponse('/jobs', [])).toBe(true);
  expect(validResponse('/roles', [])).toBe(true);
  expect(validResponse('/agent-tests/agent/1', null)).toBe(true);
  expect(validResponse('/agent-tests/1', { ...botTest, future: [] })).toBe(true);
});

test('a bodyless read rejects through the normal API error path', async () => {
  const fetchImpl = (async () => ({ ok: true, status: 204 })) as unknown as typeof fetch;
  const api = createApi({ server: 'https://example.test', token: 'test' }, { fetchImpl });
  await expect(api.listJobs(1)).rejects.toMatchObject({ status: 502, errorCode: 'invalid_response' });
});
