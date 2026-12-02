// The browser tab hand-off as the chat page shows it (docs/EXTENSION.md). Pure: no React, no
// network and no runtime imports, so node tests can load it.

export type HandedTab = {
  id: string;
  agent_id: number;
  agent_name: string;
  title: string;
  origin: string;
  started_at: string;
  ended_at: string | null;
  reason: string | null;
};

export type HandedTabs = { live: HandedTab[]; recent: HandedTab[] };

export const TAB_TOOL_PREFIX = "mcp__handed_tab__";
const REASONS = ["taken_back", "tab_closed", "navigated", "timeout", "replaced", "revoked"];
const MAX_RECEIPTS = 3;

function rows(value: unknown): HandedTab[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is HandedTab =>
    !!row && typeof row === "object" && typeof (row as HandedTab).id === "string"
    && typeof (row as HandedTab).agent_id === "number" && typeof (row as HandedTab).title === "string"
    && typeof (row as HandedTab).origin === "string");
}

/** What the server said, whatever shape it came in: anything unexpected is no hand-off. */
export function parseHandedTabs(body: unknown): HandedTabs {
  const data = body && typeof body === "object" ? body as { live?: unknown; recent?: unknown } : {};
  return { live: rows(data.live), recent: rows(data.recent) };
}

/** The tab handed to this bot now (if any), and the hand-offs to it that just ended, newest first. */
export function forBot(tabs: HandedTabs, agentId: number | null | undefined): { live: HandedTab | null; ended: HandedTab[] } {
  if (agentId == null) return { live: null, ended: [] };
  const live = tabs.live.find(tab => tab.agent_id === agentId) ?? null;
  const ended = tabs.recent.filter(tab => tab.agent_id === agentId && tab.id !== live?.id).slice(0, MAX_RECEIPTS);
  return { live, ended };
}

/** "https://shop.example:8443" -> "shop.example:8443": the site as the card names it. */
export function siteOf(origin: string): string {
  return origin.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
}

export function cardParams(tab: HandedTab): { title: string; site: string } {
  return { title: tab.title || siteOf(tab.origin), site: siteOf(tab.origin) };
}

/** The catalog key that says why a hand-off ended. An unknown reason gets the plain fallback. */
export function reasonKey(reason: string | null | undefined): string {
  return `handedTab.reason.${reason && REASONS.includes(reason) ? reason : "other"}`;
}

export function isTabTool(tool: string): boolean {
  return tool.startsWith(TAB_TOOL_PREFIX);
}

/** The catalog key for "<bot> wants to ..." on a tab action's approval card, or null for any other tool. */
export function tabActionKey(tool: string): string | null {
  if (!isTabTool(tool)) return null;
  const name = tool.slice(TAB_TOOL_PREFIX.length);
  if (name === "tab_click") return "handedTab.action.click";
  if (name === "tab_fill" || name === "tab_type") return "handedTab.action.type";
  if (name === "tab_press") return "handedTab.action.press";
  return null;
}

/** A paired browser extension, from the scopes the server reports for a device. */
export function isExtensionDevice(scopes: readonly string[]): boolean {
  return scopes.includes("browser_tab");
}
