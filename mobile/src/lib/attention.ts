export type AttentionItem = { key: string; kind: string; status: string; bot: string; title: string | null; at: string; thread_id: number | null; needs_owner: boolean };
export type AwaySummary = { items: AttentionItem[]; total: number; more: number; since?: string; until?: string; counts?: Record<string, number> };

const activityListeners = new Set<() => void>();
export function notifyActivity() { for (const listener of activityListeners) listener(); }
export function subscribeActivity(listener: () => void) { activityListeners.add(listener); return () => { activityListeners.delete(listener); }; }
