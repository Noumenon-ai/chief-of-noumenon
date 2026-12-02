"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { request } from "@/lib/api";
import { cardParams, forBot, parseHandedTabs, reasonKey, type HandedTabs } from "@/lib/handed-tab";
import { useT } from "@/lib/use-i18n";
import { useSession } from "@/components/AuthGate";
import { Button } from "@/components/ui/Button";

// Asked often while something is handed over, seldom otherwise; coming back to this window asks at once,
// which is the moment the owner has just clicked the extension's button in another tab.
const POLL_MS = 5000;
const IDLE_POLL_MS = 15000;
const NONE: HandedTabs = { live: [], recent: [] };

// A tab of the owner's own browser handed to this bot with the Chrome extension (docs/EXTENSION.md):
// shown while the hand-off is live, with one click to take it back, and a quiet line when it ends.
export function HandedTabCard({ agentId, botName }: { agentId: number | null | undefined; botName: string }) {
  const t = useT();
  const { session } = useSession();
  const [tabs, setTabs] = useState<HandedTabs>(NONE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const stopped = useRef(false);
  const active = tabs.live.length > 0 || tabs.recent.length > 0;
  // The desktop app has no paired devices, so there is no extension to ask about.
  const enabled = agentId != null && session != null && session.kind !== "desktop";

  const load = useCallback(async () => {
    if (!enabled || stopped.current || document.hidden) return;
    try {
      setTabs(parseHandedTabs(await request<unknown>("/browser-tab/handoffs")));
    } catch (err) {
      // A sign-in that may not look (or an older server) stops the asking; anything else is tried again.
      const status = (err as { status?: number } | null)?.status;
      if (status === 401 || status === 403 || status === 404) stopped.current = true;
    }
  }, [enabled]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const timer = window.setInterval(() => void load(), active ? POLL_MS : IDLE_POLL_MS);
    const onShow = () => void load();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", onShow);
    };
  }, [load, active]);

  const { live, ended } = enabled ? forBot(tabs, agentId) : { live: null, ended: [] };
  if (!live && ended.length === 0) return null;

  const takeBack = async () => {
    if (!live) return;
    setBusy(true);
    setError(false);
    try {
      await request<unknown>(`/browser-tab/handoffs/${live.id}/end`, { method: "POST" });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
      void load();
    }
  };

  return (
    <section aria-label={t("handedTab.card.label")} data-testid="handed-tab" className="mx-auto w-full max-w-3xl shrink-0 space-y-2 px-4 pt-3 sm:px-6">
      {live && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-raised p-3" data-testid="handed-tab-card">
          <div className="min-w-0 flex-1 basis-56 space-y-1">
            <p className="break-words text-sm font-semibold" dir="auto">{t("handedTab.card.title", cardParams(live))}</p>
            <p className="text-xs text-muted">{t("handedTab.card.help", { bot: botName })}</p>
          </div>
          <Button className="min-h-11" loading={busy} onClick={() => void takeBack()}>{t("handedTab.card.takeBack")}</Button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-danger">{t("handedTab.card.error")}</p>}
      {ended.map(tab => (
        <p key={tab.id} className="approval-receipt break-words" dir="auto" data-testid="handed-tab-receipt">
          {t("handedTab.receipt", { ...cardParams(tab), reason: t(reasonKey(tab.reason)) })}
        </p>
      ))}
    </section>
  );
}
