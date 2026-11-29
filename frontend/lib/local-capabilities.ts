import { localCapabilityMessages } from "./locales/local-capabilities";
import { request, type ApplicationSetting } from "./api";

export type Folder = { name: string; path: string; symlink: boolean; readable: boolean; allowed: boolean; reason: string | null };
export type FolderListing = Folder & { home: string; parent: string | null; entries: Folder[]; truncated: boolean };
export type BrowserSettings = { setting: ApplicationSetting; reason: string | null; warning: string | null };
export const localCapabilities = {
  folders: (path?: string, hidden = false, search = "") => request<FolderListing>(`/folders?${new URLSearchParams({ ...(path ? { path } : {}), hidden: String(hidden), search })}`),
  createFolder: (path: string, name: string) => request<Folder>("/folders", { method: "POST", body: JSON.stringify({ path, name }) }),
  browser: () => request<BrowserSettings>("/local-browser/settings"),
  setBrowser: (value: boolean, expected_version: number) => request<BrowserSettings>("/local-browser/settings", { method: "PUT", body: JSON.stringify({ value, expected_version }) }),
  stopBrowser: (agent: number) => request(`/agents/${agent}/browser/stop`, { method: "POST" }),
  clearBrowser: (agent: number) => request(`/agents/${agent}/browser/data`, { method: "DELETE" }),
};

const recentKey = "chief.recentFolders";
export function recentFolders(): string[] {
  try { const items: unknown = JSON.parse(localStorage.getItem(recentKey) ?? "[]"); return Array.isArray(items) ? items.filter((p): p is string => typeof p === "string" && p.startsWith("/") && p.length <= 4096).slice(0, 8) : []; } catch { return []; }
}
export function rememberFolder(path: string) {
  try { localStorage.setItem(recentKey, JSON.stringify([path, ...recentFolders().filter(p => p !== path)].slice(0, 8))); } catch { /* Storage may be disabled. */ }
}

// Known backend refusals share the UI catalog; unexpected server errors remain readable.
export function localCapabilityText(t: (key: string) => string, value: string): string {
  const key = Object.entries(localCapabilityMessages).find(([, english]) => english === value)?.[0];
  return key ? t(key) : value;
}
