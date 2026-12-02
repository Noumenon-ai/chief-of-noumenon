// What the service worker and the popup decide without touching chrome APIs: which server
// address is acceptable, which site a tab is on, when a hand-off is over, and what a command
// from the server must look like. Pure functions, tested in tests/protocol.test.mjs.

export const DEFAULT_SERVER = "http://127.0.0.1:8310";
export const API = "/api/v1";
export const POLL_SECONDS = 20;
export const OPERATIONS = ["snapshot", "read", "click", "fill", "type", "press"];
const HANDOFF_ID = /^[0-9a-f]{32}$/;
const COMMAND_ID = /^[0-9a-f]{32}$/;
const LOOPBACK = ["127.0.0.1", "localhost", "[::1]"];

// The Chief address the owner typed, as an origin: http only on this machine, https anywhere.
// No path, query, credentials or fragment. Returns null when it is not acceptable.
export function normalizeServer(input) {
  let url;
  try {
    url = new URL(String(input || "").trim());
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash || (url.pathname !== "/" && url.pathname !== "")) return null;
  if (url.protocol === "http:" ? !LOOPBACK.includes(url.hostname) : url.protocol !== "https:") return null;
  // A plain host name or address: no wildcard can slip into the permission that pairing asks for.
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(url.hostname) && url.hostname !== "[::1]") return null;
  return url.origin;
}

// The one host permission pairing asks for: exactly the Chief address, nothing wider.
export function permissionPattern(server) {
  const origin = normalizeServer(server);
  return origin ? `${origin}/*` : null;
}

// The site (scheme, host and port) of an ordinary web page, or null for anything else:
// browser pages, files, the extension's own pages and addresses the extension cannot see.
export function originOf(url) {
  if (typeof url !== "string" || !url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

// True when the handed tab is no longer on the site it was handed over on. An address the
// extension can no longer read (Chrome withdraws it when the tab leaves the site) counts as left.
export function leftSite(handedOrigin, currentUrl) {
  const current = originOf(currentUrl);
  return current === null || current !== handedOrigin;
}

// What is sent when a tab is handed over: its id, its title and its site. Never the path,
// the query or anything from the page.
export function registration(tab, agentId) {
  const origin = originOf(tab && tab.url);
  if (!origin || !Number.isInteger(tab.id) || tab.id < 0 || !Number.isInteger(agentId) || agentId < 1) return null;
  return { agent_id: agentId, tab_id: tab.id, title: String(tab.title || "").slice(0, 200), origin };
}

// A command from the server, checked before it goes anywhere near the tab. The content script
// checks the arguments again (lib/page-core.js); this refuses whatever is not for this hand-off.
export function acceptCommand(command, handoff) {
  if (!command || typeof command !== "object" || !handoff) return null;
  if (typeof command.id !== "string" || !COMMAND_ID.test(command.id)) return null;
  if (!OPERATIONS.includes(command.operation)) return null;
  if (command.origin !== handoff.origin) return null;
  const args = command.arguments;
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  return { id: command.id, operation: command.operation, arguments: args, origin: handoff.origin };
}

// The stored hand-off, or null when what is stored is not one.
export function storedHandoff(value) {
  if (!value || typeof value !== "object") return null;
  if (typeof value.id !== "string" || !HANDOFF_ID.test(value.id)) return null;
  if (!Number.isInteger(value.tabId) || !originOf(value.origin) || originOf(value.origin) !== value.origin) return null;
  return { id: value.id, tabId: value.tabId, origin: value.origin, agentName: String(value.agentName || ""), title: String(value.title || "") };
}

// The answer posted back for a command. The site is the one Chrome reports for the tab,
// never one the page claims.
export function resultBody(commandId, reply, tabOrigin) {
  const body = { command_id: commandId, ok: Boolean(reply && reply.ok === true), origin: tabOrigin || "" };
  if (body.ok) body.data = reply.data && typeof reply.data === "object" ? reply.data : {};
  else body.error = typeof (reply && reply.error) === "string" ? reply.error.slice(0, 40) : "failed";
  return body;
}

// Seconds to wait before asking the server again after `failures` failed tries in a row.
export function backoffSeconds(failures) {
  return Math.min(30, 2 ** Math.min(Math.max(failures, 0), 5));
}

export function cleanPairingCode(input) {
  return String(input || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);
}

// Which words the popup shows for a failure. The server's own message is never shown as is.
export function errorKey(code) {
  const keys = {
    bad_address: "errorAddress",
    permission_denied: "errorPermission",
    pairing_code_invalid: "errorCode",
    pairing_scope_mismatch: "errorScope",
    locked_out: "errorLocked",
    rate_limited: "errorLocked",
    auth_required: "errorSignedOut",
    session_invalid: "errorSignedOut",
    scope_denied: "errorSignedOut",
    bot_not_found: "errorBot",
    tab_unavailable: "errorTab",
    not_a_web_page: "notWebPage",
    invalid_origin: "notWebPage",
    failed: "errorReach",
  };
  return typeof code === "string" && Object.hasOwn(keys, code) ? keys[code] : "errorGeneric";
}

// What the popup shows, from what is known. One of: pair, handed (this tab), ready.
export function popupView(state, tab) {
  if (!state || !state.paired) return { view: "pair" };
  const handoff = state.handoff || null;
  const webPage = Boolean(tab && originOf(tab.url));
  if (handoff && tab && handoff.tabId === tab.id) return { view: "handed", handoff, webPage };
  return { view: "ready", other: handoff, webPage };
}
