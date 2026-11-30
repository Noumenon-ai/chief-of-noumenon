export type RoleConfig = {
  title: string; duties: string[]; timezone: string; days: number[]; any_time: boolean; start: string; end: string;
  checkin_kind: "interval" | "weekdays" | "cron" | "once" | "manual"; checkin_spec: Record<string, unknown>;
  report_frequency: "daily" | "weekly"; report_day: number; report_time: string; max_items: number;
};
export type Role = { missing_apps?: string[]; agent_id: number; agent_name: string; config: RoleConfig; status: "off" | "on" | "paused"; next_checkin: string | null; open_count: number; waiting_count: number; last_report_thread_id: number | null; checkin_summary: string };
export type RoleItem = { id: number; title: string; column_key: string; priority: string; revision: number; execution_thread_id: number | null };
