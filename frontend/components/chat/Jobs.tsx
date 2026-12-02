"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import * as PopoverDialog from "@radix-ui/react-dialog";
import { api, type Agent, type Engine, type Thread } from "@/lib/api";
import { jobs, type Job, type JobFile } from "@/lib/jobs";
import { formatBytes } from "@/lib/everyday";
import { useT } from "@/lib/use-i18n";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { Markdown } from "./Markdown";
import { EmptyPanel, ErrorState, LoadingState } from "./PanelState";

const control = "block min-h-11 w-full min-w-0 rounded-field border border-line bg-surface px-3 py-2 text-sm";
const tap = "min-h-11 min-w-11";
const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

export function JobStartDialog({ agents, thread, agentId, goal = "", files = [], workItemId, onClose, onCreated }: {
  agents: Agent[]; thread?: Thread | null; agentId?: number | null; goal?: string; files?: File[]; workItemId?: number;
  onClose: () => void; onCreated: (job: Job) => void;
}) {
  const t = useT(), id = useId();
  const [selected, setSelected] = useState(thread?.agent_id ?? agentId ?? 0);
  const [text, setText] = useState(goal);
  const [attached, setAttached] = useState(files);
  const [engines, setEngines] = useState<Engine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ thread: number; attachments: string[]; key: string } | null>(null);
  const [locked, setLocked] = useState(false);
  const [tick, setTick] = useState(0);
  const submitting = useRef(false);
  useEffect(() => {
    let live = true;
    api.getEngines().then(value => { if (live) { setEngines(value); setError(null); } }).catch(err => { if (live) setError(message(err, t("jobs.error"))); });
    return () => { live = false; };
  }, [t, tick]);
  const agent = agents.find(a => a.id === selected);
  const engine = engines?.find(e => e.id === (thread?.provider ?? agent?.provider));
  const unavailable = engine && !engine.capabilities.plan ? t("jobs.unsupported") : engine && !engine.available ? engine.reason ?? t("jobs.engineUnavailable") : null;
  async function start(event: React.FormEvent) {
    event.preventDefault();
    if (submitting.current || !agent || !engine?.capabilities.plan) return;
    submitting.current = true; setBusy(true); setError(null); setLocked(true);
    try {
      if (!pending.current) pending.current = { thread: thread?.id ?? (await api.createThread(agent.id)).id, attachments: [], key: crypto.randomUUID() };
      const receipt = pending.current;
      for (let i = receipt.attachments.length; i < attached.length; i++) receipt.attachments.push((await api.uploadAttachment(receipt.thread, attached[i])).id);
      const job = await jobs.create({ thread_id: receipt.thread, agent_id: selected, goal: text.trim(), attachment_ids: receipt.attachments, request_key: receipt.key, work_item_id: workItemId });
      onCreated(job);
    } catch (err) { setError(message(err, t("jobs.error"))); }
    finally { submitting.current = false; setBusy(false); }
  }
  return <Dialog open title={t("jobs.start")} description={t("jobs.startHelp")} onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <form data-job-surface onSubmit={event => void start(event)} className="min-w-0 space-y-4">
      {error && <ErrorState message={error} onRetry={!engines ? () => setTick(n => n + 1) : undefined} />}
      {!engines ? !error && <LoadingState rows={2} /> : <>
        <fieldset disabled={busy || locked} className="min-w-0 space-y-4">
          <label className="block text-sm" htmlFor={`${id}-agent`}>{t("jobs.agent")}<Select aria-label={t("jobs.agent")} id={`${id}-agent`} className={control} value={selected} disabled={!!thread?.agent_id} onChange={e => setSelected(Number(e.target.value))}>
            <option value={0}>{t("jobs.chooseAgent")}</option>{agents.filter(a => !a.archived_at).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select></label>
          <label className="block text-sm" htmlFor={`${id}-goal`}>{t("jobs.goal")}<textarea aria-label={t("jobs.goal")} id={`${id}-goal`} className={control} required maxLength={20000} rows={5} value={text} onChange={e => setText(e.target.value)} /></label>
          <p className="break-all text-sm text-muted">{t("jobs.workspace")}: {thread?.workspace_path ?? agent?.workspace_path ?? t("jobs.defaultWorkspace")}</p>
          <label className="block text-sm" htmlFor={`${id}-files`}>{t("jobs.attachments")}<input id={`${id}-files`} type="file" multiple className={`${control} max-w-full`} onChange={e => setAttached([...attached, ...Array.from(e.target.files ?? [])].slice(0, 8))} /></label>
          {attached.map((file, index) => <div className="flex min-w-0 items-center gap-2" key={index}><span className="min-w-0 flex-1 break-all text-sm">{file.name}</span><Button className={tap} onClick={() => setAttached(attached.filter((_, i) => i !== index))} aria-label={t("jobs.removeFile", { name: file.name })}>{t("jobs.remove")}</Button></div>)}
        </fieldset>
        {unavailable && <p role="status" className="text-sm text-warning">{unavailable}</p>}
        {locked && !busy && <p className="text-sm text-muted">{t("jobs.retrySame")}</p>}
        <Button className={tap} type="submit" variant="primary" loading={busy} disabled={!selected || !text.trim() || !engine || !!unavailable}>{t(locked ? "jobs.retry" : "jobs.plan")}</Button>
      </>}
    </form>
  </Dialog>;
}

function JobCard({ job, onChanged, onResult }: { job: Job; onChanged: () => void; onResult: (job: Job) => void }) {
  const t = useT(), id = useId();
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false), [correction, setCorrection] = useState("");
  async function act(action: "approve" | "cancel" | "change") {
    setBusy(true); setError(null);
    try { await jobs.act(job.id, action, correction); setChanging(false); onChanged(); }
    catch (err) { setError(message(err, t("jobs.error"))); }
    finally { setBusy(false); }
  }
  return <article data-job-surface className="min-w-0 space-y-3 rounded-field border border-line bg-surface p-4 text-sm" aria-label={t("jobs.card", { id: job.id })}>
    <p className="font-medium">{t("jobs.card", { id: job.id })} · {t(`jobs.status.${job.status}`)}</p>
    <p className="whitespace-pre-wrap break-words">{job.goal}</p>
    {job.error && <p className="text-warning">{job.error}</p>}
    {job.status === "waiting_for_approval" && <>
      <h3 className="font-medium">{t("jobs.planTitle")}</h3><div className="max-h-96 overflow-y-auto break-words [overflow-wrap:anywhere]"><Markdown text={job.plan ?? ""} threadId={job.thread_id} workspacePath={job.workspace} /></div>
      <p className="text-muted">{t("jobs.approvalHelp")}</p>
      {changing && <label htmlFor={`${id}-correction`} className="block">{t("jobs.correction")}<textarea aria-label={t("jobs.correction")} id={`${id}-correction`} className={control} maxLength={20000} rows={3} value={correction} onChange={e => setCorrection(e.target.value)} /></label>}
      <div className="flex flex-wrap gap-2">
        <Button className={tap} variant="primary" disabled={busy} onClick={() => void act("approve")}>{t("jobs.approve")}</Button>
        <Button className={tap} disabled={busy || (changing && !correction.trim())} onClick={() => changing ? void act("change") : setChanging(true)}>{t(changing ? "jobs.replan" : "jobs.change")}</Button>
        <Button className={tap} disabled={busy} onClick={() => void act("cancel")}>{t("common.cancel")}</Button>
      </div>
    </>}
    {job.status === "planning" && <p role="status" className="text-muted">{t("jobs.planningHelp")}</p>}
    {job.status === "running" && <p className="text-muted">{t("jobs.runningHelp")}</p>}
    {job.summary && <div className="line-clamp-4 break-words [overflow-wrap:anywhere]"><Markdown text={job.summary} threadId={job.thread_id} workspacePath={job.workspace} /></div>}
    {!!job.skipped && <p className="text-warning">{t("jobs.skipped", { count: job.skipped })}</p>}
    {error && <ErrorState message={error} />}
    <div className="flex flex-wrap gap-2">
      <Link className={`${tap} inline-flex items-center text-accent underline`} href={`/chat?thread=${job.thread_id}`}>{t("jobs.conversation")}</Link>
      {job.checkpoint_at && <Button className={tap} onClick={() => onResult(job)}>{t("jobs.result")}</Button>}
    </div>
  </article>;
}

export function JobCards({ threadId, showEmpty = false, popover = false }: { threadId?: number; showEmpty?: boolean; popover?: boolean }) {
  const t = useT();
  const [items, setItems] = useState<Job[] | null>(null), [error, setError] = useState<string | null>(null), [tick, setTick] = useState(0);
  const [result, setResult] = useState<Job | null>(null), [more, setMore] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () => jobs.list(threadId).then(value => { if (live) { setItems(previous => previous && previous.length > 100 ? [...value, ...previous.filter(p => p.id < (value.at(-1)?.id ?? Infinity))] : value); setMore(value.length === 100); setError(null); } }).catch(err => { if (live) setError(message(err, t("jobs.error"))); });
    void load(); const timer = setInterval(() => void load(), 2500);
    return () => { live = false; clearInterval(timer); };
  }, [threadId, t, tick]);
  const content = <div className="min-w-0 space-y-3" data-job-surface>
    {error && <ErrorState message={error} onRetry={() => setTick(n => n + 1)} />}
    {items === null && !error && <LoadingState rows={1} />}
    {items?.length === 0 && showEmpty && <EmptyPanel title={t("jobs.empty")} description={t("jobs.emptyHelp")} />}
    {items?.map(job => <JobCard key={job.id} job={job} onChanged={() => setTick(n => n + 1)} onResult={setResult} />)}
    {more && <Button className={tap} onClick={async () => { try { const next = await jobs.list(threadId, items?.at(-1)?.id); setItems(current => [...(current ?? []), ...next]); setMore(next.length === 100); } catch (err) { setError(message(err, t("jobs.error"))); } }}>{t("jobs.more")}</Button>}
    {result && <JobResult jobId={result.id} onClose={() => { setResult(null); setTick(n => n + 1); }} />}
  </div>;
  if (!popover) return content;
  if (!error && !items?.length) return null;
  return <PopoverDialog.Root>
    <PopoverDialog.Trigger className="jobs-toggle">{(items?.length ?? 0) === 1 ? t("messenger.job") : t("messenger.jobs", { count: items?.length ?? 0 })}</PopoverDialog.Trigger>
    <PopoverDialog.Portal>
      <PopoverDialog.Overlay className="jobs-overlay" />
      <PopoverDialog.Content className="jobs-popover" aria-describedby={undefined}>
        <header><PopoverDialog.Title>{t("jobs.title")}</PopoverDialog.Title><PopoverDialog.Close aria-label={t("common.close")}>×</PopoverDialog.Close></header>
        {content}
      </PopoverDialog.Content>
    </PopoverDialog.Portal>
  </PopoverDialog.Root>;
}

function FileRow({ file, job }: { file: JobFile; job: Job }) {
  const t = useT();
  const [diff, setDiff] = useState<Awaited<ReturnType<typeof jobs.diff>> | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  async function open(download = false) {
    setBusy(true); setError(null);
    try {
      if (download) {
        const url = await jobs.download(job.id, file.id), link = document.createElement("a");
        link.href = url; link.download = file.path.split("/").at(-1) ?? "file"; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else setDiff(await jobs.diff(job.id, file.id));
    } catch (err) { setError(message(err, t("jobs.error"))); }
    finally { setBusy(false); }
  }
  return <li className="min-w-0 space-y-2 rounded-field border border-line p-3 text-sm">
    <p className="break-all font-medium">{file.path}</p>
    <p className="text-muted">{t(`jobs.file.${file.change ?? "unchanged"}`)} · {formatBytes(file.before?.size ?? 0)} → {formatBytes(file.after?.size ?? 0)}</p>
    <p className="text-xs text-muted">{t("jobs.mode")}: {file.before?.mode.toString(8) ?? "—"} → {file.after?.mode.toString(8) ?? "—"}</p>
    {file.before?.skipped && <p className="text-warning">{t("jobs.cannotRestore")}: {t(`jobs.reason.${file.before.skipped}`)}</p>}
    {file.undo && <p role="status" className={file.undo === "restored" ? "text-muted" : "text-warning"}>{t(`jobs.reason.${file.undo}`)}</p>}
    {job.can_review && <div className="flex flex-wrap gap-2">
      {!job.checkpoint_deleted_at && file.change && <Button className={tap} disabled={busy} onClick={() => void open()}>{t("jobs.diff")}</Button>}
      {file.after?.kind === "file" && <Button className={tap} disabled={busy} onClick={() => void open(true)}>{t("jobs.download")}</Button>}
    </div>}
    {error && <ErrorState message={error} />}
    {diff && <>{diff.text ? <pre className="max-h-96 overflow-y-auto whitespace-pre-wrap break-all rounded-field bg-surface p-2 text-xs">{diff.text}</pre> : <p className="text-muted">{t(diff.reason ? `jobs.reason.${diff.reason}` : "jobs.noTextChange")}</p>}{diff.truncated && <p className="text-warning">{t("jobs.truncated")}</p>}</>}
  </li>;
}

export function JobResult({ jobId, onClose }: { jobId: number; onClose: () => void }) {
  const t = useT();
  const [job, setJob] = useState<Job | null>(null), [files, setFiles] = useState<JobFile[] | null>(null), [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false), [confirm, setConfirm] = useState(false);
  const [all, setAll] = useState(false), [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    Promise.all([jobs.get(jobId), jobs.files(jobId, 0, all)]).then(([j, page]) => { if (live) { setJob(j); setFiles(page.files); setTotal(page.total); setError(null); } }).catch(err => { if (live) setError(message(err, t("jobs.error"))); });
    return () => { live = false; };
  }, [jobId, all, tick, t]);
  async function act(action: "accept" | "undo") {
    setBusy(true); setError(null);
    try { setJob(await jobs.act(jobId, action)); setTick(n => n + 1); setConfirm(false); }
    catch (err) { setError(message(err, t("jobs.error"))); }
    finally { setBusy(false); }
  }
  return <Dialog open title={t("jobs.result")} description={t("jobs.resultHelp")} size="wide" onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <div data-job-surface className="min-w-0 space-y-4">
      {error && <ErrorState message={error} onRetry={() => setTick(n => n + 1)} />}
      {!job || !files ? !error && <LoadingState /> : <>
        <p className="font-medium" role="status">{t(`jobs.status.${job.status}`)}</p>
        <div className="min-w-0 break-words [overflow-wrap:anywhere]"><Markdown text={job.summary ?? job.error ?? t("jobs.noSummary")} threadId={job.thread_id} workspacePath={job.workspace} /></div>
        {job.outcome && <p className="text-muted">{t(`jobs.outcome.${job.outcome}`)}</p>}
        {!!job.skipped && <p className="text-warning">{t("jobs.skipped", { count: job.skipped })}</p>}
        {job.checkpoint_deleted_at && <p className="text-warning">{t("jobs.expired")}</p>}
        {!job.can_review && <p className="text-muted">{t("jobs.ownerReview")}</p>}
        {job.can_review && job.status === "ready_for_review" && job.finished_at && <div className="space-y-3">
          {confirm && <p>{t("jobs.undoHelp")}</p>}
          <div className="flex flex-wrap gap-2">
            <Button className={tap} variant="primary" loading={busy} onClick={() => void act("accept")}>{t("jobs.accept")}</Button>
            <Button className={tap} variant="danger" disabled={busy || !!job.checkpoint_deleted_at} onClick={() => confirm ? void act("undo") : setConfirm(true)}>{t(confirm ? "jobs.confirmUndo" : "jobs.undo")}</Button>
          </div>
        </div>}
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={all} onChange={e => { setFiles(null); setAll(e.target.checked); }} />{t("jobs.manifest")}</label>
        <p className="text-sm text-muted">{t("jobs.fileCount", { count: total })}</p>
        {!files.length && <EmptyPanel title={t("jobs.noChanges")} />}
        <ul className="min-w-0 space-y-3">{files.map(file => <FileRow key={`${file.id}-${tick}`} file={file} job={job} />)}</ul>
        {files.length < total && <Button className={tap} disabled={busy} onClick={async () => { setBusy(true); try { const page = await jobs.files(jobId, files.length, all); setFiles([...files, ...page.files]); } catch (err) { setError(message(err, t("jobs.error"))); } finally { setBusy(false); } }}>{t("jobs.more")}</Button>}
      </>}
    </div>
  </Dialog>;
}

export function JobsPanel({ onClose }: { onClose: () => void }) {
  const t = useT();
  return <Dialog open size="wide" title={t("jobs.title")} description={t("jobs.listHelp")} onOpenChange={open => { if (!open) onClose(); }}><JobCards showEmpty /></Dialog>;
}

// Keep the plan available in history while its card owns the approval actions.
export function JobPlanningReply({ jobId, text, live = false, incomplete = false, threadId, workspacePath }: {
  jobId: number; text: string; live?: boolean; incomplete?: boolean; threadId: number | null; workspacePath: string | null;
}) {
  const t = useT();
  return <details data-job-planning-reply className="group min-w-0 rounded-field border border-line text-sm">
    <summary className="min-h-11 min-w-11 cursor-pointer rounded-field px-3 py-3 text-muted focus-visible:outline-2 focus-visible:outline-accent">
      {t(live ? "jobs.planStreaming" : incomplete ? "jobs.planIncomplete" : "jobs.planReady", { id: jobId })}
    </summary>
    <div className="min-w-0 break-words px-3 pb-3 [overflow-wrap:anywhere]">
      <Markdown text={text} threadId={live ? null : threadId} workspacePath={workspacePath} />
    </div>
  </details>;
}
