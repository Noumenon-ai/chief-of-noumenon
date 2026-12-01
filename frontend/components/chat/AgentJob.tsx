"use client";
import { OneTapConnect } from "@/components/OneTapConnect";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useT } from "@/lib/use-i18n";
import { roles, emptyRole, type Role, type RoleConfig, type RoleItem } from "@/lib/roles";
import { useSession } from "@/components/AuthGate";

const control = "min-h-11 min-w-11 max-w-full rounded-field border border-line bg-surface px-3 py-2 text-sm";
const columns = ["backlog", "ready", "doing", "waiting", "review"];
function useCanManage() { const { session } = useSession(); return !!session?.scopes.some(s => s === "admin" || s === "manage"); }

export function RoleSwitch({ role, onChanged }: { role: Role; onChanged: (r: Role) => void }) {
  const t = useT(), manage = useCanManage();
  const [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(false);
  async function change(status: Role["status"]) { setBusy(true); setError(false); try { onChanged(await roles.state(role.agent_id, status, confirm)); setConfirm(false); } catch { setError(true); } finally { setBusy(false); } }
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2"><button type="button" className={control} role="switch" aria-label={t("roles.switch")} aria-checked={role.status === "on"} disabled={!manage || busy} onClick={() => role.status === "on" ? void change("paused") : setConfirm(true)}>{t(`roles.${role.status}`)}</button>{role.status !== "off" && manage && <button type="button" className={control} disabled={busy} onClick={() => void change("off")}>{t("roles.stop")}</button>}</div>
    {confirm && <div className="space-y-2 rounded-field border border-line p-3"><p>{t("roles.confirmHelp", {count: role.config.max_items})}</p><p>{role.checkin_summary} · {role.config.timezone}</p><p>{role.config.any_time ? t("roles.anyTime") : `${role.config.days.map(d => t(`roles.day.${d}`)).join(", ")} ${role.config.start}–${role.config.end}`}</p><p>{t(`roles.${role.config.report_frequency}`)} {role.config.report_frequency === "weekly" && t(`roles.day.${role.config.report_day}`)} {role.config.report_time}</p><div className="flex flex-wrap gap-2"><button type="button" className={control} disabled={busy} onClick={() => void change("on")}>{t("roles.confirm")}</button><button type="button" className={control} onClick={() => setConfirm(false)}>{t("roles.cancel")}</button></div></div>}
    {error && <p role="alert">{t("roles.error")}</p>}
  </div>;
}

function RoleRunActions({ role }: { role: Role }) {
  const t = useT(), manage = useCanManage();
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [queued, setQueued] = useState(false);
  async function run(kind: "check-in" | "report") {
    setBusy(true); setError(""); setQueued(false);
    try { await roles.run(role.agent_id, kind); setQueued(true); }
    catch (e) { setError(e instanceof Error ? e.message : t("roles.error")); }
    finally { setBusy(false); }
  }
  if (!manage) return null;
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">{(["check-in", "report"] as const).map(kind => <button key={kind} type="button" className={control} disabled={busy || role.status === "off"} onClick={() => void run(kind)}>{t(kind === "check-in" ? "roles.checkinNow" : "roles.reportNow")}</button>)}</div>
    {role.status === "off" && <p>{t("roles.runOff")}</p>}
    {error && <p role="alert">{error}</p>}
    {queued && <p role="status">{t("roles.runQueued")}</p>}
  </div>;
}

export function AgentJob({ agentId, onApps }: { agentId: number; onApps?: () => void }) {
  const t = useT(), manage = useCanManage();
  const [role, setRole] = useState<Role | null>(null), [draft, setDraft] = useState<RoleConfig>(emptyRole), [items, setItems] = useState<RoleItem[]>([]), [presets, setPresets] = useState<Record<string, RoleConfig>>({});
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(false), [notice, setNotice] = useState(""), [todo, setTodo] = useState("");
  const load = useCallback(async () => { try { const [r, i, p] = await Promise.all([roles.get(agentId), roles.items(agentId), roles.presets()]); setRole(r); setDraft(r?.config ?? emptyRole()); setItems(i); setPresets(p); setError(false); } catch { setError(true); } finally { setLoading(false); } }, [agentId]);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);
  async function act(action: () => Promise<unknown>, message = "roles.updated") { setBusy(true); setError(false); setNotice(""); try { await action(); setNotice(message); } catch { setError(true); } finally { setBusy(false); } }
  const field = <K extends keyof RoleConfig>(key: K, value: RoleConfig[K]) => setDraft(d => ({ ...d, [key]: value }));
  const spec = (key: string, value: unknown) => field("checkin_spec", { ...draft.checkin_spec, [key]: value });
  if (loading) return <p role="status">{t("roles.loading")}</p>;
  return <section aria-label={t("roles.job")} className="min-w-0 space-y-4 text-sm">
    {error && <div role="alert">{t("roles.error")} <button type="button" className={control} onClick={() => void load()}>{t("roles.retry")}</button></div>}
    {notice && <p role="status">{t(notice)}</p>}
    {role && <><RoleSwitch role={role} onChanged={setRole} /><RoleRunActions role={role} /><p>{t("roles.next")}: {role.next_checkin ? new Date(role.next_checkin).toLocaleString() : t("roles.none")}</p>{role.last_report_thread_id && <Link className={`${control} inline-flex items-center`} href={`/chat?thread=${role.last_report_thread_id}`}>{t("roles.lastReport")}</Link>}</>}
    {role?.missing_apps?.map(app => <OneTapConnect key={app} provider={app} agentId={agentId} label={t("roles.missingApp", {app})} />)}
    {!role && <p>{t("roles.noJob")}</p>}
    {manage ? <details open={!role}><summary className="min-h-11 cursor-pointer py-3">{t("roles.settings")}</summary>
      <div className="space-y-3">
        {!role && <div className="flex flex-wrap gap-2" aria-label={t("roles.presets")}>{Object.entries(presets).map(([name, config]) => <button key={name} type="button" className={control} disabled={busy} onClick={() => void act(async () => { const r = await roles.save(agentId, {...config, timezone: draft.timezone}); setRole(r); setDraft(r.config); }, "roles.saved")}>{t("roles.preset", {name: config.title})}</button>)}</div>}
        <label className="block">{t("roles.title")}<input className={`${control} block w-full`} maxLength={60} value={draft.title} onChange={e => field("title", e.target.value)} /></label>
        <label className="block">{t("roles.duties")}<textarea className={`${control} block w-full`} rows={4} maxLength={6012} value={draft.duties.join("\n")} onChange={e => field("duties", e.target.value.split("\n"))} /></label>
        <label className="block">{t("roles.timezone")}<input className={`${control} block w-full`} maxLength={80} value={draft.timezone} onChange={e => field("timezone", e.target.value)} /></label>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={draft.any_time} onChange={e => field("any_time", e.target.checked)} />{t("roles.anyTime")}</label>
        {!draft.any_time && <><fieldset><legend>{t("roles.days")}</legend><div className="flex flex-wrap gap-2">{[0,1,2,3,4,5,6].map(day => <label key={day} className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={draft.days.includes(day)} onChange={e => field("days", e.target.checked ? [...draft.days, day] : draft.days.filter(d => d !== day))} />{t(`roles.day.${day}`)}</label>)}</div></fieldset><div className="flex flex-wrap gap-3">{(["start", "end"] as const).map(key => <label key={key}>{t(`roles.${key}`)}<input className={`${control} block`} type="time" value={draft[key]} onChange={e => field(key, e.target.value)} /></label>)}</div></>}
        <label className="block">{t("roles.checkin")}<select className={`${control} block w-full`} value={draft.checkin_kind} onChange={e => { field("checkin_kind", e.target.value as RoleConfig["checkin_kind"]); field("checkin_spec", e.target.value === "interval" ? {every_minutes:60} : e.target.value === "weekdays" ? {days:draft.days,time:"09:00"} : e.target.value === "cron" ? {expression:"0 9 * * 1-5"} : {}); }}>{["interval", "weekdays", "cron", "once", "manual"].map(k => <option key={k} value={k}>{t(`roles.${k}`)}</option>)}</select></label>
        {draft.checkin_kind === "interval" && <label className="block">{t("roles.minutes")}<input className={`${control} block w-full`} type="number" min={5} max={10080} value={Number(draft.checkin_spec.every_minutes ?? 60)} onChange={e => spec("every_minutes", Number(e.target.value))} /></label>}
        {draft.checkin_kind === "cron" && <label className="block">{t("roles.expression")}<input className={`${control} block w-full`} value={String(draft.checkin_spec.expression ?? "")} onChange={e => spec("expression", e.target.value)} /></label>}
        {draft.checkin_kind === "once" && <label className="block">{t("roles.at")}<input className={`${control} block w-full`} type="datetime-local" value={String(draft.checkin_spec.at ?? "")} onChange={e => spec("at", e.target.value)} /></label>}
        {draft.checkin_kind === "weekdays" && <label className="block">{t("roles.time")}<input className={`${control} block w-full`} type="time" value={String(draft.checkin_spec.time ?? "09:00")} onChange={e => spec("time", e.target.value)} /></label>}
        <label className="block">{t("roles.max")}<input className={`${control} block w-full`} type="number" min={1} max={10} value={draft.max_items} onChange={e => field("max_items", Number(e.target.value))} /></label>
        <label className="block">{t("roles.report")}<select className={`${control} block w-full`} value={draft.report_frequency} onChange={e => field("report_frequency", e.target.value as "daily" | "weekly")}><option value="daily">{t("roles.daily")}</option><option value="weekly">{t("roles.weekly")}</option></select></label>
        {draft.report_frequency === "weekly" && <label className="block">{t("roles.reportDay")}<select className={`${control} block w-full`} value={draft.report_day} onChange={e => field("report_day", Number(e.target.value))}>{[0,1,2,3,4,5,6].map(d => <option key={d} value={d}>{t(`roles.day.${d}`)}</option>)}</select></label>}
        <label className="block">{t("roles.reportTime")}<input className={`${control} block w-full`} type="time" value={draft.report_time} onChange={e => field("report_time", e.target.value)} /></label>
        <p>{t("roles.appsHelp")}</p>{onApps && <button type="button" className={control} onClick={onApps}>{t("roles.apps")}</button>}
        <div className="flex flex-wrap gap-2"><button type="button" className={control} disabled={busy || !draft.title.trim()} onClick={() => void act(async () => { const r = await roles.save(agentId, {...draft, duties: draft.duties.filter(d => d.trim()), checkin_spec: draft.checkin_kind === "weekdays" ? {...draft.checkin_spec, days:draft.days} : draft.checkin_spec}); setRole(r); setDraft(r.config); }, "roles.saved")}>{t("roles.save")}</button>{role && <button type="button" className={control} disabled={busy} onClick={() => void act(async () => { await roles.remove(agentId); setRole(null); setDraft(emptyRole()); })}>{t("roles.remove")}</button>}</div>
      </div>
    </details> : <p>{t("roles.readOnly")}</p>}
    {role && <><h3 className="font-semibold">{t("roles.todos")}</h3><label className="block">{t("roles.todoTitle")}<input className={`${control} block w-full`} maxLength={200} value={todo} onChange={e => setTodo(e.target.value)} /></label><button type="button" className={control} disabled={busy || !todo.trim()} onClick={() => void act(async () => { await roles.add(agentId, todo); setTodo(""); setItems(await roles.items(agentId)); })}>{t("roles.add")}</button></>}
    {!items.length && <p>{t("roles.noTodos")}</p>}
    {columns.map(column => { const group = items.filter(i => i.column_key === column); return group.length ? <section key={column} className="space-y-2"><h4 className="font-medium">{t(`roles.${column}`)}</h4>{group.map(item => <article key={item.id} className="min-w-0 space-y-2 rounded-field border border-line p-3"><p className="wrap-anywhere">{item.title}</p><select aria-label={t("roles.priority", {title:item.title})} className={control} disabled={!manage || busy} value={item.priority} onChange={e => void act(async () => { await roles.priority(agentId, item, e.target.value); setItems(await roles.items(agentId)); })}>{["low", "normal", "high", "urgent"].map(p => <option key={p} value={p}>{t(`roles.${p}`)}</option>)}</select>{item.execution_thread_id && <Link className={`${control} inline-flex items-center`} href={`/chat?thread=${item.execution_thread_id}`}>{t("roles.history")}</Link>}</article>)}</section> : null; })}
    <Link className={`${control} inline-flex items-center`} href="/chat?view=planner">{t("roles.tasks")}</Link>
  </section>;
}

export function TeamAtWork() {
  const t = useT(); const [rows, setRows] = useState<Role[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState(false), [selected, setSelected] = useState<number | null>(null);
  const load = useCallback(async () => { try { setRows(await roles.list()); setError(false); } catch { setError(true); } finally { setLoading(false); } }, []);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);
  return <section aria-label={t("roles.overview")} className="min-w-0 space-y-4 p-4"><h2 className="font-semibold">{t("roles.overview")}</h2>{loading && <p role="status">{t("roles.loading")}</p>}{error && <p role="alert">{t("roles.error")}</p>}<button type="button" className={control} onClick={() => void load()}>{t("roles.retry")}</button>{!loading && !error && !rows.length && <p>{t("roles.empty")}</p>}{rows.map(role => <article key={role.agent_id} className="min-w-0 space-y-2 rounded-field border border-line p-3"><h3 className="wrap-anywhere">{role.agent_name} · {role.config.title}</h3><RoleSwitch role={role} onChanged={r => setRows(rows.map(old => old.agent_id === r.agent_id ? r : old))} /><p>{t("roles.next")}: {role.next_checkin ? new Date(role.next_checkin).toLocaleString() : t("roles.none")}</p><p>{t("roles.counts", {open:role.open_count, waiting:role.waiting_count})}</p>{role.last_report_thread_id && <Link className={`${control} inline-flex items-center`} href={`/chat?thread=${role.last_report_thread_id}`}>{t("roles.lastReport")}</Link>}<button type="button" className={control} onClick={() => setSelected(selected === role.agent_id ? null : role.agent_id)}>{t("roles.job")}</button>{selected === role.agent_id && <AgentJob agentId={role.agent_id} />}</article>)}</section>;
}
