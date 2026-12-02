import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_SERVER, acceptCommand, backoffSeconds, cleanPairingCode, errorKey, leftSite, normalizeServer, originOf,
  permissionPattern, popupView, registration, resultBody, storedHandoff,
} from "../lib/protocol.js";

const ID = "0123456789abcdef0123456789abcdef";
const HANDOFF = { id: ID, tabId: 7, origin: "https://shop.example", agentName: "Shopper", title: "Shop" };

test("the Chief address is this computer over http, or anything over https, and nothing else", () => {
  assert.equal(normalizeServer(DEFAULT_SERVER), "http://127.0.0.1:8310");
  assert.equal(normalizeServer(" http://localhost:8310/ "), "http://localhost:8310");
  assert.equal(normalizeServer("http://[::1]:8310"), "http://[::1]:8310");
  assert.equal(normalizeServer("https://chief.example.com"), "https://chief.example.com");
  assert.equal(normalizeServer("https://Chief.Example.com:8443/"), "https://chief.example.com:8443");
  for (const bad of ["", "chief", "http://chief.example.com", "http://192.168.1.5:8310", "ftp://127.0.0.1", "file:///etc/passwd",
    "javascript:alert(1)", "https://user:pw@chief.example.com", "https://chief.example.com/app", "https://chief.example.com/?x=1",
    "https://chief.example.com/#x", "chrome://extensions", "http://127.0.0.1.evil.example", null, undefined]) {
    assert.equal(normalizeServer(bad), null, String(bad));
  }
});

test("pairing asks for a host permission for exactly the Chief address", () => {
  assert.equal(permissionPattern("https://chief.example.com"), "https://chief.example.com/*");
  assert.equal(permissionPattern("http://127.0.0.1:9000"), "http://127.0.0.1:9000/*");
  assert.equal(permissionPattern("http://evil.example"), null);
  assert.equal(permissionPattern("https://*/"), null);
});

test("a site is the scheme, host and port of an ordinary web page", () => {
  assert.equal(originOf("https://shop.example/cart?item=1#top"), "https://shop.example");
  assert.equal(originOf("http://127.0.0.1:8080/x"), "http://127.0.0.1:8080");
  for (const bad of [undefined, null, "", "about:blank", "chrome://settings", "chrome-extension://abc/popup.html", "file:///home/x",
    "view-source:https://shop.example", "javascript:alert(1)", "data:text/html,hi", "https://user:pw@shop.example/", "not a url"]) {
    assert.equal(originOf(bad), null, String(bad));
  }
});

test("the hand-off is over when the tab is on another site, or its address can no longer be read", () => {
  const handed = "https://shop.example";
  assert.equal(leftSite(handed, "https://shop.example/checkout?step=2"), false);
  assert.equal(leftSite(handed, "https://shop.example/"), false);
  for (const elsewhere of ["https://evil.example/", "http://shop.example/", "https://shop.example:8443/", "https://www.shop.example/",
    "https://shop.example.evil.example/", "about:blank", "chrome://newtab", undefined, "", null]) {
    assert.equal(leftSite(handed, elsewhere), true, String(elsewhere));
  }
});

test("registration sends the tab id, title and site, never the path or query", () => {
  const tab = { id: 7, title: "Cart", url: "https://shop.example/cart?session=SECRET&token=abc#frag" };
  const body = registration(tab, 3);
  assert.deepEqual(body, { agent_id: 3, tab_id: 7, title: "Cart", origin: "https://shop.example" });
  assert.equal(JSON.stringify(body).includes("SECRET"), false);
  assert.equal(registration({ ...tab, title: "t".repeat(500) }, 3).title.length, 200);
  for (const [badTab, agent] of [[{ id: 7, url: "chrome://settings" }, 3], [{ id: 7 }, 3], [{ id: -1, url: tab.url }, 3],
    [{ id: 7.5, url: tab.url }, 3], [tab, 0], [tab, "3"], [null, 3]]) {
    assert.equal(registration(badTab, agent), null);
  }
});

test("a command is accepted only for this hand-off's site and only with a known operation", () => {
  const good = { id: ID, operation: "click", arguments: { ref: "abcdefgh", mark: "0000000a" }, origin: HANDOFF.origin };
  assert.deepEqual(acceptCommand(good, HANDOFF), good);
  for (const bad of [null, "click", { ...good, id: "nope" }, { ...good, operation: "eval" }, { ...good, operation: "navigate" },
    { ...good, origin: "https://evil.example" }, { ...good, origin: undefined }, { ...good, arguments: null },
    { ...good, arguments: [] }, { ...good, arguments: "x" }]) {
    assert.equal(acceptCommand(bad, HANDOFF), null, JSON.stringify(bad));
  }
  assert.equal(acceptCommand(good, null), null);
  // Nothing beyond the four known fields is carried on.
  assert.deepEqual(Object.keys(acceptCommand({ ...good, code: "alert(1)" }, HANDOFF)).sort(), ["arguments", "id", "operation", "origin"]);
});

test("only a well-formed stored hand-off is used", () => {
  assert.deepEqual(storedHandoff(HANDOFF), HANDOFF);
  for (const bad of [null, {}, { ...HANDOFF, id: "x" }, { ...HANDOFF, tabId: "7" }, { ...HANDOFF, origin: "https://shop.example/path" },
    { ...HANDOFF, origin: "chrome://x" }]) {
    assert.equal(storedHandoff(bad), null);
  }
});

test("an answer carries the site Chrome reports and a refusal code, never free text from a page", () => {
  assert.deepEqual(resultBody(ID, { ok: true, data: { elements: [] }, origin: "https://page-says.example" }, "https://shop.example"),
    { command_id: ID, ok: true, origin: "https://shop.example", data: { elements: [] } });
  assert.deepEqual(resultBody(ID, { ok: false, error: "password_visible" }, "https://shop.example"),
    { command_id: ID, ok: false, origin: "https://shop.example", error: "password_visible" });
  assert.equal(resultBody(ID, { ok: false, error: "x".repeat(500) }, "o").error.length, 40);
  assert.equal(resultBody(ID, undefined, undefined).error, "failed");
  assert.equal(resultBody(ID, { ok: "yes" }, "o").ok, false);
});

test("retries back off and stay bounded; pairing codes are cleaned", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 50].map(backoffSeconds), [1, 2, 4, 8, 16, 30, 30, 30]);
  assert.equal(cleanPairingCode(" abcd-efgh "), "ABCDEFGH");
  assert.equal(cleanPairingCode("<script>"), "SCRIPT");
  assert.equal(cleanPairingCode(null), "");
});

test("failures map to fixed words", () => {
  assert.equal(errorKey("pairing_code_invalid"), "errorCode");
  assert.equal(errorKey("pairing_scope_mismatch"), "errorScope");
  assert.equal(errorKey("session_invalid"), "errorSignedOut");
  assert.equal(errorKey("<img src=x onerror=alert(1)>"), "errorGeneric");
  assert.equal(errorKey("constructor"), "errorGeneric");
});

test("the popup shows pairing, this tab handed, or ready to hand over", () => {
  const tab = { id: 7, url: "https://shop.example/cart" };
  assert.deepEqual(popupView({ paired: false }, tab), { view: "pair" });
  assert.deepEqual(popupView(null, tab), { view: "pair" });
  assert.deepEqual(popupView({ paired: true, handoff: HANDOFF }, tab), { view: "handed", handoff: HANDOFF, webPage: true });
  assert.deepEqual(popupView({ paired: true, handoff: HANDOFF }, { id: 8, url: "https://other.example/" }), { view: "ready", other: HANDOFF, webPage: true });
  assert.deepEqual(popupView({ paired: true, handoff: null }, { id: 8, url: "chrome://extensions" }), { view: "ready", other: null, webPage: false });
});
