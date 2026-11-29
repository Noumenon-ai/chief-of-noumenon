"use client";

import { useEffect, useId, useState } from "react";
import { localCapabilityText, localCapabilities, recentFolders, rememberFolder, type FolderListing } from "@/lib/local-capabilities";
import { useT } from "@/lib/use-i18n";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import type { ApprovalMode } from "@/lib/api";

const tap = "min-h-11 min-w-11";
const field = "min-h-11 w-full min-w-0 rounded-field border border-line bg-surface px-3 py-2 text-sm";

export function FolderPicker({ value, mode, onChange }: { value: string; mode: ApprovalMode; onChange: (path: string) => void }) {
  const t = useT(), id = useId();
  const [open, setOpen] = useState(false), [path, setPath] = useState<string>();
  const [hidden, setHidden] = useState(false), [search, setSearch] = useState("");
  const [data, setData] = useState<FolderListing | null>(null), [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null), [success, setSuccess] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]), [name, setName] = useState("");
  const [review, setReview] = useState(false), [tick, setTick] = useState(0);
  useEffect(() => {
    if (!open) return;
    let live = true;
    const timer = setTimeout(() => {
      setBusy(true); setError(null); setData(null);
      localCapabilities.folders(path, hidden, search).then(result => { if (live) setData(result); })
        .catch(err => { if (live) setError(err instanceof Error ? localCapabilityText(t, err.message) : t("folder.error")); })
        .finally(() => { if (live) setBusy(false); });
    }, search ? 180 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [open, path, hidden, search, tick, t]);
  function navigate(next?: string) { setData(null); setPath(next); setSearch(""); setReview(false); setSuccess(null); }
  async function create() {
    if (!data || busy) return;
    setBusy(true); setError(null);
    try { const folder = await localCapabilities.createFolder(data.path, name); setName(""); navigate(folder.path); setSuccess(t("folder.created")); }
    catch (err) { setError(err instanceof Error ? localCapabilityText(t, err.message) : t("folder.error")); }
    finally { setBusy(false); }
  }
  const pieces = data?.path.split("/").filter(Boolean) ?? [];
  return <section className="min-w-0 space-y-2" aria-label={t("folder.label")}>
    <p className="text-sm">{t("folder.label")}</p>
    <p className="break-all text-xs text-muted">{value || t("folder.automatic")}</p>
    <div className="flex flex-wrap gap-2"><Button className={tap} onClick={() => { navigate(); setRecent(recentFolders()); setOpen(true); }}>{t("folder.choose")}</Button>
      {value && <Button className={tap} onClick={() => onChange("")}>{t("folder.automatic")}</Button>}</div>
    <p className="text-xs text-muted">{t("folder.newConversations")}</p>
    {!open && success && <p role="status" className="text-xs">{success}</p>}
    <Dialog open={open} onOpenChange={setOpen} title={t(review ? "folder.review" : "folder.choose")} footer={<>
      {review && <Button className={tap} onClick={() => setReview(false)}>{t("folder.back")}</Button>}
      <Button className={tap} variant="primary" disabled={busy || !data?.allowed || !!error} onClick={() => {
        if (!data?.allowed) return;
        if (!review) { setReview(true); return; }
        onChange(data.path); rememberFolder(data.path); setSuccess(t("folder.selected")); setOpen(false);
      }}>{t(review ? "folder.confirm" : "folder.review")}</Button>
    </>}>
      <div className="min-w-0 space-y-3">
        {review ? <><p className="break-all text-sm">{data?.path}</p><p>{t(`folder.${mode}`)}</p><p>{t("folder.undo")}</p><p className="text-sm text-muted">{t("folder.newConversations")}</p></> : <>
          <nav aria-label={t("folder.breadcrumbs")} className="flex flex-wrap gap-1">
            <Button className={tap} onClick={() => navigate()}>{t("folder.home")}</Button>
            <Button className={tap} onClick={() => navigate("/")}>/</Button>
            {pieces.map((piece, i) => <button key={i} className={`${tap} max-w-full break-all rounded-field border border-line px-2 text-sm`} onClick={() => navigate("/" + pieces.slice(0, i + 1).join("/"))}>{piece}</button>)}
          </nav>
          {!!recent.length && <details><summary className="flex min-h-11 cursor-pointer items-center text-sm">{t("folder.recent")}</summary><div className="space-y-1">{recent.map(folder => <button key={folder} className={`${tap} block w-full break-all text-left text-sm`} onClick={() => navigate(folder)}>{folder}</button>)}</div></details>}
          <label htmlFor={`${id}-search`} className="block text-sm">{t("folder.search")}</label>
          <input id={`${id}-search`} className={field} value={search} maxLength={255} onChange={e => { setData(null); setSearch(e.target.value); }} />
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={hidden} onChange={e => { setData(null); setHidden(e.target.checked); }} />{t("folder.hidden")}</label>
          {busy && <p role="status">{t("folder.loading")}</p>}
          {data && <><p className="break-all text-xs text-muted">{data.path}</p>{data.reason && <p role="status" className="text-sm text-warning">{localCapabilityText(t, data.reason)}</p>}
            {data.truncated && <p role="status" className="text-sm">{t("folder.limit")}</p>}
            {!data.entries.length && <p role="status">{t("folder.empty")}</p>}
            <ul className="max-h-60 space-y-1 overflow-y-auto">{data.entries.map(folder => <li key={folder.name} className="min-w-0">
              <button className={`${tap} w-full rounded-field border border-line p-2 text-left text-sm disabled:opacity-50`} disabled={!folder.readable} onClick={() => navigate(folder.path)}>
                <span className="break-all">{folder.name}</span>{folder.symlink && <span className="ml-2 text-xs text-muted">{t("folder.link")}</span>}
                {folder.reason && <span className="block text-xs text-muted">{localCapabilityText(t, folder.reason)}</span>}
              </button></li>)}</ul>
            <label htmlFor={`${id}-name`} className="block text-sm">{t("folder.name")}</label>
            <div className="flex flex-wrap gap-2"><input id={`${id}-name`} className={`${field} flex-1`} value={name} maxLength={255} onChange={e => setName(e.target.value)} /><Button className={tap} disabled={busy || !name || /[\/\\]|\.\./.test(name)} onClick={() => void create()}>{t("folder.new")}</Button></div>
          </>}
        </>}
        {error && <div role="alert"><p className="break-words text-sm text-warning">{error}</p><Button className={tap} onClick={() => setTick(v => v + 1)}>{t("localBrowser.retry")}</Button></div>}
        {success && <p role="status">{success}</p>}
      </div>
    </Dialog>
  </section>;
}
