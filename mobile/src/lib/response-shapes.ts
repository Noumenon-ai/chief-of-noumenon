// Validate at the request boundary, before a response can enter component state.
// Extra fields are allowed so newer servers remain compatible with older clients.
type Check = (value: unknown) => boolean;
const string: Check = value => typeof value === "string";
const number: Check = value => typeof value === "number" && Number.isFinite(value);
const boolean: Check = value => typeof value === "boolean";
const record: Check = value => value !== null && typeof value === "object" && !Array.isArray(value);
const optional = (check: Check): Check => value => value === undefined || check(value);
const nullable = (check: Check): Check => value => value === null || check(value);
const array = (check: Check): Check => value => Array.isArray(value) && value.every(check);
const object = (fields: Record<string, Check>): Check => value => record(value) && Object.entries(fields).every(([key, check]) => check((value as Record<string, unknown>)[key]));
const dictionary = (check: Check): Check => value => record(value) && Object.values(value as object).every(check);
const choice = (...values: string[]): Check => value => typeof value === "string" && values.includes(value);
const strings = array(string), numbers = array(number), text = nullable(string), id = nullable(number);
const roleSpec = object({ every_minutes: optional(number), days: optional(numbers), time: optional(string), expression: optional(string), at: optional(string) });
const roleConfig = object({ title: string, duties: strings, timezone: string, days: numbers, any_time: boolean, start: string, end: string, checkin_kind: choice("interval", "weekdays", "cron", "once", "manual"), checkin_spec: roleSpec, report_frequency: choice("daily", "weekly"), report_day: number, report_time: string, max_items: number });
const role = object({ agent_id: number, agent_name: string, config: roleConfig, status: choice("off", "on", "paused"), next_checkin: text, open_count: number, waiting_count: number, last_report_thread_id: id, checkin_summary: string, missing_apps: optional(strings) });
const roleItem = object({ id: number, title: string, column_key: string, priority: string, revision: number, execution_thread_id: optional(id) });
const job = object({ id: number, thread_id: number, status: string, goal: string, plan: text, summary: text, error: text, can_review: boolean, checkpoint_deleted_at: text });
const botTest = object({ id: number, agent_id: number, name: string, thread_id: id, status: string, sample: string, answer: string, missing_apps: strings, finished_at: text, current: boolean, routine_ids: numbers });
const item = object({ key: string, kind: string, status: string, at: string, bot: string, needs_owner: boolean, title: text, thread_id: id });
const summary = object({ items: array(item), total: number, more: number, counts: optional(dictionary(number)), since: optional(string), until: optional(string) });
const routes: [RegExp, Check][] = [
  [/^\/jobs$/, array(job)],
  [/^\/roles$/, array(role)], [/^\/roles\/\d+\/items$/, array(roleItem)],
  [/^\/agent-tests\/\d+$/, botTest], [/^\/agent-tests\/agent\/\d+$/, nullable(botTest)],
  [/^\/attention\/(away|events)$/, summary],
  [/^\/team$/, object({ enabled: boolean, team: nullable(object({ lead_agent_id: number })), lead_ready: object({ ok: boolean, reason: optional(text) }) })],
  [/^\/templates$/, object({ templates: array(object({ id: string, name: string, role: string, description: string, instructions: string, available: boolean })) })],
];

export function validResponse(path: string, value: unknown): boolean {
  const pathname = path.split("?")[0];
  const check = routes.find(([pattern]) => pattern.test(pathname))?.[1];
  return !check || check(value);
}
