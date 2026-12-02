"use client";

import Link from "next/link";
import { FileCode2, History, Pencil, Play, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, request, type Agent } from "@/lib/api";
import { formatBytes } from "@/lib/pages";
import { relativeTime } from "@/lib/relative-time";
import {
  byteLength, diffCounts, foldDiff, formatDuration, formatRunTime, lineDiff, parseDetail, parseRoutines, parseRun, parseRuns, resultSummary,
  runResult, runTone, schedulePreview, scheduleWords, scriptLines, shortHash, SCRIPT_MAX_BYTES,
  type DiffRow, type ScriptRoutine, type ScriptRoutineDetail, type ScriptRun, type Words,
} from "@/lib/script-routines";
import { useLocale, useT } from "@/lib/use-i18n";
import { useSession } from "@/components/AuthGate";
import { Badge } from "@/components/ui/Badge";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyPanel } from "./PanelState";

const ROW_BUTTON = "script-control inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[13px] font-medium text-ink hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50";
const REFRESH_MS = 5_000;
const POLL_MS = 600;
const WAIT_MS = 330_000;

type Translate = (key: string, params?: Record<string, string | number>) => string;
const say = (t: Translate, words: Words) => t(words.key, words.params);

// A script, shown as text for the owner to read: numbered lines in a block that scrolls inside itself.
// The script is the bot's own text; it is never run, parsed or put anywhere as markup by this page.
export function ScriptCode({ lines, label, testId = "script-code" }: { lines: string[]; label: string; testId?: string }) {
  return (
    <div className="script-code" dir="ltr" tabIndex={0} role="region" aria-label={label} data-testid={testId}>
      <ol>
        {lines.map((line, index) => (
          <li key={index} className="script-line"><span className="script-n" aria-hidden="true">{index + 1}</span><span className="script-text">{line}</span></li>
        ))}
      </ol>
    </div>
  );
}

// What changed between the approved script and the proposed one. Added and removed lines carry a sign and
// a spoken word, never colour alone; long unchanged stretches are folded.
export function ScriptDiff({ rows, label }: { rows: DiffRow[]; label: string }) {
  const t = useT();
  return (
    <div className="script-code" dir="ltr" tabIndex={0} role="region" aria-label={label} data-testid="script-diff">
      <ol>
        {rows.map((row, index) => row.type === "skip" ? (
          <li key={index} className="script-skip" dir="auto" data-diff="skip">{t("scripts.review.skipped", { n: row.count })}</li>
        ) : (
          <li key={index} className="script-line" data-diff={row.type}>
            <span className="script-n" aria-hidden="true">{row.type === "add" ? row.after : row.before}</span>
            <span className="script-mark" aria-hidden="true">{row.type === "add" ? "+" : row.type === "del" ? "-" : " "}</span>
            {row.type !== "same" && <span className="sr-only">{t(row.type === "add" ? "scripts.review.added" : "scripts.review.removed")}: </span>}
            <span className="script-text">{row.text}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function useAdmin(): boolean {
  const { session } = useSession();
  return session?.scopes.includes("admin") === true;
}

// The owner's card for one proposal: everything they need to decide, and the whole script. Approving sends
// back the digest of the script that is on screen; the server refuses when the stored one differs.
export function ScriptReviewDialog({ routineId, agentName, onClose, onDecided, routinesLink = false }: {
  routineId: number;
  agentName?: string | null;
  onClose: () => void;
  onDecided?: () => void;
  // Opened from a conversation: after approving, point at Routines, where it is tested and switched on.
  routinesLink?: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const admin = useAdmin();
  const [detail, setDetail] = useState<ScriptRoutineDetail | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error" | "gone">("loading");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<"approved" | "approvedChange" | "rejected" | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    request<unknown>(`/script-routines/${routineId}`, { signal: controller.signal }).then(body => {
      if (controller.signal.aborted) return;
      const parsed = parseDetail(body);
      setDetail(parsed);
      setState(parsed === null ? "error" : parsed.proposal === null ? "gone" : "ready");
    }, error => {
      if (controller.signal.aborted) return;
      setState(error instanceof ApiError && error.status === 404 ? "gone" : "error");
    });
    return () => controller.abort();
  }, [routineId, tick]);

  const proposal = detail?.proposal ?? null;
  const approved = detail?.approved ?? null;
  const change = proposal !== null && approved !== null;
  const preview = useMemo(() => proposal ? schedulePreview(proposal.schedule, locale) : null, [proposal, locale]);
  const diff = useMemo(() => proposal && approved ? lineDiff(approved.script, proposal.script) : [], [proposal, approved]);
  const counts = diffCounts(diff);
  const lines = useMemo(() => proposal ? scriptLines(proposal.script) : [], [proposal]);

  const decide = async (decision: "approve" | "reject") => {
    if (!proposal || busy) return;
    setBusy(decision); setProblem(null);
    try {
      await request<unknown>(`/script-routines/${routineId}/proposal/${decision}`, {
        method: "POST",
        body: decision === "approve" ? JSON.stringify({ sha256: proposal.sha256, needs_network: proposal.needs_network }) : undefined,
      });
      setDone(decision === "reject" ? "rejected" : change ? "approvedChange" : "approved");
      onDecided?.();
    } catch (error) {
      const code = error instanceof ApiError ? error.code : null;
      if (code === "proposal_changed" || code === "no_proposal") { setProblem(t("scripts.review.changed")); setTick(n => n + 1); }
      else setProblem(t("scripts.review.decideError"));
    } finally {
      setBusy(null);
    }
  };

  const title = detail ? t(change ? "scripts.review.titleChange" : "scripts.review.title", { name: proposal?.name ?? detail.name }) : t("scripts.review.titleLoading");
  const network = (on: boolean) => t(on ? "scripts.review.networkWordOn" : "scripts.review.networkWordOff");
  const limits = detail?.limits ?? {};
  const footer = done !== null || state !== "ready" || !proposal ? <Button onClick={onClose}>{t("common.close")}</Button> : admin ? (
    <>
      <Button variant="danger" loading={busy === "reject"} disabled={busy !== null} onClick={() => void decide("reject")} data-testid="script-reject">{t("scripts.review.reject")}</Button>
      <Button variant="primary" loading={busy === "approve"} disabled={busy !== null} onClick={() => void decide("approve")} data-testid="script-approve">{t("scripts.review.approve")}</Button>
    </>
  ) : <Button onClick={onClose}>{t("common.close")}</Button>;

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }} title={title} size="lg" footer={footer}>
      <div className="flex min-w-0 flex-col gap-4" data-testid="script-review" data-state={done ?? state}>
        {state === "loading" && (
          <div role="status" aria-busy="true" className="flex flex-col gap-2">
            <span className="sr-only">{t("scripts.review.loading")}</span>
            <Skeleton className="h-10" /><Skeleton className="h-24" /><Skeleton className="h-48" />
          </div>
        )}
        {state === "error" && (
          <Banner tone="danger" action={<Button size="sm" className="min-h-11" onClick={() => { setState("loading"); setTick(n => n + 1); }}>{t("scripts.section.retry")}</Button>}>{t("scripts.review.error")}</Banner>
        )}
        {state === "gone" && done === null && <Banner tone="info">{t("scripts.review.gone")}</Banner>}
        {done !== null && (
          <Banner tone="success">
            <span data-testid="script-decided">{t(done === "rejected" ? "scripts.review.rejected" : done === "approvedChange" ? "scripts.review.approvedChange" : "scripts.review.approved")}</span>
            {routinesLink && done !== "rejected" && <> <Link className="script-control inline-flex min-h-11 min-w-11 items-center underline" href="/chat?view=routines" onClick={onClose}>{t("scripts.card.routines")}</Link></>}
          </Banner>
        )}
        {state === "ready" && proposal && preview && done === null && (
          <>
            <Banner tone="info">{t(change ? "scripts.review.leadChange" : "scripts.review.lead")}</Banner>
            {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
            <dl className="script-facts text-sm">
              {agentName && <><dt>{t("scripts.review.bot")}</dt><dd dir="auto">{agentName}</dd></>}
              <dt>{t("scripts.review.schedule")}</dt>
              <dd>
                <p data-testid="script-schedule">{say(t, preview.words)}</p>
                {preview.next.length > 0 ? (
                  <>
                    <p className="mt-1 text-xs text-muted">{t("scripts.review.nextRuns")}</p>
                    <ol className="text-xs" data-testid="script-next-runs">{preview.next.map(when => <li key={when}>{when}</li>)}</ol>
                  </>
                ) : <p className="mt-1 text-xs text-muted">{t("scripts.review.noNextRuns")}</p>}
              </dd>
              <dt>{t("scripts.review.network")}</dt>
              <dd data-testid="script-network" data-network={proposal.needs_network ? "on" : "off"}>
                {proposal.needs_network ? <Badge tone="warning" className="rounded-field text-start">{t("scripts.review.networkOn")}</Badge> : t("scripts.review.networkOff")}
              </dd>
              <dt>{t("scripts.review.limits")}</dt>
              <dd data-testid="script-limits">{t("scripts.review.limitsText", { seconds: proposal.timeout_seconds, memory: Math.round((limits.memory_bytes ?? 0) / 1048576),
                processes: limits.max_processes ?? 0, output: Math.round((limits.output_max_bytes ?? 0) / 1024) })}</dd>
            </dl>
            <section className="min-w-0">
              <h3 className="text-sm font-semibold">{t("scripts.review.explanation")}</h3>
              <p className="text-xs text-muted">{t("scripts.review.explanationNote")}</p>
              <blockquote dir="auto" className="mt-2 whitespace-pre-wrap break-words border-s-2 border-line ps-3 text-sm" data-testid="script-explanation">{proposal.explanation}</blockquote>
            </section>
            {change && approved && (
              <section className="min-w-0" data-testid="script-changes">
                <h3 className="text-sm font-semibold">{t("scripts.review.changes")}</h3>
                <ul className="mt-1 list-disc ps-5 text-sm">
                  {approved.schedule.summary !== proposal.schedule.summary && (
                    <li data-testid="script-changed-schedule">{t("scripts.review.changedSchedule", { old: say(t, scheduleWords(approved.schedule, locale)), new: say(t, preview.words) })}</li>
                  )}
                  {approved.needs_network !== proposal.needs_network && (
                    <li data-testid="script-changed-network">{t("scripts.review.changedNetwork", { old: network(approved.needs_network), new: network(proposal.needs_network) })}</li>
                  )}
                  {approved.timeout_seconds !== proposal.timeout_seconds && (
                    <li>{t("scripts.review.changedLimit", { old: approved.timeout_seconds, new: proposal.timeout_seconds })}</li>
                  )}
                </ul>
                {counts.added + counts.removed === 0 ? <p className="mt-1 text-sm text-muted">{t("scripts.review.noScriptChange")}</p> : (
                  <>
                    <p className="mt-1 text-xs text-muted" data-testid="script-diff-meta">{t("scripts.review.changesMeta", counts)}</p>
                    <div className="mt-2"><ScriptDiff rows={foldDiff(diff)} label={t("scripts.review.changesLabel")} /></div>
                  </>
                )}
              </section>
            )}
            <section className="min-w-0">
              <h3 className="text-sm font-semibold">{t(change ? "scripts.review.newScript" : "scripts.review.script")}</h3>
              <p className="text-xs text-muted" data-testid="script-meta">{t("scripts.review.scriptMeta", { lines: lines.length, size: formatBytes(proposal.size_bytes) })}</p>
              <p className="break-all text-xs text-muted">{t("scripts.review.sha")} <span dir="ltr" className="font-mono" data-testid="script-sha">{proposal.sha256}</span></p>
              <div className="mt-2"><ScriptCode lines={lines} label={t("scripts.review.scriptLabel", { lines: lines.length })} /></div>
            </section>
            {!admin && <p className="text-sm text-muted" data-testid="script-owner-only">{t("scripts.review.ownerOnly")}</p>}
          </>
        )}
      </div>
    </Dialog>
  );
}

function ScriptEditDialog({ routine, onClose, onSaved }: { routine: ScriptRoutineDetail; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const [draft, setDraft] = useState(routine.approved?.script ?? "");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const size = byteLength(draft);
  const tooLarge = size > SCRIPT_MAX_BYTES;
  // After a mismatch pause the stored text is not the approved one: the owner may read it and approve it as it is.
  const same = draft === (routine.approved?.script ?? "") && routine.approved?.sha256 === routine.approved_sha256;

  const save = async () => {
    setBusy(true); setProblem(null);
    try {
      await request<unknown>(`/script-routines/${routine.id}/script`, { method: "PUT", body: JSON.stringify({ script: draft, confirm: true }) });
      onSaved();
    } catch (error) {
      setProblem(error instanceof ApiError && error.message ? error.message : t("scripts.edit.error"));
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Dialog open onOpenChange={open => { if (!open) onClose(); }} title={t("scripts.edit.title", { name: routine.name })} size="lg" focusFirstField
        footer={<><Button disabled={busy} onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" disabled={same || tooLarge || !draft.trim() || busy} onClick={() => setConfirming(true)} data-testid="script-edit-save">{t("scripts.edit.save")}</Button></>}>
        <div className="flex min-w-0 flex-col gap-2" data-testid="script-edit">
          <label className="text-sm font-medium" htmlFor="script-edit-text">{t("scripts.edit.label")}</label>
          <textarea id="script-edit-text" dir="ltr" spellCheck={false} autoCapitalize="off" autoCorrect="off" value={draft} onChange={event => setDraft(event.target.value)}
            className="script-editor" rows={16} aria-describedby="script-edit-help" />
          <p id="script-edit-help" className="text-xs text-muted">{t("scripts.edit.help")} {t("scripts.edit.size", { size: formatBytes(size) })}</p>
          {tooLarge && <p role="alert" className="text-sm text-danger">{t("scripts.edit.tooLarge")}</p>}
          {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
        </div>
      </Dialog>
      <ConfirmDialog open={confirming} onOpenChange={open => { if (!open) setConfirming(false); }} title={t("scripts.edit.confirmTitle")}
        confirmLabel={t("scripts.edit.confirm")} cancelLabel={t("common.cancel")} loading={busy} onConfirm={() => void save()}>
        <p className="text-sm">{t("scripts.edit.confirmBody")}</p>
      </ConfirmDialog>
    </>
  );
}

function RunOutput({ run, label }: { run: ScriptRun; label: string }) {
  const t = useT();
  const body = run.output || run.error || "";
  if (!body) return <p className="text-xs text-muted">{t("scripts.test.empty")}</p>;
  return <ScriptCode lines={scriptLines(run.output ? run.output : run.error ?? "")} label={label} testId="script-output" />;
}

function ScriptHistoryDialog({ routine, onClose, onOpenChat }: { routine: ScriptRoutine; onClose: () => void; onOpenChat?: () => void }) {
  const t = useT();
  const locale = useLocale();
  const [runs, setRuns] = useState<ScriptRun[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    request<unknown>(`/script-routines/${routine.id}/runs`, { signal: controller.signal }).then(body => {
      if (!controller.signal.aborted) { setRuns(parseRuns(body)); setFailed(false); }
    }, () => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [routine.id, tick]);
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }} title={t("scripts.history.title", { name: routine.name })} size="lg">
      <div className="flex min-w-0 flex-col gap-3" data-testid="script-history">
        <p className="text-xs text-muted">{t("scripts.history.intro")}</p>
        {failed && <Banner tone="danger" action={<Button size="sm" className="min-h-11" onClick={() => { setFailed(false); setTick(n => n + 1); }}>{t("scripts.section.retry")}</Button>}>{t("scripts.history.error")}</Banner>}
        {!failed && runs === null && (
          <div role="status" aria-busy="true" className="flex flex-col gap-2"><span className="sr-only">{t("scripts.history.loading")}</span><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
        )}
        {!failed && runs !== null && runs.length === 0 && <EmptyPanel title={t("scripts.history.empty")} icon={<History size={22} aria-hidden="true" />} />}
        {!failed && runs !== null && runs.length > 0 && (
          <ul className="flex flex-col gap-2">
            {runs.map(run => (
              <li key={run.id} className="min-w-0 rounded-card border border-line bg-raised p-3" data-testid="script-run" data-state={run.state}>
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge tone={runTone(run.state)}>{say(t, runResult(run))}</Badge>
                  <span>{formatRunTime(run.started_at, locale)}</span>
                </p>
                <p className="mt-1 text-xs text-muted">{t("scripts.history.meta", { trigger: t(`scripts.history.trigger.${run.trigger}`), duration: formatDuration(run.duration_ms) || "0.0 s", sha: shortHash(run.sha256) })}</p>
                {run.woke_bot && (
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs">
                    <span>{t("scripts.history.woke")}</span>
                    {run.thread_id !== null && <Link className="script-control inline-flex min-h-11 min-w-11 items-center underline" href={`/chat?thread=${run.thread_id}`} onClick={onOpenChat}>{t("scripts.history.openChat")}</Link>}
                  </p>
                )}
                {run.notices > 0 && <p className="mt-1 text-xs text-muted">{t("scripts.history.notices", { n: run.notices })}</p>}
                {run.error && run.output && <p className="mt-1 break-words text-xs text-warning">{run.error}</p>}
                {(run.output || run.error) ? (
                  <details className="mt-2 min-w-0">
                    <summary className="script-summary">{t("scripts.history.output")}</summary>
                    <div className="mt-2"><RunOutput run={run} label={t("scripts.test.label")} /></div>
                  </details>
                ) : <p className="mt-1 text-xs text-muted">{t("scripts.history.noOutput")}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

// Script routines in the Routines panel (docs/SCRIPT_ROUTINES.md): each with its Script badge, schedule, last
// result and how many runs woke the bot, and the owner's controls. Names and reasons are shown as text.
export function ScriptRoutines({ agents, onClose }: { agents: Agent[]; onClose?: () => void }) {
  const t = useT();
  const locale = useLocale();
  const admin = useAdmin();
  const [routines, setRoutines] = useState<ScriptRoutine[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ id: number; text: string } | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [review, setReview] = useState<ScriptRoutine | null>(null);
  const [editing, setEditing] = useState<ScriptRoutineDetail | null>(null);
  const [history, setHistory] = useState<ScriptRoutine | null>(null);
  const [deleting, setDeleting] = useState<ScriptRoutine | null>(null);
  const [output, setOutput] = useState<{ id: number; test: boolean; run: ScriptRun | null } | null>(null);
  const [tick, setTick] = useState(0);
  const alive = useRef(true);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const rows = parseRoutines(await request<unknown>("/script-routines", { signal }));
      if (signal?.aborted) return;
      setRoutines(rows); setFailed(false);
    } catch {
      if (!signal?.aborted) setFailed(true);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    // The fetch answers later; its result is the state. Nothing is set in this render pass.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    request<{ available?: boolean; reason?: string | null }>("/script-routines/availability", { signal: controller.signal }).then(place => {
      if (!controller.signal.aborted) setUnavailable(place.available === false ? place.reason ?? "" : null);
    }, () => undefined);
    const timer = window.setInterval(() => { if (!document.hidden) void load(controller.signal); }, REFRESH_MS);
    return () => { alive.current = false; controller.abort(); window.clearInterval(timer); };
  }, [load, tick]);

  const agentName = (id: number) => agents.find(agent => agent.id === id)?.name ?? "";
  const when = (iso: string) => {
    const rel = relativeTime(iso);
    return rel === null ? "" : "date" in rel ? rel.date : t(rel.key, "n" in rel ? { n: rel.n } : undefined);
  };
  const named = (action: string, routine: ScriptRoutine) => t("scripts.action.for", { action: t(action), name: routine.name });
  const fail = (routine: ScriptRoutine, error: unknown) => setProblem({ id: routine.id, text: error instanceof ApiError && error.message ? error.message : t("scripts.action.failed") });

  const start = async (routine: ScriptRoutine, test: boolean) => {
    setBusy(routine.id); setProblem(null); setOutput({ id: routine.id, test, run: null });
    try {
      const started = await request<{ run_id: number }>(`/script-routines/${routine.id}/${test ? "test-run" : "run"}`, { method: "POST" });
      // A run ends within its time limit (300 seconds at most); a little longer and this page stops waiting.
      const giveUp = Date.now() + WAIT_MS;
      for (;;) {
        const run = parseRun(await request<unknown>(`/script-routines/${routine.id}/runs/${started.run_id}`));
        if (!alive.current) return;
        if (run && run.state !== "running") { setOutput({ id: routine.id, test, run }); break; }
        if (Date.now() > giveUp) throw new Error("timeout");
        await new Promise(resolve => window.setTimeout(resolve, POLL_MS));
      }
    } catch (error) {
      setOutput(null); fail(routine, error);
    } finally {
      setBusy(null);
      void load();
    }
  };

  const toggle = async (routine: ScriptRoutine) => {
    setBusy(routine.id); setProblem(null);
    try {
      await request<unknown>(`/script-routines/${routine.id}/enabled`, { method: "PUT", body: JSON.stringify({ enabled: !routine.enabled }) });
    } catch (error) {
      fail(routine, error);
    } finally {
      setBusy(null);
      void load();
    }
  };

  const edit = async (routine: ScriptRoutine) => {
    setProblem(null);
    try {
      const detail = parseDetail(await request<unknown>(`/script-routines/${routine.id}`));
      if (!detail?.approved) throw new Error("unexpected");
      setEditing(detail);
    } catch (error) {
      fail(routine, error);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    const routine = deleting;
    setBusy(routine.id); setProblem(null);
    try {
      await request<unknown>(`/script-routines/${routine.id}`, { method: "DELETE" });
      if (output?.id === routine.id) setOutput(null);
    } catch (error) {
      fail(routine, error);
    } finally {
      setBusy(null); setDeleting(null);
      void load();
    }
  };

  const statusTone = (routine: ScriptRoutine) => routine.status === "on" ? "success" : routine.status === "proposed" || routine.status === "paused" ? "warning" : "neutral";

  return (
    <section className="flex min-w-0 flex-col gap-3" aria-labelledby="script-routines-title" data-testid="script-routines">
      <div>
        <h3 id="script-routines-title" className="text-sm font-semibold">{t("scripts.section.title")}</h3>
        <p className="mt-1 text-xs text-muted">{t("scripts.section.intro")}</p>
      </div>
      {unavailable !== null && <Banner tone="warning"><span data-testid="script-unavailable">{t("scripts.section.unavailable")}</span></Banner>}
      {failed && (
        <Banner tone="danger" action={<Button size="sm" className="min-h-11" onClick={() => { setFailed(false); setTick(n => n + 1); }}>{t("scripts.section.retry")}</Button>}>
          {t("scripts.section.error")}
        </Banner>
      )}
      {!failed && routines === null && (
        <div role="status" aria-busy="true" className="flex flex-col gap-2">
          <span className="sr-only">{t("scripts.section.loading")}</span>
          <Skeleton className="h-24" /><Skeleton className="h-24" />
        </div>
      )}
      {!failed && routines !== null && routines.length === 0 && (
        <EmptyPanel title={t("scripts.section.empty")} description={t("scripts.section.emptyHelp")} icon={<FileCode2 size={22} aria-hidden="true" />} />
      )}
      {!failed && routines !== null && routines.length > 0 && (
        <ul className="flex flex-col gap-2">
          {routines.map(routine => {
            const saving = resultSummary(routine);
            const working = busy === routine.id;
            const shown = output?.id === routine.id ? output : null;
            const waiting = routine.status === "proposed";
            return (
              <li key={routine.id} className="min-w-0 rounded-card border border-line bg-raised p-3" data-testid="script-row" data-status={routine.status} aria-label={routine.name}>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="min-w-0 break-words text-sm font-semibold" dir="auto">{routine.name}</p>
                  <Badge tone="accent"><FileCode2 size={12} aria-hidden="true" />{t("scripts.badge")}</Badge>
                  <Badge tone={statusTone(routine)}><span data-testid="script-status">{t(`scripts.status.${routine.status}`)}</span></Badge>
                  <span className="text-xs text-muted" dir="auto">{agentName(routine.agent_id)}</span>
                </div>
                <p className="mt-1 text-xs text-muted" data-testid="script-row-schedule">
                  {say(t, scheduleWords(routine.schedule, locale))}
                  {routine.enabled && routine.next_run_at && <> · {t("scripts.row.next", { when: formatRunTime(routine.next_run_at, locale) })}</>}
                </p>
                {routine.paused_reason && <p role="status" className="mt-1 break-words text-xs text-warning" data-testid="script-paused">{t("scripts.row.paused", { reason: routine.paused_reason })}</p>}
                {waiting && <p className="mt-1 text-xs">{t("scripts.row.newWaiting")}</p>}
                {!waiting && routine.has_proposal && <p className="mt-1 text-xs" data-testid="script-change-waiting">{t("scripts.row.proposalWaiting")}</p>}
                {routine.status === "untested" && <p className="mt-1 text-xs text-muted">{t("scripts.row.untestedHelp")}</p>}
                {!waiting && (
                  <p className="mt-1 text-xs text-muted">
                    <span data-testid="script-saving">{saving ? t("scripts.saving.join", { runs: say(t, saving.runs), woke: say(t, saving.woke) }) : t("scripts.saving.none")}</span>
                    {routine.last_run && <> · <span data-testid="script-last-run">{t("scripts.row.lastRun", { result: say(t, runResult(routine.last_run)), when: when(routine.last_run.started_at) })}</span></>}
                  </p>
                )}
                {problem?.id === routine.id && <p role="alert" className="mt-1 break-words text-sm text-danger">{problem.text}</p>}
                {admin && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {routine.has_proposal && (
                      <button type="button" className={`${ROW_BUTTON} script-primary`} aria-label={named("scripts.action.review", routine)} onClick={() => setReview(routine)}>{t("scripts.action.review")}</button>
                    )}
                    {!waiting && (
                      <>
                        <button type="button" className={ROW_BUTTON} disabled={working} aria-label={named("scripts.action.test", routine)} onClick={() => void start(routine, true)}>
                          <Play size={14} aria-hidden="true" />{t("scripts.action.test")}
                        </button>
                        <button type="button" className={ROW_BUTTON} disabled={working || !routine.tested} aria-label={named("scripts.action.run", routine)} onClick={() => void start(routine, false)}>{t("scripts.action.run")}</button>
                        <button type="button" role="switch" aria-checked={routine.enabled} className={`${ROW_BUTTON} script-switch`} disabled={working || (!routine.enabled && !routine.tested)}
                          aria-label={named("scripts.action.switch", routine)} onClick={() => void toggle(routine)}>
                          <span className="script-switch-track" aria-hidden="true"><span /></span>{t("scripts.action.switch")}
                        </button>
                        <button type="button" className={ROW_BUTTON} disabled={working} aria-label={named("scripts.action.edit", routine)} onClick={() => void edit(routine)}>
                          <Pencil size={14} aria-hidden="true" />{t("scripts.action.edit")}
                        </button>
                        <button type="button" className={ROW_BUTTON} aria-label={named("scripts.action.history", routine)} onClick={() => setHistory(routine)}>
                          <History size={14} aria-hidden="true" />{t("scripts.action.history")}
                        </button>
                      </>
                    )}
                    <button type="button" className={`${ROW_BUTTON} text-danger`} disabled={working} aria-label={named("scripts.action.delete", routine)} onClick={() => { setProblem(null); setDeleting(routine); }}>
                      <Trash2 size={14} aria-hidden="true" />{t("scripts.action.delete")}
                    </button>
                  </div>
                )}
                {shown && (
                  <div className="mt-3 min-w-0 rounded-field border border-line bg-surface p-3" data-testid="script-test-output" aria-live="polite">
                    <p className="text-sm font-semibold">{t(shown.test ? "scripts.test.title" : "scripts.test.label")}</p>
                    {shown.run === null ? <p role="status" className="mt-1 text-xs text-muted">{t("scripts.test.running")}</p> : (
                      <>
                        <p className="mt-1 text-xs text-muted" data-testid="script-test-state">{t("scripts.test.state", { result: say(t, runResult(shown.run)), duration: formatDuration(shown.run.duration_ms) || "0.0 s" })}</p>
                        <div className="mt-2"><RunOutput run={shown.run} label={t("scripts.test.label")} /></div>
                        {shown.test && shown.run.state === "ok" && !routine.enabled && <p className="mt-2 text-xs">{t("scripts.test.hint")}</p>}
                        <button type="button" className={`${ROW_BUTTON} mt-2`} onClick={() => setOutput(null)}>{t("scripts.test.close")}</button>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!admin && routines !== null && routines.length > 0 && <p className="text-xs text-muted">{t("scripts.section.ownerOnly")}</p>}
      {review && <ScriptReviewDialog routineId={review.id} agentName={agentName(review.agent_id)} onClose={() => setReview(null)} onDecided={() => void load()} />}
      {editing && <ScriptEditDialog routine={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />}
      {history && <ScriptHistoryDialog routine={history} onClose={() => setHistory(null)} onOpenChat={onClose} />}
      <ConfirmDialog open={deleting !== null} onOpenChange={open => { if (!open) setDeleting(null); }} title={t("scripts.delete.title")}
        confirmLabel={t("scripts.delete.confirm")} cancelLabel={t("common.cancel")} danger loading={busy !== null && busy === deleting?.id} onConfirm={() => void remove()}>
        <p className="break-words text-sm" dir="auto">{t("scripts.delete.body", { name: deleting?.name ?? "" })}</p>
      </ConfirmDialog>
    </section>
  );
}
