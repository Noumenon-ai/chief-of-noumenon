import { readBrowserValue, writeBrowserValue, type BrowserStorage } from "./browser-storage.ts";

export const IDEA_KEYS = Array.from({ length: 8 }, (_, i) => `first.idea${i + 1}`);
export function showIdeas(messageCount: number, typing: boolean, loading: boolean): boolean {
  return messageCount === 0 && !typing && !loading;
}
export function focusIdea(box: Pick<HTMLTextAreaElement, "value" | "focus" | "setSelectionRange">): void {
  box.focus();
  const match = /\[[^\]\n]+\]/.exec(box.value);
  if (match) box.setSelectionRange(match.index, match.index + match[0].length);
}
export function shouldFocusMessage(event: Pick<KeyboardEvent, "key" | "defaultPrevented" | "isComposing" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">, fieldFocused: boolean, dialogOpen: boolean): boolean {
  return event.key === "/" && !event.defaultPrevented && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !fieldFocused && !dialogOpen;
}
export const SAFETY_KEY = "chief-connect-safety-dismissed";
export function safetyDismissed(storage: BrowserStorage): boolean {
  return readBrowserValue(storage, SAFETY_KEY) === "1";
}
export function dismissSafety(storage: BrowserStorage): boolean {
  return writeBrowserValue(storage, SAFETY_KEY, "1");
}
