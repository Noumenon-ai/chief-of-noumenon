// Script routines (docs/SCRIPT_ROUTINES.md): what the server said about them, the schedule in plain words
// with its next run times, the line diff of a changed script and the run summary. Pure: no React, no
// network and no runtime imports, so node tests can load it.
//
// A script, the bot's description of it and everything a run printed are untrusted text. Nothing here
// interprets them: they are split into lines and compared, and the UI shows them as text.

export const SCRIPT_TOOL_PREFIX = "mcp__scripts__";
export const SCRIPT_MAX_BYTES = 64 * 1024;

export type ScriptSchedule = { kind: string; spec: Record<string, unknown>; timezone: string; summary: string; next_runs: string[] };
export type ScriptRun = {
  id: number; trigger: string; state: string; sha256: string | null; started_at: string; duration_ms: number | null; exit_code: number | null;
  truncated: boolean; woke_bot: boolean; thread_id: number | null; notices: number; error: string | null; output: string;
};
export type ScriptVersion = {
  id: number; name: string; schedule: ScriptSchedule; needs_network: boolean; timeout_seconds: number; script: string; sha256: string;
  size_bytes: number; line_count: number; explanation: string; created_by: "bot" | "owner"; created_at: string;
};
export type ScriptStatus = "proposed" | "untested" | "off" | "on" | "paused";
export type ScriptRoutine = {
  id: number; agent_id: number; name: string; schedule: ScriptSchedule; needs_network: boolean; timeout_seconds: number; status: ScriptStatus;
  approved_sha256: string | null; tested: boolean; enabled: boolean; paused_reason: string | null; next_run_at: string | null;
  has_proposal: boolean; last_run: ScriptRun | null; run_count: number; wake_count: number;
};
export type ScriptRoutineDetail = ScriptRoutine & { approved: ScriptVersion | null; proposal: ScriptVersion | null; limits: Record<string, number> };
export type Words = { key: string; params?: Record<string, string | number> };

const text = (value: unknown, fallback = ""): string => (typeof value === "string" ? value : fallback);
const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const record = (value: unknown): Record<string, unknown> | null => (value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null);
const STATUSES: readonly string[] = ["proposed", "untested", "off", "on", "paused"];

function parseSchedule(value: unknown): ScriptSchedule {
  const r = record(value) ?? {};
  return { kind: text(r.kind, "manual"), spec: record(r.spec) ?? {}, timezone: text(r.timezone, "UTC"), summary: text(r.summary),
    next_runs: Array.isArray(r.next_runs) ? r.next_runs.filter((item): item is string => typeof item === "string").slice(0, 3) : [] };
}

export function parseRun(value: unknown): ScriptRun | null {
  const r = record(value);
  if (!r || typeof r.id !== "number") return null;
  return { id: r.id, trigger: text(r.trigger), state: text(r.state), sha256: typeof r.sha256 === "string" ? r.sha256 : null, started_at: text(r.started_at),
    duration_ms: typeof r.duration_ms === "number" ? r.duration_ms : null, exit_code: typeof r.exit_code === "number" ? r.exit_code : null,
    truncated: r.truncated === true, woke_bot: r.woke_bot === true, thread_id: typeof r.thread_id === "number" ? r.thread_id : null,
    notices: count(r.notices), error: typeof r.error === "string" ? r.error : null, output: text(r.output) };
}

export function parseRuns(value: unknown): ScriptRun[] {
  return Array.isArray(value) ? value.flatMap(item => parseRun(item) ?? []) : [];
}

function parseVersion(value: unknown): ScriptVersion | null {
  const r = record(value);
  if (!r || typeof r.script !== "string" || typeof r.sha256 !== "string") return null;
  return { id: count(r.id), name: text(r.name), schedule: parseSchedule(r.schedule), needs_network: r.needs_network === true,
    timeout_seconds: count(r.timeout_seconds), script: r.script, sha256: r.sha256, size_bytes: count(r.size_bytes), line_count: count(r.line_count),
    explanation: text(r.explanation), created_by: r.created_by === "owner" ? "owner" : "bot", created_at: text(r.created_at) };
}

export function parseRoutine(value: unknown): ScriptRoutine | null {
  const r = record(value);
  if (!r || typeof r.id !== "number" || typeof r.name !== "string") return null;
  return { id: r.id, agent_id: count(r.agent_id), name: r.name, schedule: parseSchedule(r.schedule), needs_network: r.needs_network === true,
    timeout_seconds: count(r.timeout_seconds), status: STATUSES.includes(text(r.status)) ? r.status as ScriptStatus : "off",
    approved_sha256: typeof r.approved_sha256 === "string" ? r.approved_sha256 : null, tested: r.tested === true, enabled: r.enabled === true,
    paused_reason: typeof r.paused_reason === "string" && r.paused_reason ? r.paused_reason : null,
    next_run_at: typeof r.next_run_at === "string" ? r.next_run_at : null, has_proposal: r.has_proposal === true,
    last_run: parseRun(r.last_run), run_count: count(r.run_count), wake_count: count(r.wake_count) };
}

export function parseRoutines(value: unknown): ScriptRoutine[] {
  return Array.isArray(value) ? value.flatMap(item => parseRoutine(item) ?? []) : [];
}

export function parseDetail(value: unknown): ScriptRoutineDetail | null {
  const base = parseRoutine(value);
  const r = record(value);
  if (!base || !r) return null;
  const limits: Record<string, number> = {};
  for (const [name, amount] of Object.entries(record(r.limits) ?? {})) if (typeof amount === "number") limits[name] = amount;
  return { ...base, approved: parseVersion(r.approved), proposal: parseVersion(r.proposal), limits };
}

// --- the schedule, in plain words ------------------------------------------------------------------

function dayNames(days: number[], locale: string): string {
  // 2023-01-01 was a Sunday: day 0 of the schedule.
  const format = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  return days.map(day => format.format(new Date(Date.UTC(2023, 0, 1 + day)))).join(", ");
}

/** The catalog words for a schedule. A cron line the server could not put in words is shown as it is. */
export function scheduleWords(schedule: ScriptSchedule, locale = "en"): Words {
  const { kind, spec, timezone: zone } = schedule;
  if (kind === "manual") return { key: "scripts.schedule.manual" };
  if (kind === "interval" && typeof spec.every_minutes === "number") {
    const every = spec.every_minutes;
    if (every % 1440 === 0) return every === 1440 ? { key: "scripts.schedule.everyDay" } : { key: "scripts.schedule.everyDays", params: { n: every / 1440 } };
    if (every % 60 === 0) return every === 60 ? { key: "scripts.schedule.everyHour" } : { key: "scripts.schedule.everyHours", params: { n: every / 60 } };
    return { key: "scripts.schedule.everyMinutes", params: { n: every } };
  }
  if (kind === "weekdays" && Array.isArray(spec.days) && typeof spec.time === "string") {
    const days = spec.days.filter((day): day is number => typeof day === "number" && day >= 0 && day <= 6).sort((a, b) => a - b);
    if (days.length === 7) return { key: "scripts.schedule.daily", params: { time: spec.time, zone } };
    return { key: "scripts.schedule.weekdays", params: { days: dayNames(days, locale), time: spec.time, zone } };
  }
  if (kind === "once" && typeof spec.at === "string") return { key: "scripts.schedule.once", params: { when: formatRunTime(spec.at, locale, zone) } };
  if (kind === "cron" && typeof spec.expression === "string") return { key: "scripts.schedule.cron", params: { expression: spec.expression, zone } };
  return { key: "scripts.schedule.other", params: { summary: schedule.summary } };
}

/** One moment for the owner: weekday, date, time and the time zone it is shown in. */
export function formatRunTime(iso: string, locale = "en", timeZone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const options: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "short" };
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en", options).format(date);
  }
}

/** What the approval card shows about when it runs: the words and the next three times in the owner's time zone. */
export function schedulePreview(schedule: ScriptSchedule, locale = "en", timeZone?: string): { words: Words; next: string[] } {
  return { words: scheduleWords(schedule, locale), next: schedule.next_runs.slice(0, 3).map(iso => formatRunTime(iso, locale, timeZone)).filter(Boolean) };
}

// --- the script as lines, and what changed ---------------------------------------------------------

/** The script's lines as the card numbers them. A final line break does not make an empty last line. */
export function scriptLines(script: string): string[] {
  if (script === "") return [];
  const lines = script.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines.map(line => (line.endsWith("\r") ? line.slice(0, -1) : line));
}

export function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export type DiffLine = { type: "same" | "add" | "del"; text: string; before: number | null; after: number | null };
export type DiffRow = DiffLine | { type: "skip"; count: number };

const DIFF_CELLS = 4_000_000;

/** A line diff of two scripts (longest common subsequence). Very large changes are shown as all removed, all added. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = scriptLines(before), b = scriptLines(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const out: DiffLine[] = [];
  for (let i = 0; i < start; i++) out.push({ type: "same", text: a[i], before: i + 1, after: i + 1 });
  const n = endA - start, m = endB - start;
  if (n * m > DIFF_CELLS) {
    for (let i = start; i < endA; i++) out.push({ type: "del", text: a[i], before: i + 1, after: null });
    for (let j = start; j < endB; j++) out.push({ type: "add", text: b[j], before: null, after: j + 1 });
  } else {
    const width = m + 1;
    const table = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        table[i * width + j] = a[start + i] === b[start + j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[start + i] === b[start + j]) { out.push({ type: "same", text: a[start + i], before: start + i + 1, after: start + j + 1 }); i++; j++; }
      else if (i < n && (j === m || table[(i + 1) * width + j] >= table[i * width + j + 1])) { out.push({ type: "del", text: a[start + i], before: start + i + 1, after: null }); i++; }
      else { out.push({ type: "add", text: b[start + j], before: null, after: start + j + 1 }); j++; }
    }
  }
  for (let i = endA, j = endB; i < a.length; i++, j++) out.push({ type: "same", text: a[i], before: i + 1, after: j + 1 });
  return out;
}

export function diffCounts(lines: DiffLine[]): { added: number; removed: number } {
  return { added: lines.filter(line => line.type === "add").length, removed: lines.filter(line => line.type === "del").length };
}

/** The diff with long unchanged stretches folded: `context` lines stay around each change. */
export function foldDiff(lines: DiffLine[], context = 3): DiffRow[] {
  const keep = new Array<boolean>(lines.length).fill(false);
  lines.forEach((line, index) => {
    if (line.type === "same") return;
    for (let k = Math.max(0, index - context); k <= Math.min(lines.length - 1, index + context); k++) keep[k] = true;
  });
  const rows: DiffRow[] = [];
  let skipped = 0;
  lines.forEach((line, index) => {
    if (keep[index]) {
      if (skipped) rows.push({ type: "skip", count: skipped });
      skipped = 0;
      rows.push(line);
    } else skipped++;
  });
  if (skipped) rows.push({ type: "skip", count: skipped });
  return rows;
}

// --- results ---------------------------------------------------------------------------------------

/** "42 runs, 1 woke the bot": the two halves, each a catalog key. Null when it has not run on its own yet. */
export function resultSummary(routine: Pick<ScriptRoutine, "run_count" | "wake_count">): { runs: Words; woke: Words } | null {
  const runs = Math.max(0, Math.floor(routine.run_count)), woke = Math.min(runs, Math.max(0, Math.floor(routine.wake_count)));
  if (runs === 0) return null;
  return {
    runs: runs === 1 ? { key: "scripts.saving.runsOne" } : { key: "scripts.saving.runsMany", params: { runs } },
    woke: woke === 0 ? { key: "scripts.saving.wokeNone" } : woke === 1 ? { key: "scripts.saving.wokeOne" } : { key: "scripts.saving.wokeMany", params: { woke } },
  };
}

/** How one run ended, in the catalog's words. */
export function runResult(run: Pick<ScriptRun, "state" | "exit_code">): Words {
  switch (run.state) {
    case "ok": return { key: "scripts.result.ok" };
    case "attention": return { key: "scripts.result.attention" };
    case "timeout": return { key: "scripts.result.timeout" };
    case "refused": return { key: "scripts.result.refused" };
    case "running": return { key: "scripts.result.running" };
    default: return run.exit_code === null ? { key: "scripts.result.failedPlain" } : { key: "scripts.result.failed", params: { code: run.exit_code } };
  }
}

export function runTone(state: string): "success" | "warning" | "danger" | "neutral" {
  return state === "ok" ? "success" : state === "attention" ? "warning" : state === "running" ? "neutral" : "danger";
}

export function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return "";
  return ms < 10_000 ? `${(Math.round(ms / 100) / 10).toFixed(1)} s` : `${Math.round(ms / 1000)} s`;
}

export function shortHash(sha: string | null): string {
  return sha ? sha.slice(0, 12) : "";
}

/** The catalog key of a script tool's line in the conversation, or null for another tool. */
export function scriptToolLabel(tool: string): string | null {
  const labels: Record<string, string> = { script_routine_propose: "Propose script routine", script_routine_list: "List script routines", script_routine_read: "Read script routine" };
  return tool.startsWith(SCRIPT_TOOL_PREFIX) ? labels[tool.slice(SCRIPT_TOOL_PREFIX.length)] ?? null : null;
}
