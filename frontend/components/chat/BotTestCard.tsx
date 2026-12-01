"use client";
import { OneTapConnect } from "@/components/OneTapConnect";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, request } from "@/lib/api";
import { useT } from "@/lib/use-i18n";
import { useSession } from "@/components/AuthGate";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";

export type BotTest = { id: number; agent_id: number; name: string; thread_id: number | null; status: string; sample: string; answer: string; missing_apps: string[]; finished_at: string | null; current: boolean; routine_ids: number[] };

export function BotTestCard({ testId, result, running }: { testId: number; result: boolean; running: boolean }) {
  const t = useT();
  const { session } = useSession();
  const admin = session?.scopes.includes("admin");
  const manage = admin || session?.scopes.includes("manage");
  const [test, setTest] = useState<BotTest | null>(null);
  const [sample, setSample] = useState<string | null>(null);
  const [correction, setCorrection] = useState("");
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [activated, setActivated] = useState<number[]>([]);
  const [dismissed, setDismissed] = useState(false);
  const lock = useRef(false);
  const load = useCallback(() => request<BotTest>(`/agent-tests/${testId}`).then(
    value => { setTest(value); setError(false); }, () => setError(true),
  ), [testId]);
  useEffect(() => { void load(); }, [load, running]);
  useEffect(() => {
    if (!["starting", "running"].includes(test?.status ?? "")) return;
    const timer = setInterval(() => void load(), 1500);
    return () => clearInterval(timer);
  }, [load, test?.status]);
  const act = async (action: string, body = {}) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(false);
    try { setTest(await request<BotTest>(`/agent-tests/${testId}/${action}`, { method: "POST", body: JSON.stringify(body) })); setEditing(false); }
    catch { setError(true); }
    finally { setBusy(false); lock.current = false; }
  };
  const finished = test && !["offered", "starting", "running"].includes(test.status);
  if (deleted) return <p role="status">{t("botSetup.deleted")}</p>;
  // The offer stays visible during execution; the durable result card replaces it.
  if (!result && finished && test.status !== "failed") return null;
  return <article className="min-w-0 space-y-3 rounded-card border border-line bg-surface p-4 [overflow-wrap:anywhere]" aria-label={t("botSetup.test")} data-testid="bot-test-card">
    <h2 className="font-semibold">{t("botSetup.test")} {test?.name}</h2>
    {!test && !error && <p role="status">{t("Loading…")}</p>}
    {test && <>
      <p className="text-sm text-muted">{t("botSetup.readOnly")}</p>
      {test.status === "offered" && <>
        <label className="block text-sm">{t("botSetup.sample")}<textarea className="mt-2 min-h-22 w-full rounded-field border border-line bg-surface p-3" maxLength={2000} value={sample ?? test.sample} onChange={e => setSample(e.target.value)} /></label>
        <Button variant="primary" className="min-h-11" disabled={!manage || busy || running || !(sample ?? test.sample).trim()} onClick={() => void act("run", { sample: sample ?? test.sample })}>{t("botSetup.test")}</Button>
      </>}
      {["starting", "running"].includes(test.status) && <p role="status">{t("botSetup.running")}</p>}
      {test.thread_id && <Link className="inline-flex min-h-11 items-center underline" href={`/chat?thread=${test.thread_id}`}>{t("botSetup.openTest")}</Link>}
      {finished && <>
        <h3 className="font-medium">{t("botSetup.result")}</h3>
        <p className="whitespace-pre-wrap text-sm" dir="auto">{test.answer || t("botSetup.failed")}</p>
        <p className="text-sm">{t(test.missing_apps.length ? "botSetup.missing" : "botSetup.noneMissing")}{test.missing_apps.length ? `: ${test.missing_apps.join(", ")}` : ""}</p>
        {test.missing_apps.map(app => <OneTapConnect key={app} provider={app} agentId={test.agent_id} label={`${t("Connect")} ${app}`} />)}
        {test.status === "failed" && <p role="status">{t("botSetup.failed")}</p>}
        {!test.current && <p role="status">{t("botSetup.stale")}</p>}
        {test.status === "kept" && <p role="status">{t("botSetup.ready")}</p>}
        {test.status === "changed" ? <p role="status">{t("botSetup.changed")}</p> : <div className="flex flex-wrap gap-2">
          {test.status !== "kept" && <Button className="min-h-11" variant="primary" disabled={!manage || busy || !test.current || test.status !== "succeeded"} onClick={() => void act("keep")}>{t("botSetup.keep")}</Button>}
          <Button className="min-h-11" disabled={!manage || busy || running} onClick={() => setEditing(true)}>{t("botSetup.change")}</Button>
          <Button className="min-h-11" disabled={!admin || busy} onClick={() => setDeleting(true)}>{t("botSetup.delete")}</Button>
        </div>}
        {test.status === "kept" && test.routine_ids.length > 0 && !dismissed && <div className="space-y-2">
          <p>{t("botSetup.routine")}</p>
          {test.routine_ids.map(id => activated.includes(id) ? <p key={id} role="status">{t("botSetup.routineOn")}</p> : <Button key={id} className="min-h-11" disabled={!admin || busy} onClick={async () => {
            setBusy(true); setError(false);
            try { await api.resumeRoutine(id); setActivated(ids => [...ids, id]); } catch { setError(true); } finally { setBusy(false); }
          }}>{t("botSetup.turnOn")} #{id}</Button>)}
          <Button className="min-h-11" onClick={() => setDismissed(true)}>{t("botSetup.notNow")}</Button>
        </div>}
      </>}
      {editing && <div className="space-y-2"><label>{t("botSetup.correction")}<textarea className="mt-2 min-h-22 w-full rounded-field border border-line bg-surface p-3" maxLength={2000} value={correction} onChange={e => setCorrection(e.target.value)} /></label><Button className="min-h-11" disabled={busy || !correction.trim()} onClick={() => void act("change", { correction })}>{t("botSetup.sendCorrection")}</Button></div>}
    </>}
    {!admin && <p className="text-sm text-muted">{t("botSetup.access")}</p>}
    {busy && <p role="status">{t("Saving…")}</p>}
    {error && <p role="alert">{t("botSetup.error")} <Button className="min-h-11" onClick={() => void load()}>{t("botSetup.retry")}</Button></p>}
    <Dialog open={deleting} onOpenChange={setDeleting} title={t("botSetup.delete")}><p>{t("botSetup.confirmDelete")}</p><div className="mt-4 flex flex-wrap gap-2"><Button className="min-h-11" onClick={() => setDeleting(false)}>{t("botSetup.cancel")}</Button><Button className="min-h-11" variant="danger" disabled={busy || !admin} onClick={async () => {
      if (!test || lock.current) return;
      lock.current = true; setBusy(true);
      try { await api.deleteAgent(test.agent_id); setDeleted(true); setDeleting(false); } catch { setError(true); } finally { setBusy(false); lock.current = false; }
    }}>{t("botSetup.delete")}</Button></div></Dialog>
  </article>;
}

export function BotTestStatus({ agentId }: { agentId: number }) {
  const t = useT();
  const [test, setTest] = useState<BotTest | null | undefined>(undefined);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => { let live = true; request<BotTest | null>(`/agent-tests/agent/${agentId}`).then(data => { if (live) { setTest(data); setError(false); } }, () => { if (live) setError(true); }); return () => { live = false; }; }, [agentId, retry]);
  if (error) return <p role="alert">{t("botSetup.error")} <Button className="min-h-11" onClick={() => setRetry(n => n + 1)}>{t("botSetup.retry")}</Button></p>;
  if (test === undefined) return <p role="status">{t("Loading…")}</p>;
  return <p className="text-sm text-muted">{t(test && test.finished_at ? "botSetup.tested" : "botSetup.notTested")}{test?.finished_at && ` · ${new Date(test.finished_at).toLocaleString()}`} {test?.thread_id && <Link href={`/chat?thread=${test.thread_id}`} className="inline-flex min-h-11 items-center underline">{t("botSetup.openTest")}</Link>}</p>;
}
