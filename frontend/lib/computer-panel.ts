import { readBrowserValue, writeBrowserValue } from "./browser-storage.ts";
// Browser-only convenience. Blocked or invalid storage falls back to live state.
type StorageLike = Pick<Storage, "getItem" | "setItem">;
export const computerPanelKey = (botId: number) => `od-computer-panel-${botId}`;

export function readComputerPanel(storage: () => StorageLike, botId: number): boolean | undefined {
  const value = readBrowserValue(storage, computerPanelKey(botId));
  return value === "open" ? true : value === "closed" ? false : undefined;
}

export function writeComputerPanel(storage: () => StorageLike, botId: number, open: boolean): boolean {
  return writeBrowserValue(storage, computerPanelKey(botId), open ? "open" : "closed");
}

export function computerPanelOpen(choice: boolean | undefined, state?: string | null): boolean {
  return choice ?? state === "running";
}
