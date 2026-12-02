// Shared guarded browser storage; a blocked getter is as harmless as a failed read.
export type BrowserStorage = () => Pick<Storage, "getItem" | "setItem">;
export function readBrowserValue(storage: BrowserStorage, key: string): string | null {
  try { return storage().getItem(key); } catch { return null; }
}
export function writeBrowserValue(storage: BrowserStorage, key: string, value: string): boolean {
  try { storage().setItem(key, value); return true; } catch { return false; }
}
