"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, request, type Agent } from "@/lib/api";
import type { ChatCardItem } from "@/lib/transcript";
import { callHref, formatCallNumber } from "@/lib/call-card";
import { useT } from "@/lib/use-i18n";
import { useSession } from "@/components/AuthGate";
import { UserMessage } from "./items";
import { Button } from "@/components/ui/Button";
import { type AppConnection, type LocalCatalog } from "@/components/LocalApps";
import { OneTapConnect, type ConnectedAccount } from "@/components/OneTapConnect";
import { BotTestCard } from "./BotTestCard";
import { appDescription } from "@/lib/local-apps-catalog";

export function ChatCard({ item, threadId, agentId, running }: { item: ChatCardItem; threadId: number; agentId?: number; running: boolean }) {
  const t = useT();
  const { session } = useSession();
  const admin = session?.scopes.includes("admin");
  const grantAgentId = item.agentId ?? agentId;
  const [integration, setIntegration] = useState(item.integration ?? "connector");
  const composio = integration === "composio";
  const [account, setAccount] = useState<AppConnection | null>(null);
  const [level, setLevel] = useState("read");
  const [description, setDescription] = useState("");
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [answered, setAnswered] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [copyStatus, setCopyStatus] = useState("");
  const lock = useRef(false);
  const lastAttempt = useRef<{ choice: number | null; label: string } | null>(null);
  const onConnected = useCallback((connection: ConnectedAccount) => { setAccount(connection); setIntegration(connection.integration); setAvailable(true); }, []);
  useEffect(() => {
    if (item.cardKind !== "connect" || item.answer || !admin || item.reconnectAccountId) return;
    let live = true;
    if (composio) {
      api.getComposioStatus().then(async status => status.configured ? api.listComposioAccounts() : []).then(accounts => {
        if (!live) return;
        setAvailable(true); setError("");
        const account = accounts.find(c => c.toolkit === item.provider && (!item.reconnectAccountId || c.id === item.reconnectAccountId) && c.status === "ACTIVE");
        setAccount(account ? { id: account.id, service: account.toolkit, connectionName: account.alias ?? account.id, status: "active" } : null);
      }).catch(() => { if (live) setError(t("Could not load the app. Retry.")); });
      return () => { live = false; };
    }
    request<LocalCatalog>("/integrations/connector").catch(error => { if (error instanceof ApiError && error.code === "invalid_response") throw error; return null; }).then(async catalog => {
      if (!live) return;
      const app = catalog?.providers.find(p => p.service === item.provider);
      if (app) setDescription(appDescription(app));
      const local = catalog?.connections.find(c => c.service === item.provider && (!item.reconnectAccountId || c.id === item.reconnectAccountId) && ["active", "added"].includes(c.status));
      setAvailable(true); setError("");
      if (local) { setAccount(local); return; }
      if (item.reconnectAccountId) return;
      const status = await api.getComposioStatus();
      const accounts = status.configured ? await api.listComposioAccounts() : [];
      if (!live) return;
      const connected = accounts.find(c => c.toolkit === item.provider && (!item.reconnectAccountId || c.id === item.reconnectAccountId) && c.status === "ACTIVE");
      if (connected) { setIntegration("composio"); setAccount({ id: connected.id, service: connected.toolkit, connectionName: connected.alias ?? connected.id, status: "active" }); }
    }).catch(() => { if (live) setError(t("Could not load the app. Retry.")); });
    return () => { live = false; };
  }, [item.reconnectAccountId, item.cardKind, item.provider, item.answer, admin, retry, t, composio]);
  const answer = async (choice: number | null, label: string) => {
    if (lock.current || item.answer || answered || running) return;
    lastAttempt.current = { choice, label };
    lock.current = true; setBusy(true); setError("");
    try {
      if (item.cardKind === "connect" && choice !== -1) {
        if (!account || !grantAgentId || !available) throw new Error("Unavailable");
        if (composio) {
          const bot = await request<Agent>(`/agents/${grantAgentId}`);
          await api.updateAgent(grantAgentId, {
            connector_scopes: { ...bot.connector_scopes, [item.provider]: level === "act" ? "write" : "read" },
            connector_account_scopes: { ...bot.connector_account_scopes, [item.provider]: [...new Set([...(bot.connector_account_scopes?.[item.provider] ?? []), account.id])] },
          });
        } else {
        const grants = await request<Record<string, string>>(`/integrations/connector/grants/${grantAgentId}`);
        await request(`/integrations/connector/grants/${grantAgentId}`, { method: "PUT", body: JSON.stringify({ ...grants, [account.id]: level }) });
        }
      }
      await request(`/threads/${threadId}/cards/${item.cardId}`, { method: "POST", body: JSON.stringify({ choice, ...(account ? { connection_id: account.id, integration } : {}), ...(item.cardKind === "brief" ? { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } : {}) }) });
      setAnswered(label);
    } catch { setError(t("Could not save your answer. Check the app and engine, then retry.")); }
    finally { setBusy(false); lock.current = false; }
  };
  if ((item.cardKind === "bot_test" || item.cardKind === "bot_test_result") && item.testId) return <BotTestCard testId={item.testId} result={item.cardKind === "bot_test_result"} running={running} />;
  const receipt = item.answer || answered;
  // A typed reply is rendered by turn.started, including when replaying saved events.
  if (receipt && item.cardKind === "welcome" && item.answerTurnId != null) return null;
  if (receipt && item.cardKind === "welcome" && receipt !== "Dismissed" && receipt !== t("Dismissed")) return <UserMessage item={{ kind: "user", key: item.key, turnId: null, text: t(receipt), attachments: [] }} threadId={threadId} />;
  if (receipt && item.cardKind !== "call") return <p className="rounded-field border border-line px-3 py-2 text-sm" data-testid="answered-card">{item.cardKind === "connect" ? t(receipt.startsWith("Skipped") || receipt === t("botSetup.skipped") ? "botSetup.skipped" : "Connected") : t(receipt)}</p>;
  const choices = item.cardKind === "welcome" ? [t("Connect Gmail"), t("Set up a daily brief"), t("Just chat")] : item.cardKind === "brief" ? [t("Every morning at 8"), t("Not now")] : item.options;
  const disabled = busy || running || (item.cardKind !== "question" && item.cardKind !== "call" && !admin);
  const href = callHref(item.phoneNumber);
  return <article className="chat-choice-card min-w-0 space-y-3 rounded-card border border-line bg-surface p-4" aria-label={t(item.cardKind === "call" ? "Prepared call" : item.cardKind === "connect" ? "Connect app" : item.cardKind === "brief" ? "A daily brief" : item.cardKind === "welcome" ? "Welcome" : "Chat question")} data-testid={`chat-${item.cardKind}`}>
    {item.cardKind === "call" && <div className="space-y-3 [overflow-wrap:anywhere]">
      <h2 dir="auto" className="font-semibold">{item.name}</h2>
      <p dir="ltr" className="text-sm">{formatCallNumber(item.phoneNumber || "")}</p>
      <p dir="auto" className="text-sm">{item.purpose}</p>
      <ul className="list-inside list-disc space-y-1 text-sm">{item.talkingPoints?.map((point, index) => <li dir="auto" key={index}>{point}</li>)}</ul>
      {item.details && <div className="text-sm"><h3 className="font-medium">{t("Details to give")}</h3><p dir="auto">{item.details}</p></div>}
      <p className="text-sm text-muted">{t("Opens your phone’s dialer. You place the call and talk.")}</p>
      {href ? <div className="space-y-2">
        <a href={href} className="inline-flex min-h-11 w-full items-center justify-center rounded-field bg-accent-fill px-4 py-3 text-sm font-medium text-accent-fg hover:opacity-90">{t("Call")}</a>
        <Button className="min-h-11 w-full" onClick={async () => {
          try { await navigator.clipboard.writeText(item.phoneNumber!); setCopyStatus(t("Copied")); }
          catch { setCopyStatus(t("Could not copy the number. Select it and copy.")); }
        }}>{t("Copy number")}</Button>
        {copyStatus && <p role="status" className="text-sm">{copyStatus}</p>}
      </div> : <p className="text-sm text-danger">{t("Invalid phone number. Ask the bot to prepare the card again.")}</p>}
      {receipt ? <p data-testid="answered-card" className="text-sm">{t(receipt === "Didn't reach them" ? "Didn’t reach them" : receipt)}</p> : <div className="flex flex-wrap gap-2">
        <Button disabled={disabled} onClick={() => void answer(0, t("Done"))}>{t("Done")}</Button>
        <Button disabled={disabled} onClick={() => void answer(1, t("Didn’t reach them"))}>{t("Didn’t reach them")}</Button>
      </div>}
    </div>}
    {item.cardKind === "welcome" && <>
      <Link className="inline-flex min-h-11 items-center rounded-field bg-accent-fill px-4 text-accent-fg" href="/chat?view=agents&setup=describe">{t("botSetup.describe")}</Link>
      <h2 className="font-semibold">{t("Hello, I’m {name}.", { name: item.name })}</h2>
      <p className="text-sm">{t("I can help plan your day, summarize a PDF, or draft a reply. What would you like to do first?")}</p>
    </>}
    {item.cardKind === "question" && <h2 dir="auto" className="break-words font-semibold">{item.question}</h2>}
    {item.cardKind === "brief" && <>
      <h2 className="font-semibold">{t("A daily brief")}</h2>
      <p className="text-sm">{t("A read-only summary of your day, every morning at 8 in your time zone. Gmail and Calendar are included once connected and allowed for this bot.")}</p>
    </>}
    {item.cardKind === "connect" ? <>
      <h2 className="font-semibold">{item.name}</h2>
      <p className="text-sm text-muted">{t(description)}</p>
      <p className="text-xs text-muted">{t("oneTap.privacy")}</p>
      <p className="text-sm">{t("Bots read freely and ask before changing anything.")}</p>
      {item.reconnectAccountId && <p>{t("oneTap.expired")}</p>}
      {item.brief && <p className="text-sm">{t("Your brief will cover this app once connected and allowed for this bot.")}</p>}
      {account ? <>
        <p className="text-sm">{t("Connected")} · {account.connectionName}</p>
        <label className="block text-sm">{t("Access for this bot")}<select value={level} disabled={disabled} onChange={e => setLevel(e.target.value)} className="mt-2 min-h-11 w-full rounded-field border border-line bg-surface px-3"><option value="read">{t("Read only")}</option><option value="act">{t("Read and ask to act")}</option></select></label>
        <Button variant="primary" className="min-h-11" disabled={disabled} onClick={() => void answer(null, t("Connected"))}>{t("Save access and continue")}</Button>
      </> : <OneTapConnect reconnectAccountId={item.reconnectAccountId} integration={item.integration} provider={item.provider} disabled={disabled} onConnected={onConnected} />}
      <Button className="min-h-11" disabled={busy || running || (!admin && !session?.scopes.includes("manage"))} onClick={() => void answer(-1, t("botSetup.skipped"))}>{t("botSetup.skip")}</Button>

    </> : item.cardKind !== "call" && <>
      <div className="space-y-2">{choices.map((option, index) => <button type="button" key={index} disabled={disabled} onClick={() => void answer(index, option)} className="flex min-h-11 w-full items-start gap-3 rounded-field border border-line px-3 py-3 text-start text-sm hover:bg-hover disabled:opacity-50"><span className="font-mono" aria-hidden="true">{String.fromCharCode(65 + index)}</span><span dir="auto" className="min-w-0 break-words">{option}</span></button>)}</div>
      {item.cardKind === "question" && <p className="text-sm text-muted">{t("or answer below")}</p>}
      {item.cardKind === "welcome" && <div className="flex justify-end border-t border-line pt-2"><Button size="sm" className="text-xs text-muted" variant="ghost" disabled={disabled} onClick={() => void answer(-1, t("Dismissed"))}>{t("Dismiss")}</Button></div>}
    </>}
    {!admin && item.cardKind !== "question" && <p className="text-sm">{t("Open this card in your owner browser.")}</p>}
    {error && <div role="alert" className="text-sm text-danger">{error}<Button type="button" disabled={busy} onClick={() => { if (lastAttempt.current) void answer(lastAttempt.current.choice, lastAttempt.current.label); else { setRetry(value => value + 1); setError(""); } }}>{t("Retry")}</Button></div>}
  </article>;
}
