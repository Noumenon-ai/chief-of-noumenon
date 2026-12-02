"use client";
import { useSyncExternalStore } from "react";
import { safetyDismissed, dismissSafety } from "@/lib/first-ten-minutes";
import { useT } from "@/lib/use-i18n";
import { Button } from "@/components/ui/Button";

const listeners = new Set<() => void>();
let dismissedHere = false;
const snapshot = () => dismissedHere || safetyDismissed(() => window.localStorage);
const serverSnapshot = () => false;
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => { listeners.delete(listener); window.removeEventListener("storage", listener); };
}

// Informational only: no connection callback or connection state depends on this card.
export function ConnectionSafety({ reopen = false, onDismiss }: { reopen?: boolean; onDismiss?: () => void }) {
  const t = useT();
  const dismissed = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  if (dismissed && !reopen) return null;
  return <section aria-label={t("first.safety")} className="space-y-3 rounded-card border border-line bg-raised p-4 text-sm">
    <h3 className="font-semibold">{t("first.safety")}</h3>
    <ol className="list-decimal space-y-2 ps-5">{[1, 2, 3, 4, 5].map(i => <li key={i}>{t(`first.rule${i}`)}</li>)}</ol>
    <Button type="button" className="min-h-11" onClick={() => {
      dismissSafety(() => window.localStorage);
      dismissedHere = true;
      listeners.forEach(listener => listener());
      onDismiss?.();
    }}>{t("first.gotIt")}</Button>
  </section>;
}
