"use client";
import { ConnectionSafety } from "./ConnectionSafety";
import { useEffect, useRef, useState } from "react";
import { api, request, type Agent } from "@/lib/api";
import { reservePage, type ComposioLink, type ComposioAccount } from "@/lib/connected-apps";
import { useT } from "@/lib/use-i18n";
import { useSession } from "@/components/AuthGate";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Dialog } from "@/components/ui/Dialog";
import { LocalApps, type AppConnection } from "@/components/LocalApps";

export type ConnectedAccount = AppConnection & { integration: "composio" | "connector"; composioAccount?: ComposioAccount };
type Route = { route: "setup" | "local" | "composio"; reason: string | null };

export function OneTapConnect({ provider, disabled, onConnected, agentId, label, reconnectAccountId, integration }: {
  reconnectAccountId?: string; integration?: "connector" | "composio";
  provider: string; disabled?: boolean; onConnected?: (account: ConnectedAccount) => void; agentId?: number; label?: string;
}) {
  const t = useT(), { session } = useSession();
  const [safetyStarted, setSafetyStarted] = useState(false);
  const [panel, setPanel] = useState<"setup" | "local" | null>(null);
  const [reason, setReason] = useState<string | null>(null), [key, setKey] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(false);
  const [waiting, setWaiting] = useState<(ComposioLink & { deadline: number }) | null>(null);
  const [account, setAccount] = useState<ConnectedAccount | null>(null), [granted, setGranted] = useState(false);
  const working = useRef(false);
  const callback = useRef(onConnected);
  useEffect(() => { callback.current = onConnected; }, [onConnected]);
  const admin = session?.scopes.includes("admin");
  useEffect(() => {
    if (!waiting) return;
    let live = true, timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const accounts = await api.listComposioAccounts();
        if (!live) return;
        const found = accounts.find(a => a.id === waiting!.account_id && a.toolkit === provider);
        if (found?.status === "ACTIVE") {
          const connected: ConnectedAccount = { id: found.id, service: found.toolkit, connectionName: found.alias ?? found.id, status: "active", integration: "composio", composioAccount: found };
          setWaiting(null); setAccount(connected); callback.current?.(connected); return;
        }
        if ((found && ["FAILED", "EXPIRED", "INACTIVE"].includes(found.status) && !reconnectAccountId) || Date.now() > waiting!.deadline) throw new Error();
        timer = setTimeout(() => void poll(), 3000);
      } catch { if (live) { setWaiting(null); setError(true); } }
    }
    void poll();
    return () => { live = false; clearTimeout(timer); };
  }, [waiting, provider, reconnectAccountId]);

  async function start(saveKey = false) {
    if (working.current) return;
    setSafetyStarted(true);
    if (reconnectAccountId && integration === "connector") { setPanel("local"); return; }
    working.current = true; setBusy(true); setError(false);
    const page = reservePage(window.openDots, (url, target) => window.open(url, target));
    try {
      if (saveKey) { await api.saveComposioKey(key.trim()); setKey(""); }
      const selected = await request<Route>(`/integrations/composio/route/${encodeURIComponent(provider)}`);
      if (reconnectAccountId && integration === "composio" && selected.route === "local") throw new Error();
      if (selected.route !== "composio") { page.cancel(); setReason(selected.reason); setPanel(selected.route); return; }
      const link = await api.connectComposioApp(provider, undefined, reconnectAccountId);
      await page.navigate(link.redirect_url);
      setPanel(null); setWaiting({ ...link, deadline: Date.now() + link.expires_in_seconds * 1000 });
    } catch { page.cancel(); setError(true); }
    finally { setBusy(false); working.current = false; }
  }
  async function grant() {
    if (!account || !agentId || working.current) return;
    working.current = true; setBusy(true); setError(false);
    try {
      if (account.integration === "composio") {
        const bot = await request<Agent>(`/agents/${agentId}`);
        await api.updateAgent(agentId, {
          connector_scopes: { ...bot.connector_scopes, [provider]: bot.connector_scopes?.[provider] ?? "read" },
          connector_account_scopes: { ...bot.connector_account_scopes, [provider]: [...new Set([...(bot.connector_account_scopes?.[provider] ?? []), account.id])] },
        });
      } else {
        const grants = await request<Record<string, string>>(`/integrations/connector/grants/${agentId}`);
        await request(`/integrations/connector/grants/${agentId}`, { method: "PUT", body: JSON.stringify({ ...grants, [account.id]: grants[account.id] ?? "read" }) });
      }
      setGranted(true);
    } catch { setError(true); }
    finally { setBusy(false); working.current = false; }
  }
  return <div className="min-w-0 space-y-2 text-sm">
    {safetyStarted && panel === null && <ConnectionSafety />}
    {account ? <p role="status">{t("Connected")} · {account.connectionName}</p> : <Button className="min-h-11" variant="primary" disabled={disabled || busy || !!waiting || !admin} onClick={() => void start()}>{busy ? t("Opening…") : label ?? t("Connect")}</Button>}
    {account && agentId && !granted && <Button className="min-h-11" disabled={busy || !admin} onClick={() => void grant()}>{t("oneTap.grantBot", { id: agentId })}</Button>}
    {granted && <p role="status">{t("Access saved. Start a new turn to use newly granted accounts.")}</p>}
    {waiting && <><p role="status">{t("oneTap.wait")}</p><Button className="min-h-11" onClick={() => setWaiting(null)}>{t("Stop waiting")}</Button></>}
    {!account && !reconnectAccountId && <button type="button" className="min-h-11 text-start text-xs underline" disabled={disabled || busy || !!waiting || !admin} onClick={() => { setReason(null); setPanel("local"); }}>{t("oneTap.advanced")}</button>}
    {error && <p role="alert" className="text-danger">{t("oneTap.error")}</p>}
    {!admin && <p>{t("Open this card in your owner browser.")}</p>}
    <Dialog open={panel !== null} onOpenChange={open => { if (!open) { setPanel(null); setKey(""); } }} title={t(panel === "setup" ? "oneTap.setup" : "oneTap.advanced")}>
      <div className="min-w-0 space-y-3 [overflow-wrap:anywhere] [&_button]:min-h-11 [&_button]:min-w-11">
        {panel === "setup" && <ConnectionSafety />}
        {panel === "setup" ? <form className="space-y-3" onSubmit={e => { e.preventDefault(); void start(true); }}>
          <p>{t("oneTap.intro")}<br />{t("oneTap.keyHelp")}</p>
          <a className="inline-flex min-h-11 items-center underline" href="https://platform.composio.dev/" target="_blank" rel="noreferrer">{t("oneTap.create")}</a>
          <p>{t("oneTap.copy")}</p>
          <label className="block">{t("oneTap.key")}<Input type="password" autoComplete="off" required minLength={11} maxLength={203} value={key} onChange={e => setKey(e.target.value)} /></label>
          <p className="text-xs text-muted">{t("oneTap.privacy")}</p>
          {error && <p role="alert" className="text-danger">{t("oneTap.error")}</p>}
          <Button className="min-h-11" type="submit" disabled={busy}>{t(busy ? "Opening…" : "oneTap.save")}</Button>
        </form> : <>{reason && <p>{t(`oneTap.local.${reason}`)}</p>}<LocalApps onlyProvider={provider} reconnectAccountId={reconnectAccountId} onConnected={c => { const connected: ConnectedAccount = { ...c, integration: "connector" }; setAccount(connected); setPanel(null); callback.current?.(connected); }} onCancel={() => setPanel(null)} /></>}
      </div>
    </Dialog>
  </div>;
}
