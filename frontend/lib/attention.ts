import { request } from './api';
export type AttentionItem = { key: string; kind: string; status: string; at: string; bot: string; needs_owner: boolean; title: string | null; url: string; thread_id: number | null; team?: string | null; team_id?: number | null };
export type AwaySummary = { items: AttentionItem[]; total: number; more: number; counts?: Record<string, number>; since?: string; until?: string };
export type PushOptions = { away_minutes: number; vapid_subject: string; urgent_bypass: boolean } & Record<string, string | number | boolean>;
export type PushSettings = { options: PushOptions; can_edit: boolean };
export type SubscriptionRow = { id: number; current: boolean; service: string; created_at: string; last_success_at: string | null; failure_count: number };
export const pushKinds = ['approval', 'job_plan', 'job_result', 'routine_failed', 'routine_needs_input', 'routine_success', 'test_finished', 'delegated_finished', 'reminder', 'inbox_urgent'];
export function kindKey(kind: string) { return `away.kind.${pushKinds.includes(kind) ? kind : 'other'}`; }
export const attention = {
  activity: () => request<void>('/attention/activity', { method: 'POST' }),
  away: (history = false) => request<AwaySummary>(`/attention/away?history=${history}`),
  dismiss: () => request<void>('/attention/away/dismiss', { method: 'POST' }),
  events: (since: string, until: string, offset = 0) => request<AwaySummary>(`/attention/events?${new URLSearchParams({ since, until, offset: String(offset) })}`),
  settings: () => request<PushSettings>('/attention/settings'),
  save: (options: PushOptions) => request<PushSettings>('/attention/settings', { method: 'PUT', body: JSON.stringify(options) }),
  key: () => request<{ public_key: string }>('/attention/push/key'),
  subscriptions: () => request<SubscriptionRow[]>('/attention/push/subscriptions'),
  subscribe: (subscription: PushSubscription) => request<SubscriptionRow>('/attention/push/subscriptions', { method: 'POST', body: JSON.stringify({ endpoint: subscription.endpoint, keys: subscription.toJSON().keys }) }),
  remove: (id: number) => request<void>(`/attention/push/subscriptions/${id}`, { method: 'DELETE' }),
  test: (id: number) => request(`/attention/push/subscriptions/${id}/test`, { method: 'POST' }),
};
