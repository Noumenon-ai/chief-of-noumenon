// The old-browser notice: revealed only when the stylesheet cannot work, in the right language.
import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { BROWSER_NOTICE_ID, BROWSER_NOTICE_STYLE, BROWSER_SUPPORT_SCRIPT, browserSupported, noticeLanguage } from "./browser-support.ts";

// The notice as app/layout.tsx renders it: hidden, English shown, Hebrew hidden.
function notice() {
  const span = (lang, display) => ({ lang, style: { display }, getAttribute: name => (name === "lang" ? lang : null) });
  const spans = [span("en", ""), span("he", "none")];
  return { id: BROWSER_NOTICE_ID, style: { display: BROWSER_NOTICE_STYLE.display }, spans, getElementsByTagName: () => spans };
}

function run({ layers, colorMix, saved = null, browser = "en-US", parsed = true, storageThrows = false }) {
  const node = notice();
  const listeners = {};
  let present = parsed;
  const document = { getElementById: id => (present && id === BROWSER_NOTICE_ID ? node : null), addEventListener: (name, fn) => { listeners[name] = fn; } };
  const window = { CSS: { supports: () => colorMix }, addEventListener: (name, fn) => { listeners[name] = fn; } };
  const context = { document, window, navigator: { language: browser }, CSS: window.CSS,
    localStorage: { getItem() { if (storageThrows) throw new Error("blocked"); return saved; } } };
  if (layers) context.CSSLayerBlockRule = function () {};
  vm.runInNewContext(BROWSER_SUPPORT_SCRIPT, context);
  return { node, listeners, arrive() { present = true; } };
}
const shown = node => ({ notice: node.style.display, en: node.spans[0].style.display, he: node.spans[1].style.display });

test("a current browser leaves the notice hidden and registers nothing", () => {
  const { node, listeners } = run({ layers: true, colorMix: true });
  assert.equal(node.style.display, "none");
  assert.deepEqual(Object.keys(listeners), []);
  assert.equal(browserSupported({ layers: true, colorMix: true }), true);
});

for (const probe of [{ layers: false, colorMix: true }, { layers: true, colorMix: false }, { layers: false, colorMix: false }]) {
  test(`an old browser is told: ${JSON.stringify(probe)}`, () => {
    assert.equal(browserSupported(probe), false);
    assert.deepEqual(shown(run(probe).node), { notice: "block", en: "block", he: "none" });
  });
}

test("Hebrew when the saved or the browser language is Hebrew, and the script agrees with the function", () => {
  for (const [saved, browser] of [["he", "en-US"], [null, "he-IL"], [null, "iw"], ["en", "he-IL"], [null, "en-GB"], ["fr", "he"], [null, ""]]) {
    const hebrew = noticeLanguage(saved, browser) === "he";
    assert.deepEqual(shown(run({ layers: false, colorMix: false, saved, browser }).node),
      { notice: "block", en: hebrew ? "none" : "block", he: hebrew ? "block" : "none" }, `${saved} / ${browser}`);
  }
});

test("blocked storage is handled, and a head script waits for the page to arrive", () => {
  assert.equal(run({ layers: false, colorMix: false, storageThrows: true }).node.style.display, "block");
  const early = run({ layers: false, colorMix: false, parsed: false });
  assert.equal(early.node.style.display, "none");
  early.arrive();
  early.listeners.DOMContentLoaded();
  assert.equal(early.node.style.display, "block");
  // Revealing again after the app has started changes nothing.
  early.listeners.load();
  assert.deepEqual(shown(early.node), { notice: "block", en: "block", he: "none" });
});

test("the script only reveals: plain ES5, creates no elements and writes no markup", () => {
  assert.doesNotMatch(BROWSER_SUPPORT_SCRIPT, /=>|\bconst\b|\blet\b|`/);
  assert.doesNotMatch(BROWSER_SUPPORT_SCRIPT, /innerHTML|createElement|insertBefore|appendChild/);
});

test("the notice starts hidden and is styled without the stylesheet", () => {
  assert.equal(BROWSER_NOTICE_STYLE.display, "none");
  assert.equal(BROWSER_NOTICE_STYLE.background, "#fef3c7");
  assert.equal(BROWSER_NOTICE_STYLE.color, "#1b1740");
});
