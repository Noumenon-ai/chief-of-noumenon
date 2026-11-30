import { request } from "./api";
export type RoleConfig = {
  title: string; duties: string[]; timezone: string; days: number[]; any_time: boolean; start: string; end: string;
  checkin_kind: "interval" | "weekdays" | "cron" | "once" | "manual"; checkin_spec: Record<string, unknown>;
  report_frequency: "daily" | "weekly"; report_day: number; report_time: string; max_items: number;
};
export type Role = { missing_apps?: string[]; agent_id: number; agent_name: string; config: RoleConfig; status: "off" | "on" | "paused"; next_checkin: string | null; open_count: number; waiting_count: number; last_report_thread_id: number | null; checkin_summary: string };
export type RoleItem = { id: number; title: string; column_key: string; priority: string; revision: number; execution_thread_id: number | null };
export const roles = {
  list: () => request<Role[]>("/roles"), get: (id: number) => request<Role | null>(`/roles/${id}`),
  presets: () => request<Record<string, RoleConfig>>("/roles/presets"),
  save: (id: number, config: RoleConfig) => request<Role>(`/roles/${id}`, { method: "PUT", body: JSON.stringify(config) }),
  state: (id: number, status: Role["status"], confirmed = false) => request<Role>(`/roles/${id}/status`, { method: "POST", body: JSON.stringify({ status, confirmed }) }),
  run: (id: number, kind: "check-in" | "report") => request<{ id: number; state: string }>(`/roles/${id}/${kind}`, { method: "POST" }),
  remove: (id: number) => request<void>(`/roles/${id}`, { method: "DELETE" }),
  items: (id: number) => request<RoleItem[]>(`/roles/${id}/items`),
  add: (id: number, title: string) => request<RoleItem>(`/roles/${id}/items`, { method: "POST", body: JSON.stringify({ title }) }),
  priority: (id: number, item: RoleItem, priority: string) => request<RoleItem>(`/roles/${id}/items/${item.id}`, { method: "PATCH", body: JSON.stringify({ revision: item.revision, priority }) }),
};
export function emptyRole(): RoleConfig {
  return { title: "", duties: [], timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, days: [1,2,3,4,5], any_time: false, start: "09:00", end: "17:00", checkin_kind: "interval", checkin_spec: { every_minutes: 60 }, report_frequency: "daily", report_day: 5, report_time: "17:00", max_items: 3 };
}
