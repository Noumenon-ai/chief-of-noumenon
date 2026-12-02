// The old-browser notice: shown only when the stylesheet cannot work, in the right language.
import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { BROWSER_NOTICE_ID, BROWSER_NOTICE_TEXT, BROWSER_SUPPORT_SCRIPT, browserSupported, noticeLanguage } from "./browser-support.ts";

function run({ layers, colorMix, saved = null, browser = "en-US", body = true, storageThrows = false }) {
  const nodes = [];
  const bodyNode = { firstChild: null, insertBefore(node) { nodes.push(node); } };
  const listeners = {};
  const document = {
    body: body ? bodyNode : null,
    getElementById: id => nodes.find(node => node.id === id) ?? null,
    createElement: () => ({ attrs: {}, style: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); } }),
    createTextNode: text => ({ text }),
    addEventListener: (name, fn) => { listeners[name] = fn; },
  };
  const context = { document, navigator: { language: browser }, window: { CSS: { supports: () => colorMix } }, CSS: { supports: () => colorMix },
    localStorage: { getItem() { if (storageThrows) throw new Error("blocked"); return saved; } } };
  if (layers) context.CSSLayerBlockRule = function () {};
  vm.runInNewContext(BROWSER_SUPPORT_SCRIPT, context);
  return { nodes, listeners, document, bodyNode };
}

test("a current browser gets no notice", () => {
  assert.equal(run({ layers: true, colorMix: true }).nodes.length, 0);
  assert.equal(browserSupported({ layers: true, colorMix: true }), true);
});

for (const probe of [{ layers: false, colorMix: true }, { layers: true, colorMix: false }, { layers: false, colorMix: false }]) {
  test(`an old browser is told once, in plain words: ${JSON.stringify(probe)}`, () => {
    assert.equal(browserSupported(probe), false);
    const { nodes } = run(probe);
    assert.equal(nodes.length, 1);
    const [notice] = nodes;
    assert.equal(notice.id, BROWSER_NOTICE_ID);
    assert.equal(notice.attrs.role, "alert");
    assert.equal(notice.children[0].text, BROWSER_NOTICE_TEXT.en);
    assert.match(notice.style.cssText, /background:#fef3c7;color:#1b1740/);
  });
}

test("Hebrew when the saved or the browser language is Hebrew, and the script agrees with the function", () => {
  for (const [saved, browser] of [["he", "en-US"], [null, "he-IL"], [null, "iw"], ["en", "he-IL"], [null, "en-GB"], ["fr", "he"], [null, ""]]) {
    const { nodes } = run({ layers: false, colorMix: false, saved, browser });
    const language = noticeLanguage(saved, browser);
    assert.equal(nodes[0].children[0].text, BROWSER_NOTICE_TEXT[language], `${saved} / ${browser}`);
    assert.equal(nodes[0].attrs.dir, language === "he" ? "rtl" : "ltr");
  }
});

test("blocked storage and a page that has not built its body yet are both handled", () => {
  assert.equal(run({ layers: false, colorMix: false, storageThrows: true }).nodes.length, 1);
  const early = run({ layers: false, colorMix: false, body: false });
  assert.equal(early.nodes.length, 0);
  early.document.body = early.bodyNode;
  early.listeners.DOMContentLoaded();
  early.listeners.DOMContentLoaded();
  assert.equal(early.nodes.length, 1);
});

test("the script is plain ES5 and carries no markup from outside", () => {
  assert.doesNotMatch(BROWSER_SUPPORT_SCRIPT, /=>|\bconst\b|\blet\b|`/);
  assert.doesNotMatch(BROWSER_SUPPORT_SCRIPT, /innerHTML/);
});
