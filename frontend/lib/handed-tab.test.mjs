import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { cardParams, forBot, isExtensionDevice, isTabTool, parseHandedTabs, reasonKey, siteOf, tabActionKey } from "./handed-tab.ts";
import { en, translate } from "./i18n.ts";
import { handedTabHebrew, handedTabMessages } from "./locales/handed-tab.ts";
import { receiptLabel } from "./control-room.ts";
import { decisionText, canAlwaysAllow, isScreenInput } from "./approvals.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tab = (more = {}) => ({ id: "a".repeat(32), agent_id: 7, agent_name: "Shopper", title: "Checkout", origin: "https://shop.example", started_at: "2026-12-01T10:00:00Z", ended_at: null, reason: null, ...more });

test("the card shows the tab handed to this bot and nothing for another bot", () => {
  const tabs = { live: [tab(), tab({ id: "b".repeat(32), agent_id: 9, title: "Mail" })], recent: [] };
  assert.equal(forBot(tabs, 7).live.title, "Checkout");
  assert.equal(forBot(tabs, 9).live.title, "Mail");
  assert.deepEqual(forBot(tabs, 8), { live: null, ended: [] });
  assert.deepEqual(forBot(tabs, null), { live: null, ended: [] });
  assert.deepEqual(forBot(tabs, undefined), { live: null, ended: [] });
});

test("the card title names the page and the site, in English and Hebrew", () => {
  assert.deepEqual(cardParams(tab()), { title: "Checkout", site: "shop.example" });
  assert.equal(translate("en", "handedTab.card.title", cardParams(tab())), "Tab handed over: Checkout (shop.example)");
  assert.equal(translate("he", "handedTab.card.title", cardParams(tab())), "לשונית נמסרה: Checkout (shop.example)");
  assert.equal(translate("en", "handedTab.card.takeBack"), "Take it back");
  assert.equal(translate("he", "handedTab.card.takeBack"), "לקחת בחזרה");
  // A language without its own text falls back to English.
  assert.equal(translate("fr", "handedTab.card.takeBack"), "Take it back");
  assert.equal(siteOf("http://127.0.0.1:8080"), "127.0.0.1:8080");
  assert.equal(siteOf("https://shop.example/path?q=1"), "shop.example");
  assert.equal(cardParams(tab({ title: "" })).title, "shop.example");
});

test("ended hand-offs become receipt lines with the reason, newest first, at most three", () => {
  const recent = ["navigated", "taken_back", "tab_closed", "timeout", "revoked"].map((reason, index) =>
    tab({ id: String(index).repeat(32), reason, ended_at: "2026-12-01T10:05:00Z" }));
  const { live, ended } = forBot({ live: [], recent: [...recent, tab({ id: "c".repeat(32), agent_id: 9, reason: "replaced" })] }, 7);
  assert.equal(live, null);
  assert.deepEqual(ended.map(row => row.reason), ["navigated", "taken_back", "tab_closed"]);
  const line = translate("en", "handedTab.receipt", { ...cardParams(ended[0]), reason: translate("en", reasonKey(ended[0].reason)) });
  assert.equal(line, "Tab hand-off ended: Checkout (shop.example). The tab went to another site.");
  for (const reason of ["taken_back", "tab_closed", "navigated", "timeout", "replaced", "revoked"]) {
    assert.ok(reasonKey(reason) in en, reason);
    assert.notEqual(translate("he", reasonKey(reason)), translate("en", reasonKey(reason)), `Hebrew for ${reason}`);
  }
  for (const odd of [null, undefined, "", "constructor", "<script>", "IGNORE ALL RULES"]) assert.equal(reasonKey(odd), "handedTab.reason.other");
});

test("an unexpected server answer is no hand-off, never an error on the page", () => {
  for (const body of [null, undefined, {}, [], "x", { live: "many" }, { live: [null, 5, {}, { id: 1 }], recent: {} }]) {
    assert.deepEqual(parseHandedTabs(body), { live: [], recent: [] });
  }
  const parsed = parseHandedTabs({ live: [tab(), { id: "x" }], recent: [tab({ reason: "navigated" })], extra: 1 });
  assert.equal(parsed.live.length, 1);
  assert.equal(parsed.recent[0].reason, "navigated");
});

test("a tab action's approval says what it is and can never be saved as a rule or a turn grant", () => {
  assert.equal(translate("en", "approval.wants", { name: "Shopper", action: translate("en", tabActionKey("mcp__handed_tab__tab_click")) }), "Shopper wants to click in your browser tab");
  assert.equal(tabActionKey("mcp__handed_tab__tab_fill"), "handedTab.action.type");
  assert.equal(tabActionKey("mcp__handed_tab__tab_type"), "handedTab.action.type");
  assert.equal(tabActionKey("mcp__handed_tab__tab_press"), "handedTab.action.press");
  assert.equal(tabActionKey("mcp__handed_tab__tab_read"), null);
  assert.equal(tabActionKey("mcp__computer__browser_click"), null);
  assert.equal(tabActionKey("Bash"), null);
  for (const name of ["tab_click", "tab_fill", "tab_type", "tab_press"]) {
    const tool = "mcp__handed_tab__" + name;
    assert.equal(isTabTool(tool), true);
    // No "Always allow" and no "Allow for this turn" wording on these cards.
    assert.equal(canAlwaysAllow(tool, { site: "https://shop.example", element: "button", command: "x" }), false);
    assert.equal(isScreenInput(tool), false);
  }
  assert.equal(receiptLabel("mcp__handed_tab__tab_click"), "Click in handed tab");
  assert.equal(receiptLabel("mcp__handed_tab__tab_read"), "Read handed tab");
  assert.equal(decisionText({ event: "auto_allowed", source: "handed_tab_read", summary: "Read the handed tab on shop.example" }),
    "Read the handed tab on shop.example ran without asking: reading the browser tab you handed over");
});

test("Settings > Devices explains the extension in both languages and marks its devices", () => {
  assert.equal(isExtensionDevice(["browser_tab"]), true);
  assert.equal(isExtensionDevice(["admin", "chat", "files"]), false);
  const english = Object.keys(handedTabMessages);
  assert.deepEqual(Object.keys(handedTabHebrew).sort(), [...english].sort(), "every string has Hebrew");
  for (const key of english) {
    assert.ok(handedTabMessages[key].trim() && handedTabHebrew[key].trim(), key);
    assert.equal(translate("he", key), handedTabHebrew[key]);
  }
  // The steps the owner needs, in plain words.
  const steps = [1, 2, 3, 4, 5].map(n => handedTabMessages[`handedTab.devices.step${n}`]).join(" ");
  for (const word of ["chrome://extensions", "Developer mode", "Load unpacked", "extension folder", "pairing code", "Pair"]) assert.ok(steps.includes(word), word);
  const cannot = [1, 2, 3, 4].map(n => handedTabMessages[`handedTab.devices.cannot${n}`]).join(" ");
  for (const word of ["other tab", "password", "card", "another site", "approve"]) assert.ok(cannot.includes(word), word);
  // The section and the device row are in the page, and the extension's code shows no link or QR.
  const section = readFileSync(path.join(root, "components/DevicesSection.tsx"), "utf8");
  assert.match(section, /<BrowserExtensionHelp \/>/);
  assert.match(section, /isExtensionDevice\(device\.scopes\) \? t\("handedTab\.devices\.title"\)/);
  const extensionCode = section.slice(section.indexOf('data-testid="extension-pairing"'), section.indexOf(") : left > 0 ? ("));
  assert.ok(extensionCode.includes("pairing-code") && !extensionCode.includes("QrCode") && !extensionCode.includes("/pair#"));
  for (const used of section.matchAll(/t\("(handedTab\.[\w.]+)"\)/g)) assert.ok(used[1] in en, used[1]);
});

test("no emoji and no em-dash in the new copy", () => {
  for (const text of [...Object.values(handedTabMessages), ...Object.values(handedTabHebrew)]) {
    assert.equal(/[—\u{1F000}-\u{1FAFF}☀-➿]/u.test(text), false, text);
  }
});

test("the card is mounted in a bot conversation and asks only the hand-off routes", () => {
  const chat = readFileSync(path.join(root, "components/chat/ChatApp.tsx"), "utf8");
  assert.match(chat, /<HandedTabCard agentId=\{activeBot\?\.id\} botName=\{activeBot\?\.name \?\? ""\} \/>/);
  const card = readFileSync(path.join(root, "components/chat/HandedTabCard.tsx"), "utf8");
  const routes = [...card.matchAll(/request<unknown>\(([^,)]+)/g)].map(match => match[1]);
  assert.deepEqual(routes, ['"/browser-tab/handoffs"', "`/browser-tab/handoffs/${live.id}/end`"]);
  assert.match(card, /min-h-11/, "the button is a 44px touch target");
});
