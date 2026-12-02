"use client";

import { Download, FileText, Pencil, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/api";
import { downloadDocument, downloadName, formatBytes, PAGE_TITLE_MAX, parsePage, parsePages, type PageSummary } from "@/lib/pages";
import { relativeTime } from "@/lib/relative-time";
import { useT } from "@/lib/use-i18n";
import { useSession } from "@/components/AuthGate";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { Field, Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { Badge } from "@/components/ui/Badge";
import { Banner } from "@/components/ui/Banner";
import { EmptyPanel } from "./PanelState";

const ROW_BUTTON = "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[13px] font-medium text-ink hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50";

// Saves text as a file from this browser. The type is not a document type, so even if this address
// were opened instead of saved, the browser would not render it in the app's origin.
function saveFile(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// A bot's pages (docs/PAGES.md): title, last update and size; open, rename, delete and Download .html.
// Titles are the bot's text and are shown as text. Renaming and deleting need the owner's own session.
export function PageLibrary({ agent, onOpen, onChanged }: {
  agent: { id: number; name: string };
  onOpen: (page: PageSummary) => void;
  // A page was renamed or deleted here (the open page may need to follow).
  onChanged?: (pageId: number, change: { title?: string; deleted?: boolean }) => void;
}) {
  const t = useT();
  const { session } = useSession();
  const admin = session?.scopes.includes("admin") === true;
  const [pages, setPages] = useState<PageSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<PageSummary | null>(null);
  const [draft, setDraft] = useState("");
  const [deleting, setDeleting] = useState<PageSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const rows = parsePages(await request<unknown>(`/pages?agent_id=${agent.id}`, { signal }));
      if (signal?.aborted) return;
      setPages(rows); setFailed(false);
    } catch {
      if (!signal?.aborted) setFailed(true);
    }
  }, [agent.id]);

  useEffect(() => {
    const controller = new AbortController();
    // The fetch answers later; its result is the state. Nothing is set in this render pass.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load, tick]);

  const when = (iso: string) => {
    const rel = relativeTime(iso);
    return rel === null ? "" : "date" in rel ? rel.date : t(rel.key, "n" in rel ? { n: rel.n } : undefined);
  };

  const download = async (page: PageSummary) => {
    setProblem(null);
    try {
      const content = parsePage(await request<unknown>(`/pages/${page.id}`));
      if (!content) throw new Error("unexpected");
      saveFile(downloadName(content.title), downloadDocument(content.html, content.title, content.interactive));
    } catch {
      setProblem(t("pages.library.downloadError"));
    }
  };

  const rename = async () => {
    if (!renaming) return;
    const title = draft.trim();
    if (!title) return;
    setBusy(true); setProblem(null);
    try {
      await request<unknown>(`/pages/${renaming.id}`, { method: "PATCH", body: JSON.stringify({ title }) });
      onChanged?.(renaming.id, { title });
      setRenaming(null); setTick(n => n + 1);
    } catch {
      setProblem(t("pages.library.renameError"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true); setProblem(null);
    try {
      await request<unknown>(`/pages/${deleting.id}`, { method: "DELETE" });
      onChanged?.(deleting.id, { deleted: true });
      setDeleting(null); setTick(n => n + 1);
    } catch {
      setProblem(t("pages.library.deleteError")); setDeleting(null);
    } finally {
      setBusy(false);
    }
  };

  const label = (action: string, page: PageSummary) => t("pages.library.actionsFor", { action: t(action), title: page.title });

  return (
    <div className="flex flex-col gap-3" data-testid="page-library-panel">
      <p className="text-xs text-muted">{t("pages.library.intro", { name: agent.name })}</p>
      {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
      {failed && (
        <Banner tone="danger" action={<Button size="sm" className="min-h-11" onClick={() => { setFailed(false); setTick(n => n + 1); }}>{t("pages.frame.retry")}</Button>}>
          {t("pages.library.error")}
        </Banner>
      )}
      {!failed && pages === null && (
        <div role="status" aria-busy="true" className="flex flex-col gap-2">
          <span className="sr-only">{t("pages.library.loading")}</span>
          <Skeleton className="h-20" /><Skeleton className="h-20" /><Skeleton className="h-20" />
        </div>
      )}
      {!failed && pages !== null && pages.length === 0 && (
        <EmptyPanel title={t("pages.library.empty")} description={t("pages.library.emptyHelp", { name: agent.name })} icon={<FileText size={22} aria-hidden="true" />} />
      )}
      {!failed && pages !== null && pages.length > 0 && (
        <ul className="flex flex-col gap-2">
          {pages.map(page => (
            <li key={page.id} data-testid="page-row" className="rounded-card border border-line bg-raised p-3">
              <p className="break-words text-sm font-semibold" dir="auto">{page.title}</p>
              <p className="mt-1" data-testid="page-row-mode" data-state={page.interactive ? "on" : "off"}><Badge tone={page.interactive ? "accent" : "neutral"}>{t(page.interactive ? "pages.library.interactive" : "pages.library.static")}</Badge></p>
              <p className="mt-0.5 text-xs text-muted">{t("pages.library.updated", { when: when(page.updated_at) })} · {t("pages.library.meta", { version: page.version, size: formatBytes(page.size_bytes) })}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={ROW_BUTTON} aria-label={label("pages.library.open", page)} onClick={() => onOpen(page)}>{t("pages.library.open")}</button>
                <button type="button" className={ROW_BUTTON} aria-label={label("pages.library.download", page)} onClick={() => void download(page)}>
                  <Download size={14} aria-hidden="true" />{t("pages.library.download")}
                </button>
                {admin && (
                  <button type="button" className={ROW_BUTTON} aria-label={label("pages.library.rename", page)} onClick={() => { setDraft(page.title); setProblem(null); setRenaming(page); }}>
                    <Pencil size={14} aria-hidden="true" />{t("pages.library.rename")}
                  </button>
                )}
                {admin && (
                  <button type="button" className={`${ROW_BUTTON} text-danger`} aria-label={label("pages.library.delete", page)} onClick={() => { setProblem(null); setDeleting(page); }}>
                    <Trash2 size={14} aria-hidden="true" />{t("pages.library.delete")}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {!admin && pages !== null && pages.length > 0 && <p className="text-xs text-muted">{t("pages.library.ownerOnly")}</p>}
      {renaming && (
        <Dialog open onOpenChange={open => { if (!open) setRenaming(null); }} title={t("pages.library.renameTitle")} size="sm" focusFirstField>
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); void rename(); }}>
            <Field label={t("pages.library.renameLabel")} hint={t("pages.library.renameHelp")}>
              {props => <Input {...props} value={draft} maxLength={PAGE_TITLE_MAX} dir="auto" onChange={event => setDraft(event.target.value)} />}
            </Field>
            {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="primary" loading={busy} disabled={!draft.trim()}>{t("pages.library.renameSave")}</Button>
              <Button disabled={busy} onClick={() => setRenaming(null)}>{t("common.cancel")}</Button>
            </div>
          </form>
        </Dialog>
      )}
      <ConfirmDialog open={deleting !== null} onOpenChange={open => { if (!open) setDeleting(null); }} title={t("pages.library.deleteTitle")}
        confirmLabel={t("pages.library.deleteConfirm")} cancelLabel={t("common.cancel")} danger loading={busy} onConfirm={() => void remove()}>
        <p className="break-words text-sm" dir="auto">{t("pages.library.deleteBody", { title: deleting?.title ?? "" })}</p>
      </ConfirmDialog>
    </div>
  );
}
