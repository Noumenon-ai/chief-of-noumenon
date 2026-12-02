"use client";
import { useT as useUiText } from "@/lib/use-i18n";

import Link from "next/link";
import { appColor, appDescription } from "@/lib/local-apps-catalog";
import { OneTapConnect } from "@/components/OneTapConnect";
import { ConnectionSafety } from "./ConnectionSafety";
import { LocalApps } from "@/components/LocalApps";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { api, type ComposioStatus } from "@/lib/api";
import {
  NO_FILTER, agentActionsText, cardState, connectionNote, filterActive, groupByCategory, mergeApps, pageQuery,
  sourceNotice, splitApps, toolCounts, type AppFilter, type CardState, type CatalogApp, type CatalogPage,
} from "@/lib/apps-catalog";
import {
  accountsOf, appLabel, statusLabel,
  type ComposioAccount,
} from "@/lib/connected-apps";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Banner } from "@/components/ui/Banner";
import { SkeletonList } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { EmptyState } from "@/components/ui/EmptyState";

const CHIP = "cursor-pointer rounded-full border border-line px-3 py-1 text-sm hover:bg-hover";
const CHIP_ON = "cursor-pointer rounded-full border border-ink bg-ink px-3 py-1 text-sm text-surface";
const CHIPS_SHOWN = 10;


// Pages of one search: tagged with what was asked, so "loading" is simply "the answer is not for this question yet".
type Loaded = { key: string; apps: CatalogApp[]; page: CatalogPage } | { key: string; error: string };

// Always leads with what failed, then the reason when there is one.
const message = (err: unknown, fallback: string) => err instanceof Error && err.message ? `${fallback} ${err.message}` : fallback;

const STATE_BADGE: Record<CardState, { tone: "neutral" | "success" | "warning" | "danger"; label: string }> = {
  no_key: { tone: "neutral", label: "Needs your Composio key" },
  not_connected: { tone: "neutral", label: "Not connected" },
  pending: { tone: "warning", label: "Finish connecting" },
  connected: { tone: "success", label: "Connected" },
  failed: { tone: "danger", label: "Connection failed" },
};

// The Apps page: Composio's catalog of apps, connecting and disconnecting them, and the owner's
// Composio key. Agent access is granted separately in each eligible agent's settings.
const subscribeLocation = () => () => {};
const currentSearch = () => window.location.search;
const emptySearch = () => "";

export function AppsApp() {
  const [safetyOpen, setSafetyOpen] = useState(false);
  const tx = useUiText();
  const search = useSyncExternalStore(subscribeLocation, currentSearch, emptySearch);
  const params = new URLSearchParams(search);
  const provider = params.get("app") || undefined;
  const returned = params.has("connected");
  useEffect(() => { if (returned) window.close(); }, [returned]);
  const agentId = /^[1-9][0-9]{0,9}$/.test(params.get("agent") ?? "") ? Number(params.get("agent")) : undefined;
  return <div className="min-h-dvh">
    <header className="flex h-12 items-center gap-4 border-b border-line px-4"><Link href="/chat/" className="text-sm text-muted hover:underline">{tx("← Chat")}</Link><h1 className="text-sm font-semibold">{tx("Apps")}</h1><Link href="/marketplace/" className="ml-auto text-sm underline">{tx("More tools")}</Link></header>
    <main className="mx-auto max-w-3xl space-y-6 px-5 py-8">
      <p className="text-sm text-muted">{tx("oneTap.privacy")}</p>
      {returned && <p role="status">{tx("oneTap.return")}</p>}
      <button type="button" className="min-h-11 text-sm text-muted underline" onClick={() => setSafetyOpen(true)}>{tx("first.safeLink")}</button>
      {safetyOpen && <ConnectionSafety reopen onDismiss={() => setSafetyOpen(false)} />}
      <AppsBrowser key={provider} onlyProvider={provider} agentId={agentId} />
      <details><summary className="min-h-11 cursor-pointer py-3 text-sm">{tx("oneTap.advanced")}</summary><LocalApps /></details>
    </main>
  </div>;
}

function Icon({ app }: { app: CatalogApp }) {
  return <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-avatar text-sm font-semibold text-white" style={{ backgroundColor: appColor(app.app) }}>{app.name.charAt(0).toUpperCase()}</span>;
}

export function AppsBrowser({ onlyProvider, onConnected, agentId }: { agentId?: number; onlyProvider?: string; onConnected?: (account: ComposioAccount) => void } = {}) {
  const tx = useUiText();
  const [searchInput, setSearchInput] = useState(onlyProvider ?? "");
  const [filter, setFilter] = useState<AppFilter>(NO_FILTER);
  const [allCategories, setAllCategories] = useState(false);
  const [tick, setTick] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [more, setMore] = useState<{ key: string; apps: CatalogApp[]; next: string | null } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [status, setStatus] = useState<ComposioStatus | null>(null);
  const [accounts, setAccounts] = useState<ComposioAccount[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [keyDraft, setKeyDraft] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [removingKey, setRemovingKey] = useState(false);

  // Typing waits a moment before it asks the server.
  useEffect(() => {
    const timer = setTimeout(() => setFilter((previous) => previous.search === searchInput ? previous : { ...previous, search: searchInput }), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const query = pageQuery(filter);
  const key = JSON.stringify([query.search, query.category, tick]);
  useEffect(() => {
    let cancelled = false;
    api.getComposioCatalog({ search: query.search, category: query.category })
      .then((page) => { if (!cancelled) setLoaded({ key, apps: page.apps, page }); })
      .catch((err: unknown) => { if (!cancelled) setLoaded({ key, error: message(err, "Could not load the apps.") }); });
    return () => { cancelled = true; };
  }, [key, query.search, query.category]);

  const ready = loaded !== null && loaded.key === key;
  const first = ready && !("error" in loaded) ? loaded : null;
  const extra = more !== null && more.key === key ? more : null;
  const apps = useMemo(() => first ? mergeApps(first.apps, extra?.apps ?? []).filter(app => !onlyProvider || app.app === onlyProvider) : [], [first, extra, onlyProvider]);
  const nextCursor = first ? (extra ? extra.next : first.page.next_cursor) : null;

  const loadMore = async () => {
    if (!first || !nextCursor) return;
    setLoadingMore(true);
    try {
      const page = await api.getComposioCatalog({ search: query.search, category: query.category, cursor: nextCursor });
      setMore((previous) => ({ key, apps: mergeApps(previous?.key === key ? previous.apps : [], page.apps), next: page.next_cursor }));
    } catch (err) { setError(message(err, "Could not load more apps.")); }
    finally { setLoadingMore(false); }
  };

  const loadAccounts = useCallback(async () => {
    try { setAccounts(await api.listComposioAccounts()); setError(null); }
    catch (err) { setError(message(err, "Could not load your connected apps.")); }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api.getComposioStatus().then((value) => {
      if (cancelled) return;
      setStatus(value);
      if (value.configured) void loadAccounts();
    }).catch((err: unknown) => { if (!cancelled) setError(message(err, "Could not load connected apps.")); });
    return () => { cancelled = true; };
  }, [loadAccounts]);

  const saveKey = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy("key"); setError(null); setNotice(null);
    try {
      const saved = await api.saveComposioKey(keyDraft.trim());
      setKeyDraft(""); setReplacing(false); setStatus(saved); setAccounts(null); setMore(null);
      toast("Key saved.");
      setTick((n) => n + 1);
      await loadAccounts();
    } catch (err) { setError(message(err, "Could not save the key.")); }
    finally { setBusy(null); }
  };

  const removeKey = async () => {
    setBusy("key"); setError(null); setNotice(null);
    try {
      await api.deleteComposioKey();
      setStatus((previous) => previous && { ...previous, configured: false });
      setAccounts(null); setRemovingKey(false); setMore(null);
      setNotice("Key removed from this app. Connected accounts were not revoked at Composio.");
      setTick((n) => n + 1);
    } catch (err) { setError(message(err, "Could not remove the key.")); }
    finally { setBusy(null); }
  };

  const disconnect = async (account: ComposioAccount) => {
    setBusy(`remove:${account.id}`); setError(null); setNotice(null);
    try {
      await api.disconnectComposioAccount(account.id);
      setConfirming(null);
      toast("Disconnected.");
      await loadAccounts();
    } catch (err) { setError(message(err, "Could not disconnect. Try again.")); }
    finally { setBusy(null); }
  };

  const configured = status?.configured === true;
  const showKeyForm = status !== null && replacing;
  const mineOf = (slug: string) => accountsOf(accounts ?? [], slug);
  const { connected, others } = splitApps(apps, accounts, filter, appLabel);
  const groups = groupByCategory(others);
  const categories = first ? first.page.categories : [];
  const shownChips = allCategories ? categories : categories.slice(0, CHIPS_SHOWN);
  const shownCount = connected.length + others.length;
  const banner = first ? sourceNotice(first.page, configured) : null;

  const accountRow = (account: ComposioAccount) => <li key={account.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
    <span>{account.alias ?? account.id} <span className="text-xs text-muted">· {statusLabel(account.status)}</span></span>
    {["EXPIRED", "INACTIVE", "FAILED"].includes(account.status) && <OneTapConnect provider={account.toolkit} reconnectAccountId={account.id} integration="composio" label={tx("Reconnect")} onConnected={() => void loadAccounts()} />}
    {confirming === account.id
      ? <span className="flex items-center gap-2 text-xs">{tx("Disconnect this account?")}<Button type="button" disabled={busy !== null} onClick={() => void disconnect(account)}>{busy === `remove:${account.id}` ? tx("Working…") : tx("Disconnect")}</Button>
          <Button type="button" disabled={busy !== null} onClick={() => setConfirming(null)}>{tx("Keep")}</Button></span>
      : <Button type="button" disabled={busy !== null} aria-label={`Disconnect ${account.alias ?? account.id}`} onClick={() => setConfirming(account.id)}>{tx("Disconnect")}</Button>}
  </li>;

  const details = (app: CatalogApp, detailsId: string) => <div id={detailsId} className="mt-3 space-y-3">
    {app.agent_actions === "curated" && <>
      <p className="text-xs text-muted">{tx("These are the only tools bots get for")}{" "}{app.name}{tx(". Write access also includes the reads. Every change asks you first on an approval card.")}</p>
      <ul className="divide-y divide-line text-sm">
        {app.curated_tools.map((tool) => <li key={tool.name} className="flex items-start justify-between gap-3 py-2">
          <span className="min-w-0 text-muted">{tool.description}</span>
          <Badge tone={tool.kind === "write" ? "warning" : "neutral"} className="shrink-0">{tool.kind === "write" ? tx("Write") : tx("Read")}</Badge>
        </li>)}
      </ul>
    </>}
    {app.agent_actions !== "curated" && app.agent_actions !== "unavailable" && <div className="space-y-2 text-xs text-muted">
      <p><Badge tone="warning">{tx("Approval required")}</Badge> {tx("No action of this app is treated as a read, whatever its name says.")}</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>{tx("A bot with this app allowed can search for its actions. Search does not run anything and shows part of the list, not every action.")}</li>
        <li>{tx("To run one, the bot needs the Read and change level, and you approve every call on a card that shows the app, account, action and exact arguments.")}</li>
        <li>{tx("Plan mode and the Read level never run it. If Composio changes the action while a card waits, the call is cancelled.")}</li>
        <li>{tx("Some actions need extra permissions Composio's sign-in does not ask for; those fail with a message.")}</li>
      </ul>
    </div>}
    {app.agent_actions === "unavailable" && <p className="text-xs text-muted">{agentActionsText(app)}</p>}
    <p className="text-xs text-muted">{tx("Connecting")}{" "}{app.name} {tx("does not allow any bot to use it. Allow it for a bot in that bot's settings (Bots → the bot → Connected apps).")}</p>
  </div>;

  const card = (app: CatalogApp) => {
    const mine = mineOf(app.app);
    const state = cardState(configured, mine);
    const badge = STATE_BADGE[state];
    const detailsId = `app-details-${app.app}`;
    const note = connectionNote(app);
    const counts = app.agent_actions === "curated" ? toolCounts(app) : null;
    return <li key={app.app} className="space-y-3 rounded-lg border border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <Icon app={app} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><h4 className="font-medium">{app.name}</h4>{app.agent_actions !== "unavailable" && <Badge tone={badge.tone}>{badge.label}</Badge>}{counts && <Badge tone="accent">{tx("Own tools")}</Badge>}</div>
            {app.description && <p className="mt-1 text-sm text-muted">{tx(appDescription({ service: app.app, category: app.categories[0] || "", description: app.description }))}</p>}
            <p className="mt-1 text-xs text-muted">{tx(app.agent_actions === "curated" ? "Bots read freely and ask before changing anything." : agentActionsText(app))}{note ? ` ${note}` : ""}</p>
          </div>
        </div>
        {app.agent_actions !== "unavailable" && <OneTapConnect agentId={agentId} provider={app.app} label={tx(mine.length ? "Add another" : "Connect")} onConnected={async c => {
          if (!agentId) { setStatus(await api.getComposioStatus()); setTick(n => n + 1); await loadAccounts(); }
          if (c.integration === "composio" && onConnected) { const latest = await api.listComposioAccounts(); const found = latest.find(a => a.id === c.id); if (found) onConnected(found); }
        }} />}
      </div>
      {mine.length > 0 && <ul className="divide-y divide-line text-sm">{mine.map(accountRow)}</ul>}
      <div>
        <Button variant="ghost" type="button" aria-expanded={open === app.app} aria-controls={detailsId}
 onClick={() => setOpen(open === app.app ? null : app.app)}>{open === app.app ? tx("Hide details") : tx("What bots can do")}</Button>
        {open === app.app && details(app, detailsId)}
      </div>
    </li>;
  };

  return <div className="min-w-0 space-y-6 [&_button]:min-h-11 [&_button]:min-w-11">
    {error && <Banner tone="danger" action={configured && accounts === null ? <Button type="button" onClick={() => void loadAccounts()}>{tx("Try again")}</Button> : undefined}>{error}</Banner>}
    {notice && <Banner>{notice}</Banner>}
    {!status && !error && <SkeletonList rows={3} />}

    {!configured && !replacing && <Button className="min-h-11" onClick={() => setReplacing(true)}>{tx("oneTap.setup")}</Button>}
    {showKeyForm && <section aria-labelledby="composio-key-title" className="space-y-3 rounded-lg border border-line p-5">
      <ConnectionSafety />
      <form onSubmit={saveKey} className="space-y-2">
        {!configured && <><p>{tx("oneTap.intro")}<br />{tx("oneTap.keyHelp")}</p><a className="inline-flex min-h-11 items-center underline" href="https://platform.composio.dev/" target="_blank" rel="noreferrer">{tx("oneTap.create")}</a><p>{tx("oneTap.copy")}</p></>}
        <h3 id="composio-key-title" className="font-semibold">{configured ? tx("New Composio project key") : tx("Connect your Composio account")}</h3>
        {!configured && <p className="text-sm text-muted">{tx("Add your own Composio project key to browse all of Composio's apps and connect them. It is stored encrypted on this computer and never shown again.")}</p>}
        <label htmlFor="composio-key" className="sr-only">{tx("Composio project key")}</label>
        <Input id="composio-key" type="password" value={keyDraft} disabled={busy !== null} required minLength={11}
 onChange={(event) => setKeyDraft(event.target.value)} autoComplete="off" spellCheck={false} placeholder={"ak_…"} />
        <p className="text-xs text-muted">{tx("Create a project key in your Composio dashboard (it starts with")}{" "}<code>{"ak_"}</code>{tx("). The key is checked with Composio before it is saved. A scoped key needs Connected accounts: Read, Session management: Write, Session tool execution: Write, and Toolkits: Read to list apps and their actions. Add Connected accounts: Write to disconnect accounts. Composio fixes scopes when you create a key, so make a new key after changing them.")}</p>
        <div className="flex gap-2">
          <Button type="submit" disabled={busy !== null || keyDraft.trim().length < 11}>{busy === "key" ? tx("Checking…") : tx("Save key")}</Button>
          {replacing && <Button type="button" disabled={busy !== null} onClick={() => { setReplacing(false); setKeyDraft(""); }}>{tx("Cancel")}</Button>}
        </div>
      </form>
    </section>}

    <div className="space-y-3">
      <label htmlFor="apps-search" className="sr-only">{tx("Search apps")}</label>
      <Input id="apps-search" type="search" placeholder={tx("Search apps")} value={searchInput} autoComplete="off"
 onChange={(event) => setSearchInput(event.target.value)} />
      <div className="flex flex-wrap gap-2" role="group" aria-label={tx("Filter apps")}>
        <button type="button" className={!filter.category && !filter.connectedOnly ? CHIP_ON : CHIP} aria-pressed={!filter.category && !filter.connectedOnly}
          onClick={() => { setFilter({ ...filter, category: null, connectedOnly: false }); setMore(null); }}>{tx("All")}</button>
        {configured && <button type="button" className={filter.connectedOnly ? CHIP_ON : CHIP} aria-pressed={filter.connectedOnly}
          onClick={() => setFilter({ ...filter, connectedOnly: !filter.connectedOnly })}>{tx("Connected")}</button>}
        {shownChips.map((category) => <button key={category.name} type="button" className={filter.category === category.name ? CHIP_ON : CHIP} aria-pressed={filter.category === category.name}
          onClick={() => { setFilter({ ...filter, category: filter.category === category.name ? null : category.name, connectedOnly: false }); setMore(null); }}>{category.name}</button>)}
        {categories.length > CHIPS_SHOWN && <button type="button" className={CHIP} aria-expanded={allCategories} onClick={() => setAllCategories(!allCategories)}>{allCategories ? tx("Fewer") : tx("More")}</button>}
      </div>
    </div>

    {loaded !== null && "error" in loaded && loaded.key === key && <Banner tone="danger" action={<Button type="button" onClick={() => setTick((n) => n + 1)}>{tx("Try again")}</Button>}>{loaded.error}</Banner>}
    {!ready && <SkeletonList rows={3} />}
    {banner && <Banner tone={banner.tone === "warning" ? "warning" : "info"}>{banner.text}</Banner>}

    {first && <>
      {shownCount === 0 && <EmptyState
        title={filterActive(filter) ? tx("No apps match.") : tx("No apps are available.")}
        description={filterActive(filter) ? tx("Try a different search or clear the filters.") : tx("Check back after the catalog refreshes.")}
        action={filterActive(filter) ? <Button type="button" onClick={() => { setSearchInput(""); setFilter(NO_FILTER); setMore(null); }}>{tx("Reset filters")}</Button> : undefined}
      />}
      {configured && accounts === null && !error && <SkeletonList rows={3} />}

      {connected.length > 0 && <section aria-labelledby="apps-connected" className="space-y-3">
        <h3 id="apps-connected" className="font-semibold">{tx("Connected")}</h3>
        <ul className="space-y-3">{connected.map(card)}</ul>
      </section>}
      {groups.map((group) => <section key={group.category} aria-label={group.category} className="space-y-3">
        <h3 className="font-semibold">{group.category}</h3>
        <ul className="space-y-3">{group.apps.map(card)}</ul>
      </section>)}
      {nextCursor && !filter.connectedOnly && <div className="flex items-center gap-3">
        <Button type="button" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? tx("Loading…") : tx("Show more apps")}</Button>
        <span className="text-xs text-muted">{first.page.total} {tx("apps match.")}</span>
      </div>}
    </>}

    {configured && <div className="flex flex-wrap gap-2 border-t border-line pt-4">
      {!replacing && <Button type="button" disabled={busy !== null} onClick={() => setReplacing(true)}>{tx("Replace key")}</Button>}
      {removingKey
        ? <span className="flex flex-wrap items-center gap-2 text-xs">{tx("Remove the key from this app? Connected accounts stay at Composio; disconnect them first to revoke them.")}<Button type="button" disabled={busy !== null} onClick={() => void removeKey()}>{tx("Remove key")}</Button>
            <Button type="button" disabled={busy !== null} onClick={() => setRemovingKey(false)}>{tx("Keep")}</Button></span>
        : <Button type="button" disabled={busy !== null} onClick={() => setRemovingKey(true)}>{tx("Remove key")}</Button>}
    </div>}
  </div>;
}
