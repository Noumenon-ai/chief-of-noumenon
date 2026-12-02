// The extension's promise is its permission list. These tests fail if the manifest ever asks for
// more than the short list in docs/EXTENSION.md, or if any shipped file could run code from elsewhere.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(path.join(root, "manifest.json"), "utf8"));

function shipped(dir = root) {
  return readdirSync(dir).flatMap((name) => {
    if (name === "tests" || name === "node_modules" || name.startsWith(".")) return [];
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? shipped(full) : [full];
  });
}

const BROAD = /<all_urls>|^\*:\/\/|^(https?|\*):\/\/\*\/|^file:|^ftp:|^chrome:/;

test("it is a Manifest V3 extension with a module service worker and no content scripts of its own", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.background, { service_worker: "background.js", type: "module" });
  assert.equal(manifest.content_scripts, undefined, "the script goes only into the tab the owner hands over");
  assert.equal(manifest.externally_connectable, undefined);
  assert.equal(manifest.web_accessible_resources, undefined);
  assert.equal(manifest.sandbox, undefined);
  assert.equal(manifest.devtools_page, undefined);
  assert.equal(manifest.chrome_url_overrides, undefined);
  assert.equal(manifest.declarative_net_request, undefined);
  assert.equal(manifest.key, undefined);
  assert.equal(manifest.update_url, undefined);
});

test("permissions are exactly activeTab, scripting, storage and alarms", () => {
  assert.deepEqual([...manifest.permissions].sort(), ["activeTab", "alarms", "scripting", "storage"]);
  assert.equal(manifest.optional_permissions, undefined);
  for (const forbidden of ["tabs", "cookies", "webRequest", "webRequestBlocking", "declarativeNetRequest", "debugger", "history",
    "bookmarks", "downloads", "nativeMessaging", "proxy", "management", "clipboardRead", "clipboardWrite", "webNavigation",
    "tabCapture", "desktopCapture", "browsingData", "identity", "<all_urls>"]) {
    assert.equal(manifest.permissions.includes(forbidden), false, forbidden);
  }
  assert.equal(JSON.stringify(manifest).includes("<all_urls>"), false);
});

test("the only host it may reach without asking is the default Chief address", () => {
  assert.deepEqual(manifest.host_permissions, ["http://127.0.0.1:8310/*"]);
  for (const pattern of manifest.host_permissions) assert.equal(BROAD.test(pattern), false, pattern);
});

test("optional hosts cover only another Chief address, granted one address at a time when pairing", () => {
  assert.deepEqual([...manifest.optional_host_permissions].sort(), ["http://127.0.0.1/*", "http://localhost/*", "https://*/*"]);
  for (const pattern of manifest.optional_host_permissions) {
    assert.equal(/<all_urls>|^\*:|^http:\/\/\*|^file:|^ftp:/.test(pattern), false, pattern);
  }
  // Plain http is offered for this computer only.
  for (const pattern of manifest.optional_host_permissions.filter((p) => p.startsWith("http://"))) {
    assert.match(pattern, /^http:\/\/(127\.0\.0\.1|localhost)\/\*$/);
  }
  // The popup requests exactly the paired address, never the whole optional pattern.
  const popup = readFileSync(path.join(root, "popup.js"), "utf8");
  assert.match(popup, /chrome\.permissions\.request\(\{ origins \}\)/);
  assert.match(popup, /const origins = \[permissionPattern\(server\)\];/);
});

test("extension pages can run only their own scripts", () => {
  const policy = manifest.content_security_policy.extension_pages;
  assert.match(policy, /script-src 'self'(;|$)/);
  assert.match(policy, /object-src 'none'/);
  for (const loose of ["unsafe-eval", "unsafe-inline", "wasm-unsafe-eval", "http:", "https:", "*", "blob:", "data:"]) {
    assert.equal(policy.includes(loose), false, loose);
  }
});

test("no shipped file loads or runs code from anywhere else", () => {
  const files = shipped();
  assert.ok(files.some((file) => file.endsWith("background.js")) && files.some((file) => file.endsWith("content.js")));
  for (const file of files.filter((name) => /\.(js|html)$/.test(name))) {
    const text = readFileSync(file, "utf8");
    const name = path.relative(root, file);
    for (const [what, pattern] of [
      ["eval", /\beval\s*\(/], ["new Function", /\bnew\s+Function\b/], ["string timers", /set(Timeout|Interval)\s*\(\s*["'`]/],
      ["importScripts", /\bimportScripts\b/], ["remote script tag", /<script[^>]+src=["'](https?:)?\/\//i],
      ["remote import", /\bimport\s*(\(|[^;]*from)\s*["'](https?:)?\/\//], ["inline script", /<script(?![^>]*\bsrc=)[^>]*>/i],
      ["inline handler", /\son[a-z]+\s*=\s*["']/i], ["remote stylesheet", /<link[^>]+href=["'](https?:)?\/\//i],
      ["document.write", /document\.write\s*\(/], ["innerHTML", /\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML/],
      ["script injection by function or code", /executeScript\s*\(\s*\{[^}]*\b(func|code|world)\b/],
      ["userScripts", /chrome\.userScripts/], ["debugger", /chrome\.debugger/], ["cookies", /chrome\.cookies|document\.cookie/],
      ["webRequest", /chrome\.webRequest/], ["navigation of the tab", /chrome\.tabs\.(update|create|remove|captureVisibleTab)/],
    ]) assert.equal(pattern.test(text), false, `${name}: ${what}`);
  }
});

test("the content script goes only into the handed tab's main frame, from the extension's own files", () => {
  const background = readFileSync(path.join(root, "background.js"), "utf8");
  const calls = background.match(/executeScript\(\{[^)]*\}\)/g) || [];
  assert.ok(calls.length >= 1);
  for (const call of calls) {
    assert.match(call, /files: CONTENT_FILES/);
    assert.equal(/allFrames|frameIds|func:|world:/.test(call), false, call);
  }
  assert.match(background, /const CONTENT_FILES = \["lib\/page-core\.js", "content\.js"\];/);
});

test("every locale has every message and the manifest's own messages exist", () => {
  const english = JSON.parse(readFileSync(path.join(root, "_locales/en/messages.json"), "utf8"));
  const hebrew = JSON.parse(readFileSync(path.join(root, "_locales/he/messages.json"), "utf8"));
  assert.deepEqual(Object.keys(hebrew).sort(), Object.keys(english).sort());
  assert.equal(manifest.default_locale, "en");
  for (const key of ["extensionName", "extensionDescription", "actionTitle"]) assert.ok(english[key].message && hebrew[key].message);
  const used = [...readFileSync(path.join(root, "popup.html"), "utf8").matchAll(/data-i18n="(\w+)"/g)].map((m) => m[1])
    .concat([...readFileSync(path.join(root, "popup.js"), "utf8").matchAll(/\bt\("(\w+)"/g)].map((m) => m[1]))
    .concat([...readFileSync(path.join(root, "lib/protocol.js"), "utf8").matchAll(/: "(error\w+|notWebPage)"/g)].map((m) => m[1]));
  for (const key of used) assert.ok(english[key], key);
  for (const [key, value] of Object.entries({ ...english, ...hebrew })) assert.ok(value.message.trim(), key);
});

test("the icons the manifest names are shipped", () => {
  for (const file of [...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon), manifest.action.default_popup,
    manifest.background.service_worker]) {
    assert.ok(statSync(path.join(root, file)).size > 0, file);
  }
});
