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
const job = object({ id: number, thread_id: number, agent_id: number, goal: string, workspace: string, status: string, plan: text, summary: text, outcome: text, error: text, skipped: number, changed: number, can_review: boolean, checkpoint_at: text, checkpoint_deleted_at: text, created_at: string, finished_at: text });
const fileVersion = nullable(object({ kind: string, size: number, mode: number, mtime_ns: number, sha256: optional(string), skipped: optional(string), target: optional(string) }));
const jobFile = object({ id: number, path: string, before: fileVersion, after: fileVersion, change: text, undo: text });
const botTest = object({ id: number, agent_id: number, name: string, thread_id: id, status: string, sample: string, answer: string, missing_apps: strings, finished_at: text, current: boolean, routine_ids: numbers });
const item = object({ key: string, kind: string, status: string, at: string, bot: string, needs_owner: boolean, title: text, url: string, thread_id: id });
const summary = object({ items: array(item), total: number, more: number, counts: optional(dictionary(number)), since: optional(string), until: optional(string) });
const folder = { name: string, path: string, symlink: boolean, readable: boolean, allowed: boolean, reason: text };
const account = object({ id: string, toolkit: string, status: string, alias: optional(text), created_at: optional(text), updated_at: optional(text) });
const provider = object({ service: string, displayName: string, category: string, authTypes: strings, description: string, actionCount: optional(number), authConfigs: optional(array(object({ type: string, setup_guide: optional(object({ instructions: optional(strings) })), fields: optional(array(object({ key: string, label: optional(string), type: optional(string), required: optional(boolean) }))) }))) });
const agent = object({ id: number, name: string, connector_scopes: optional(nullable(dictionary(string))), connector_account_scopes: optional(dictionary(strings)) });
const teamAgent = object({ id: number, name: string, provider: string, model: optional(text), title: optional(text), is_lead: boolean, state: string, delegation_enabled: boolean, created_by_agent_id: optional(id), instructions_reviewed: optional(boolean) });
const teamJob: Check = value => object({ id: number, root_id: id, parent_id: id, depth: number, requester_agent_id: number, requester_thread_id: id, assignee_agent_id: number, assignee_thread_id: id, mode: string, brief: string, status: string, created_at: string, started_at: text, finished_at: text, result: optional(text), outcome: optional(text), outcome_detail: optional(text), question: optional(text), children: optional(array(teamJob)), approvals: optional(array(object({ id: string, thread_id: number, tool: string, summary: text, input: record, status: string }))) })(value);

// These routes include direct request() callers as well as named API helpers.
const routes: [RegExp, Check][] = [
  [/^\/jobs$/, array(job)], [/^\/jobs\/\d+$/, job],
  [/^\/jobs\/\d+\/files$/, object({ total: number, files: array(jobFile) })],
  [/^\/jobs\/\d+\/files\/\d+\/diff$/, object({ text, reason: text, truncated: boolean })],
  [/^\/roles$/, array(role)], [/^\/roles\/presets$/, dictionary(roleConfig)],
  [/^\/roles\/\d+$/, nullable(role)], [/^\/roles\/\d+\/items$/, array(roleItem)],
  [/^\/agent-tests\/\d+$/, botTest], [/^\/agent-tests\/agent\/\d+$/, nullable(botTest)],
  [/^\/attention\/(away|events)$/, summary],
  [/^\/attention\/settings$/, object({ options: object({ away_minutes: number, vapid_subject: string, urgent_bypass: boolean, ...Object.fromEntries(["approval", "job_plan", "job_result", "routine_failed", "routine_needs_input", "routine_success", "test_finished", "delegated_finished", "reminder", "inbox_urgent"].map(kind => [kind, optional(boolean)])) }), can_edit: boolean })],
  [/^\/attention\/push\/key$/, object({ public_key: string })],
  [/^\/attention\/push\/subscriptions$/, array(object({ id: number, current: boolean, service: string, created_at: string, last_success_at: text, failure_count: number }))],
  [/^\/folders$/, object({ ...folder, home: string, parent: text, entries: array(object(folder)), truncated: boolean })],
  [/^\/local-browser\/settings$/, object({ setting: object({ effective_value: boolean, source: string, version: number }), reason: text, warning: optional(text) })],
  [/^\/integrations\/composio$/, object({ configured: boolean, apps: optional(array(object({ slug: string, label: string }))) })],
  [/^\/integrations\/composio\/accounts$/, array(account)],
  [/^\/integrations\/composio\/route\/[^/]+$/, object({ route: choice("setup", "local", "composio"), reason: text })],
  [/^\/integrations\/composio\/catalog$/, object({ source: choice("composio", "starter"), complete: boolean, stale: optional(boolean), error: optional(text), total: number, next_cursor: optional(text), categories: array(object({ name: string, count: number })), apps: array(object({ app: string, name: string, description: string, categories: strings, icon: text, connection: string, agent_actions: string, curated_tools: array(object({ name: string, kind: string, description: string })) })) })],
  [/^\/integrations\/connector$/, object({ providers: array(provider), connections: array(object({ id: string, service: string, connectionName: string, status: string, statusMessage: optional(string), lastValidatedAt: optional(string) })), oauth: array(object({ service: string, configured: boolean, callbackUrl: string, defaultScopes: strings })) })],
  [/^\/integrations\/connector\/grants\/\d+$/, dictionary(string)],
  [/^\/agents\/\d+$/, agent],
  [/^\/team$/, object({ team: nullable(object({ id: number, lead_agent_id: id })), agents: array(teamAgent), enabled: optional(boolean), limits: optional(dictionary(number)), lead_ready: object({ ok: boolean, reason: optional(text) }) })],
  [/^\/team\/jobs$/, array(teamJob)], [/^\/team\/jobs\/\d+$/, teamJob],
  [/^\/team\/activity$/, array(object({ id: number, kind: string, created_at: string, agent_id: optional(number), job_id: optional(number), thread_id: optional(number) }))],
  [/^\/team\/setup\/[^/]+$/, object({ state: string, undo_available: boolean, undo_reason: text })],
  [/^\/team\/agents\/\d+\/undo-state$/, object({ available: boolean })],
];

export function validResponse(path: string, value: unknown): boolean {
  const pathname = path.split("?")[0];
  const check = routes.find(([pattern]) => pattern.test(pathname))?.[1];
  return !check || check(value);
}
