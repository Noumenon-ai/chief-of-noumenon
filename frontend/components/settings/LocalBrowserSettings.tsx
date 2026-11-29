"use client";

import { useEffect, useState } from "react";
import { localCapabilityText, localCapabilities, type BrowserSettings } from "@/lib/local-capabilities";
import { useT } from "@/lib/use-i18n";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";

export function LocalBrowserSettings({ agentId, provider, enabled, onChange }: {
  agentId?: number | null; provider?: string; enabled?: boolean; onChange?: (enabled: boolean) => void;
}) {
  const t = useT();
  const [data, setData] = useState<BrowserSettings | null>(null), [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [success, setSuccess] = useState<string | null>(null), [confirm, setConfirm] = useState(false);
  const [tick, setTick] = useState(0);
  const perAgent = !!onChange;
  useEffect(() => {
    let live = true;
    localCapabilities.browser().then(value => { if (live) { setData(value); setError(null); } }).catch(err => { if (live) setError(err instanceof Error ? localCapabilityText(t, err.message) : t("localBrowser.error")); });
    return () => { live = false; };
  }, [t, tick]);
  const reason = perAgent && !["claude", "codex"].includes(provider ?? "") ? t("localBrowser.unsupported") : data?.reason ?? (perAgent && !data?.setting.effective_value ? t("localBrowser.off") : null);
  const override = !perAgent && data?.setting.source === "environment";
  async function change(value: boolean) {
    if (onChange) { onChange(value); return; }
    if (!data) return;
    setBusy(true); setError(null); setSuccess(null);
    try { setData(await localCapabilities.setBrowser(value, data.setting.version)); setSuccess(t("localBrowser.saved")); }
    catch (err) { setError(err instanceof Error ? localCapabilityText(t, err.message) : t("localBrowser.error")); }
    finally { setBusy(false); }
  }
  async function clear() {
    if (!agentId) return;
    setBusy(true); setError(null); setSuccess(null);
    try { await localCapabilities.clearBrowser(agentId); setConfirm(false); setSuccess(t("localBrowser.cleared")); }
    catch (err) { setError(err instanceof Error ? localCapabilityText(t, err.message) : t("localBrowser.error")); }
    finally { setBusy(false); }
  }
  const checked = perAgent ? !!enabled : data?.setting.effective_value === true;
  return <section className="min-w-0 space-y-3 rounded-card border border-line p-4" aria-label={t("localBrowser.title")}>
    <label className="flex min-h-11 items-center gap-3 text-sm font-medium"><input type="checkbox" role="switch" checked={checked} disabled={busy || !data || override || (!!reason && !checked)} onChange={e => void change(e.target.checked)} />{t("localBrowser.title")}</label>
    <p className="text-sm text-muted">{t("localBrowser.help")}</p><p className="text-xs text-muted">{t("localBrowser.next")}</p>
    {!data && !error && <p role="status">{t("localBrowser.loading")}</p>}
    {reason && <p className="text-sm text-muted">{localCapabilityText(t, reason)}</p>}{override && <p className="text-sm text-muted">{t("localBrowser.override")}</p>}
    {data?.warning && <p role="status" className="text-sm text-warning">{localCapabilityText(t, data.warning)}</p>}
    {agentId != null && <Button className="min-h-11 min-w-11" disabled={busy} onClick={() => setConfirm(true)}>{t("localBrowser.clear")}</Button>}
    {error && <div role="alert"><p className="text-sm text-warning">{error}</p><Button className="min-h-11 min-w-11" onClick={() => setTick(v => v + 1)}>{t("localBrowser.retry")}</Button></div>}
    {success && <p role="status" className="text-sm">{success}</p>}
    <Dialog open={confirm} onOpenChange={setConfirm} title={t("localBrowser.clear")} description={t("localBrowser.confirmClear")} footer={<Button className="min-h-11 min-w-11" disabled={busy} onClick={() => void clear()}>{t("localBrowser.clear")}</Button>}><p className="text-sm">{t("localBrowser.help")}</p>{error && <p role="alert">{error}</p>}</Dialog>
  </section>;
}
