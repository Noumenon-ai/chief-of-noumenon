"use client";

import { BookOpen, MessageSquare, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, request } from "@/lib/api";
import { frameDocument, PAGE_REFERRER_POLICY, pageCsp, pageSandbox, parsePage, parseVersions, type PageContent, type PageLayout, type PageVersion } from "@/lib/pages";
import { useT } from "@/lib/use-i18n";
import { useSession } from "@/components/AuthGate";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Checkbox";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Skeleton } from "@/components/ui/Skeleton";

const HEAD_BUTTON = "inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-ink hover:bg-hover";

type State =
  | { phase: "loading" }
  | { phase: "error"; gone: boolean }
  | { phase: "ready"; page: PageContent; versions: PageVersion[] };

// A page a bot built, open beside the chat (docs/PAGES.md). The page's HTML is untrusted: it is fetched
// as JSON data and shown only through `srcDoc` in a sandboxed frame with no network (lib/pages.ts). This
// component never puts page content into the app's own document and listens to nothing the page says.
// Scripts in the page run only when the owner turned Interactivity on for this page; the setting comes
// from the server with the page and anything but a plain `true` is off.
export function PageFrame({
  pageId,
  title,
  layout,
  knownVersion,
  onClose,
  onLibrary,
  onShowChat,
  onTitle,
}: {
  pageId: number;
  // What the card or the Library called it, until the page itself has loaded.
  title: string;
  layout: PageLayout;
  // The newest version this conversation has seen saved: a higher one than is shown reloads the frame.
  knownVersion: number | null;
  onClose: () => void;
  onLibrary?: () => void;
  // Medium screens only: the page stands in the conversation's place, and this goes back to the chat.
  onShowChat?: () => void;
  onTitle?: (title: string) => void;
}) {
  const t = useT();
  const { session } = useSession();
  const admin = session?.scopes.includes("admin") === true;
  const [state, setState] = useState<State>({ phase: "loading" });
  // null: follow the newest version. A number: the owner chose to look at that kept version.
  const [pinned, setPinned] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const shownVersion = state.phase === "ready" ? state.page.shown_version : null;
  const latest = state.phase === "ready" ? state.page.version : null;
  const stale = pinned === null && knownVersion !== null && latest !== null && knownVersion > latest;

  const load = useCallback(async (version: number | null, signal: AbortSignal, updated = false) => {
    try {
      const [body, list] = await Promise.all([
        request<unknown>(version === null ? `/pages/${pageId}` : `/pages/${pageId}/versions/${version}`, { signal }),
        request<unknown>(`/pages/${pageId}/versions`, { signal }),
      ]);
      const page = parsePage(body);
      if (signal.aborted) return;
      if (!page) { setState({ phase: "error", gone: false }); return; }
      setState({ phase: "ready", page, versions: parseVersions(list) });
      if (updated) setNotice(t("pages.frame.updated"));
      onTitle?.(page.title);
    } catch (err) {
      if (signal.aborted) return;
      setState({ phase: "error", gone: err instanceof ApiError && err.status === 404 });
    }
  // `onTitle` and `t` change identity between renders; the page is loaded for its id, version and attempt only.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId]);

  useEffect(() => {
    const controller = new AbortController();
    // The fetch answers later; its result is the state. Nothing is set in this render pass.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(pinned, controller.signal);
    return () => controller.abort();
  }, [load, pinned, attempt]);

  useEffect(() => {
    if (!stale) return;
    const controller = new AbortController();
    // The fetch answers later; its result is the state. Nothing is set in this render pass.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(null, controller.signal, true);
    return () => controller.abort();
  }, [stale, load]);

  // Keyboard and screen-reader users land on the page's name when it opens.
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [pageId]);

  useEffect(() => {
    if (layout !== "full") return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector('[role="dialog"], [role="menu"], dialog[open]')) return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [layout, onClose]);

  // The name the app holds: the card's or the Library's at first, the page's own once loaded (onTitle), and
  // the new one after a rename in the Library.
  const shownTitle = title || (state.phase === "ready" ? state.page.title : "");
  const html = state.phase === "ready" ? state.page.html : null;
  const interactive = state.phase === "ready" && state.page.interactive === true;
  const linkNote = t("pages.frame.linkNote");
  const source = useMemo(() => (html === null ? null : frameDocument(html, { title: shownTitle, linkNote, interactive })), [html, shownTitle, linkNote, interactive]);

  // The owner's switch. Turning it on asks first; the server keeps the setting and the page is shown again from it.
  const setInteractive = async (next: boolean) => {
    setSwitching(true); setProblem(null); setNotice(null);
    try {
      await request<unknown>(`/pages/${pageId}/interactive`, { method: "PUT", body: JSON.stringify({ interactive: next }) });
      setConfirming(false);
      setAttempt(n => n + 1);
    } catch {
      setConfirming(false);
      setProblem(t("pages.frame.interactiveError"));
    } finally {
      setSwitching(false);
    }
  };

  const restore = async () => {
    if (state.phase !== "ready" || shownVersion === null) return;
    setRestoring(true); setProblem(null);
    try {
      const made = parseVersionNumber(await request<unknown>(`/pages/${pageId}/restore`, { method: "POST", body: JSON.stringify({ version: shownVersion }) }));
      setNotice(t("pages.frame.restored", { from: shownVersion, version: made ?? shownVersion }));
      setPinned(null); setAttempt(n => n + 1);
    } catch {
      setProblem(t("pages.frame.restoreError"));
    } finally {
      setRestoring(false);
    }
  };

  const versionLabel = (row: PageVersion) => row.version === latest ? t("pages.frame.versionLatest", { version: row.version })
    : row.restored_from !== null ? t("pages.frame.versionRestored", { version: row.version, from: row.restored_from })
    : t("pages.frame.versionOption", { version: row.version });

  return (
    <section aria-label={t("pages.frame.label", { title: shownTitle })} data-testid="page-pane" data-layout={layout} className="page-pane">
      <header className="page-pane-head">
        <div className="min-w-0 flex-1">
          <h2 ref={heading} tabIndex={-1} dir="auto" className="truncate text-[15px] font-semibold outline-none" title={shownTitle} data-testid="page-title">{shownTitle || t("pages.frame.loadingTitle")}</h2>
          {state.phase === "ready" && state.versions.length > 0 && (
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <span className="sr-only">{t("pages.frame.version")}</span>
              <select data-testid="page-version" className="page-version-select" value={shownVersion ?? ""} aria-label={t("pages.frame.version")}
                onChange={event => { const chosen = Number(event.target.value); setNotice(null); setProblem(null); setPinned(chosen === latest ? null : chosen); }}>
                {state.versions.map(row => <option key={row.version} value={row.version}>{versionLabel(row)}</option>)}
              </select>
            </label>
          )}
        </div>
        {onShowChat && (
          <button type="button" className={HEAD_BUTTON} onClick={onShowChat} title={t("pages.frame.showChatHint")} data-testid="page-show-chat">
            <MessageSquare size={16} aria-hidden="true" />{t("pages.frame.showChat")}
          </button>
        )}
        {onLibrary && (
          <button type="button" className={HEAD_BUTTON} onClick={onLibrary} data-testid="page-library">
            <BookOpen size={16} aria-hidden="true" />{t("pages.frame.library")}
          </button>
        )}
        <button type="button" className={HEAD_BUTTON} onClick={onClose} aria-label={t("pages.frame.close")} title={t("pages.frame.close")} data-testid="page-close">
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      {state.phase === "ready" && shownVersion !== null && latest !== null && shownVersion !== latest && (
        <div className="page-pane-note" data-testid="page-old-version">
          <p className="min-w-0 flex-1 basis-48">{t("pages.frame.viewingOld", { version: shownVersion, latest })}</p>
          {admin && <Button size="sm" variant="primary" className="min-h-11" loading={restoring} onClick={() => void restore()}>{t("pages.frame.restore")}</Button>}
          <Button size="sm" className="min-h-11" onClick={() => { setNotice(null); setProblem(null); setPinned(null); }}>{t("pages.frame.backToLatest")}</Button>
        </div>
      )}
      {state.phase === "ready" && (
        <div className="page-pane-mode" data-testid="page-mode">
          <Switch
            className="min-h-11 items-center"
            data-testid="page-interactive"
            checked={interactive}
            disabled={!admin || switching}
            onChange={event => { if (event.target.checked) setConfirming(true); else void setInteractive(false); }}
            label={t("pages.frame.interactive")}
            description={[interactive ? t("pages.frame.interactiveOn") : t("pages.frame.interactiveOff"), admin ? "" : t("pages.frame.interactiveOwnerOnly")].filter(Boolean).join(" ")}
          />
        </div>
      )}
      {notice && <p role="status" className="page-pane-note" data-testid="page-notice">{notice}</p>}
      {problem && <p role="alert" className="page-pane-note text-danger">{problem}</p>}
      <div className="page-pane-body">
        {state.phase === "loading" && (
          <div role="status" aria-busy="true" className="flex flex-col gap-3 p-5">
            <span className="sr-only">{t("pages.frame.loading")}</span>
            <Skeleton className="h-6 w-1/2" /><Skeleton className="h-4 w-11/12" /><Skeleton className="h-4 w-4/5" /><Skeleton className="h-40 w-full" />
          </div>
        )}
        {state.phase === "error" && (
          <div role="alert" className="flex flex-col items-start gap-3 p-5 text-sm" data-testid="page-error">
            <p>{t(state.gone ? "pages.frame.gone" : "pages.frame.error")}</p>
            {!state.gone && <Button className="min-h-11" onClick={() => { setState({ phase: "loading" }); setAttempt(n => n + 1); }}>{t("pages.frame.retry")}</Button>}
          </div>
        )}
        {source !== null && (
          // The only place a page is rendered. `sandbox` is empty (no scripts at all) unless the owner turned
          // Interactivity on, and then exactly "allow-scripts": always an opaque origin with no same-origin
          // access, top navigation, popups, forms, downloads or modals. `srcDoc` carries the wrapped
          // document as a string; nothing of it is parsed into this document.
          <iframe
            key={`${pageId}:${shownVersion}:${interactive}`}
            data-testid="page-frame"
            className="page-frame"
            title={shownTitle}
            sandbox={pageSandbox(interactive)}
            referrerPolicy={PAGE_REFERRER_POLICY}
            srcDoc={source}
            {...{ csp: pageCsp(interactive) }}
          />
        )}
      </div>
      <p className="page-pane-foot">{t("pages.frame.sealed")}</p>
      <ConfirmDialog open={confirming} onOpenChange={open => { if (!open && !switching) setConfirming(false); }} title={t("pages.frame.interactiveConfirmTitle")}
        confirmLabel={t("pages.frame.interactiveConfirm")} cancelLabel={t("common.cancel")} loading={switching} onConfirm={() => void setInteractive(true)}>
        <div className="space-y-2 text-sm" data-testid="page-interactive-confirm">
          <p>{t("pages.frame.interactiveConfirmBody")}</p>
          <p>{t("pages.frame.interactiveConfirmGap")}</p>
          <p className="font-medium">{t("pages.frame.interactiveConfirmAdvice")}</p>
        </div>
      </ConfirmDialog>
    </section>
  );
}

function parseVersionNumber(body: unknown): number | null {
  const version = body && typeof body === "object" ? (body as { version?: unknown }).version : null;
  return typeof version === "number" ? version : null;
}
