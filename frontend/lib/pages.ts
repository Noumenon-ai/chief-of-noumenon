// Pages a bot built for the owner (docs/PAGES.md): how the untrusted HTML is wrapped before it is shown
// or downloaded, and what the server said about a page. Pure: no React, no network and no runtime
// imports, so node tests can load it.
//
// A page is written by a model. It is never put into the app's own document. It is shown only inside
// <iframe sandbox="allow-scripts"> loaded through srcdoc (an opaque origin: no cookies, no storage, no
// reach into the app), and the document that frame gets is built here by trusted code with a
// Content-Security-Policy as the first element of <head>.
//
// Two frames, one inside the other. A sandboxed frame may still navigate ITSELF (location = ..., a link,
// a meta refresh), and that request would carry page data to any server: a policy inside a document does
// not govern where that document goes next. The embedding document's `frame-src` does. So the app's
// frame holds a small trusted shell with the same policy, and the shell's frame holds the page: the
// shell's `frame-src 'none'` refuses every navigation of the page, before any request is made.
//
// Two modes, chosen by the owner for each page (the page's `interactive` setting; no bot can set it):
//   static (the default): both frames have an EMPTY sandbox and the policy says `script-src 'none'`. No
//     script of the page runs at all: no inline script, no event handler, no javascript: link. With no
//     script there is also no WebRTC, the one outward channel the policy cannot close.
//   interactive: both frames have `sandbox="allow-scripts"` and inline scripts run, so filters, switches
//     and charts work. Still no network, no navigation and no reach into the app.

/** The whole sandbox attribute of an interactive page, exactly. No same-origin, top-navigation, popups, forms, downloads or modals. */
export const PAGE_SANDBOX = "allow-scripts";
/** The whole sandbox attribute of a static page: no token at all, so scripts do not run either. */
export const PAGE_SANDBOX_STATIC = "";

/**
 * Interactive: inline scripts and styles work; nothing can be loaded from or sent to the network.
 * `webrtc 'block'` is extra hardening: browsers that know it refuse peer connections, the others ignore it.
 */
export const PAGE_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'; connect-src 'none'; frame-src 'none'; webrtc 'block'";
/** Static: the same, with no script at all. */
export const PAGE_CSP_STATIC = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'; connect-src 'none'; frame-src 'none'; webrtc 'block'";

export function pageSandbox(interactive: boolean): string {
  return interactive ? PAGE_SANDBOX : PAGE_SANDBOX_STATIC;
}

export function pageCsp(interactive: boolean): string {
  return interactive ? PAGE_CSP : PAGE_CSP_STATIC;
}

export const PAGE_REFERRER_POLICY = "no-referrer";
export const PAGE_TITLE_MAX = 120;
export const PAGE_VERSIONS_KEPT = 10;

const cspMeta = (interactive: boolean) => `<meta http-equiv="Content-Security-Policy" content="${pageCsp(interactive)}">`;
// A tag with quoted attribute values read as a whole, so a ">" inside a value does not end it early.
const META_TAG = /<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>?/gi;
const BASE_TAG = /<\/?base\b(?:[^>"']|"[^"]*"|'[^']*')*>?/gi;
const POLICY_META = /http-equiv\s*=\s*["']?\s*content-security-policy/i;

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/**
 * The page's HTML without any Content-Security-Policy <meta> or <base> of its own. Repeated until
 * nothing is left, so a tag hidden inside another ("<ba<base>se>") does not survive its removal.
 * Defence in depth only: a page's own policy can only narrow ours, and `base-uri 'none'` already
 * ignores a <base>.
 */
export function stripPagePolicies(html: string): string {
  let current = html;
  for (;;) {
    const next = current
      .replace(META_TAG, tag => (POLICY_META.test(tag) ? "" : tag))
      .replace(BASE_TAG, "");
    if (next === current) return next;
    current = next;
  }
}

// Runs inside the page's frame, before the page's own content. It only makes links kind: a click on a
// link shows its address as text instead of leaving a dead frame behind. Nothing depends on it for
// safety: a page that removes it still cannot navigate or reach the network (PAGE_CSP, the shell).
function linkGuard(label: string): string {
  const text = JSON.stringify(label).replace(/</g, "\\u003c");
  return `(function(){var label=${text},bar=null,timer=0;`
    + "function show(address){if(!bar){bar=document.createElement('div');bar.setAttribute('role','status');bar.setAttribute('dir','auto');"
    + "bar.style.cssText='position:fixed;left:8px;right:8px;bottom:8px;z-index:2147483647;padding:10px 12px;border:1px solid #d9d4f2;border-radius:12px;background:#fff;color:#1b1740;font:13px/1.4 system-ui,sans-serif;overflow-wrap:anywhere;box-shadow:0 4px 18px rgba(27,23,64,.18)';"
    + "(document.body||document.documentElement).appendChild(bar);}"
    + "bar.textContent=label+' '+address;clearTimeout(timer);timer=setTimeout(function(){if(bar){bar.remove();bar=null;}},8000);}"
    + "function onLink(event){var el=event.target;while(el&&el.nodeType===1&&el.tagName!=='A'&&el.tagName!=='AREA')el=el.parentNode;"
    + "if(!el||el.nodeType!==1)return;var href=el.getAttribute('href');if(href===null)return;event.preventDefault();"
    + "if(href.charAt(0)==='#'){var id=decodeURIComponent(href.slice(1));var target=id?document.getElementById(id)||document.getElementsByName(id)[0]:document.documentElement;"
    + "if(target&&target.scrollIntoView)target.scrollIntoView();return;}show(href);}"
    + "addEventListener('click',onLink,true);addEventListener('auxclick',onLink,true);"
    + "addEventListener('submit',function(event){event.preventDefault();},true);})();";
}

/**
 * The document a page is shown as, or saved as. Everything before <body> is written here; the page's
 * HTML goes inside <body> whatever it contains, so nothing of the page can come before the policy. A
 * whole document given as the page still works: the parser folds its <html>, <head> and <body> into ours.
 * `linkNote` (the words shown before a clicked link's address) adds the link guard, to an interactive
 * page only; a downloaded file is an ordinary document without it. `interactive` is the owner's setting
 * for the page and defaults to off: a static page gets the policy without scripts and no script of ours.
 */
export function wrapPage(html: string, options: { title?: string; linkNote?: string; interactive?: boolean } = {}): string {
  const interactive = options.interactive === true;
  const title = options.title ? `<title>${escapeHtml(options.title)}</title>` : "";
  const guard = interactive && options.linkNote !== undefined ? `<script>${linkGuard(options.linkNote)}</script>` : "";
  // A static page cannot be asked to cancel a click, and a followed link would leave a dead frame (the
  // navigation is refused), so in the frame its links do not take the pointer. Convenience, not a boundary.
  const inert = !interactive && options.linkNote !== undefined ? "<style>a[href],area[href]{pointer-events:none}</style>" : "";
  return "<!doctype html>\n<html>\n<head>"
    + cspMeta(interactive)
    + '<meta charset="utf-8">'
    + `<meta name="referrer" content="${PAGE_REFERRER_POLICY}">`
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + title
    + "<style>html{background:#fff;color:#111;color-scheme:light}</style>"
    + inert
    + guard
    + "</head>\n<body>\n"
    + stripPagePolicies(html)
    + "\n</body>\n</html>\n";
}

/**
 * The trusted shell the app's frame is given: the same policy, no script, and one sandboxed frame
 * holding the wrapped page. Its `frame-src 'none'` is what stops the page from navigating itself.
 */
export function pageShell(wrapped: string, title = "", interactive = false): string {
  return "<!doctype html>\n<html>\n<head>"
    + cspMeta(interactive)
    + '<meta charset="utf-8">'
    + `<meta name="referrer" content="${PAGE_REFERRER_POLICY}">`
    + "<style>html,body{height:100%;margin:0;background:#fff}iframe{display:block;width:100%;height:100%;border:0}</style>"
    + "</head>\n<body>"
    + `<iframe sandbox="${pageSandbox(interactive)}" referrerpolicy="${PAGE_REFERRER_POLICY}" title="${escapeHtml(title)}" srcdoc="${escapeHtml(wrapped)}"></iframe>`
    + "</body>\n</html>\n";
}

/** What the app's own <iframe srcdoc> receives for a page. */
export function frameDocument(html: string, options: { title?: string; linkNote: string; interactive: boolean }): string {
  return pageShell(wrapPage(html, options), options.title ?? "", options.interactive);
}

/** The file "Download .html" saves: the same wrapper with the policy of the page's current setting, as a plain document. */
export function downloadDocument(html: string, title: string, interactive: boolean): string {
  return wrapPage(html, { title, interactive });
}

/** A safe file name from a title: letters, digits, spaces, dots, dashes and underscores; never a path. */
export function downloadName(title: string): string {
  const cleaned = title.normalize("NFKC").replace(/[^\p{L}\p{N} ._-]+/gu, "-").replace(/\s+/g, " ").replace(/^[\s.-]+|[\s.-]+$/g, "").slice(0, 80).trim();
  return `${cleaned || "page"}.html`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  return `${kb >= 100 ? Math.round(kb) : Math.round(kb * 10) / 10} KB`;
}

export type PageLayout = "beside" | "swap" | "full";

/** Where an open page goes: beside the chat on a wide screen, in the conversation's place on a medium one, full screen on a phone. */
export function pageLayout(width: number): PageLayout {
  return width > 1100 ? "beside" : width > 720 ? "swap" : "full";
}

export type PageSummary = { id: number; agent_id: number; title: string; version: number; interactive: boolean; size_bytes: number; created_at: string; updated_at: string };
export type PageContent = PageSummary & { shown_version: number; html: string; created_by: string };
export type PageVersion = { version: number; size_bytes: number; created_by: string; restored_from: number | null; created_at: string };

function summary(row: unknown): PageSummary | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  if (typeof r.id !== "number" || typeof r.agent_id !== "number" || typeof r.title !== "string" || typeof r.version !== "number") return null;
  // Anything but a plain `true` is off: an older server, or an answer of another shape, never turns scripts on.
  return { id: r.id, agent_id: r.agent_id, title: r.title, version: r.version, interactive: r.interactive === true, size_bytes: typeof r.size_bytes === "number" ? r.size_bytes : 0,
    created_at: typeof r.created_at === "string" ? r.created_at : "", updated_at: typeof r.updated_at === "string" ? r.updated_at : "" };
}

/** What the server said, whatever shape it came in: anything unexpected is no page. */
export function parsePages(body: unknown): PageSummary[] {
  return Array.isArray(body) ? body.map(summary).filter((row): row is PageSummary => row !== null) : [];
}

export function parsePage(body: unknown): PageContent | null {
  const base = summary(body);
  const r = body as Record<string, unknown> | null;
  if (!base || !r || typeof r.html !== "string") return null;
  return { ...base, html: r.html, shown_version: typeof r.shown_version === "number" ? r.shown_version : base.version,
    created_by: r.created_by === "owner" ? "owner" : "bot" };
}

export function parseVersions(body: unknown): PageVersion[] {
  const rows = body && typeof body === "object" ? (body as { versions?: unknown }).versions : null;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(row => {
    const r = row as Record<string, unknown> | null;
    if (!r || typeof r.version !== "number") return [];
    return [{ version: r.version, size_bytes: typeof r.size_bytes === "number" ? r.size_bytes : 0, created_by: r.created_by === "owner" ? "owner" : "bot",
      restored_from: typeof r.restored_from === "number" ? r.restored_from : null, created_at: typeof r.created_at === "string" ? r.created_at : "" }];
  });
}

export const PAGE_TOOL_PREFIX = "mcp__pages__";

/** The catalog key for what a page tool's approval card says the bot wants to do. */
export function pageActionKey(tool: string): string | null {
  if (tool === `${PAGE_TOOL_PREFIX}page_create`) return "pages.action.create";
  if (tool === `${PAGE_TOOL_PREFIX}page_update`) return "pages.action.update";
  return null;
}
