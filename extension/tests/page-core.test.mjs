// The rules of the handed tab, tested over plain objects that look like elements.
import assert from "node:assert/strict";
import { test } from "node:test";
import "../lib/page-core.js";

const core = globalThis.ChiefTabCore;

function element(tagName, attributes = {}, more = {}) {
  return {
    tagName: tagName.toUpperCase(),
    type: attributes.type,
    isContentEditable: false,
    disabled: false,
    value: "",
    getAttribute: (name) => (Object.hasOwn(attributes, name) ? attributes[name] : null),
    ...more,
  };
}
const input = (attributes = {}, more = {}) => element("input", attributes, more);

test("password, one-time-code and card fields are sensitive by type and autocomplete", () => {
  for (const attributes of [
    { type: "password" }, { type: "PASSWORD" }, { autocomplete: "one-time-code" }, { autocomplete: "current-password" },
    { autocomplete: "new-password" }, { autocomplete: "cc-number" }, { autocomplete: "cc-csc" }, { autocomplete: "cc-exp" },
    { autocomplete: "cc-name" }, { autocomplete: "section-pay billing cc-exp-month" }, { type: "text", autocomplete: "CC-NUMBER" },
  ]) assert.equal(core.isSensitiveField(input(attributes)), true, JSON.stringify(attributes));
  // A hidden-by-script password field shown as text keeps its autocomplete hint.
  assert.equal(core.isSensitiveField(input({ type: "text", autocomplete: "current-password" })), true);
});

test("fields named for a card number, CVV, security code, OTP or password are sensitive", () => {
  for (const attributes of [
    { name: "cardNumber" }, { name: "card_number" }, { id: "cc-number" }, { id: "ccnum" }, { name: "cvv" }, { name: "cvc2" },
    { "aria-label": "Security code" }, { placeholder: "Card number" }, { name: "otp" }, { id: "one_time_code" },
    { "aria-label": "Verification code" }, { name: "user[password]" }, { placeholder: "Passcode" }, { id: "credit-card" },
    { name: "payment.cardnumber" }, { "aria-label": "IBAN" },
  ]) assert.equal(core.isSensitiveField(input({ type: "text", ...attributes })), true, JSON.stringify(attributes));
  assert.equal(core.isSensitiveField(input({ type: "text", name: "f1" }), "Card number"), true, "its label says so");
  assert.equal(core.isSensitiveField(element("textarea", { name: "notes" }), "CVV"), true);
});

test("ordinary fields and controls are not sensitive", () => {
  for (const attributes of [
    { type: "text", name: "q", placeholder: "Search" }, { type: "email", name: "email", autocomplete: "email" },
    { name: "postcode" }, { name: "discount_code" }, { name: "first_name", autocomplete: "given-name" }, { name: "company" },
    { name: "accessibility" }, { name: "cardigan_size" }, { type: "tel", autocomplete: "tel" }, { name: "message" },
  ]) assert.equal(core.isSensitiveField(input(attributes)), false, JSON.stringify(attributes));
  // A button that mentions a password is still a button: it holds no secret (a visible password field stops it anyway).
  assert.equal(core.isSensitiveField(element("button", { "aria-label": "Show password" })), false);
  assert.equal(core.isSensitiveField(null), false);
});

test("the value of a sensitive field is never shown; other values are clipped to one line", () => {
  assert.equal(core.shownValue(input({ type: "password" }, { value: "hunter2" })), "");
  assert.equal(core.shownValue(input({ type: "text", autocomplete: "cc-number" }, { value: "4111 1111 1111 1111" })), "");
  assert.equal(core.shownValue(input({ type: "text", name: "x" }, { value: "123" }), "Security code"), "");
  assert.equal(core.shownValue(input({ type: "text", name: "q" }, { value: "  warm\n socks  " })), "warm socks");
  assert.equal(core.shownValue(input({ type: "text", name: "q" }, { value: "x".repeat(500) })).length, core.VALUE_MAX);
  assert.equal(core.shownValue(element("button", {}, { value: "Save" })), "", "a button has no field value");
});

test("page text has the values of sensitive fields cut out", () => {
  const text = "Welcome back. Your password is hunter2. Card 4111111111111111 on file. hunter2 again.";
  const scrubbed = core.scrubText(text, ["hunter2", "4111111111111111", "", "ab"]);
  assert.equal(scrubbed, "Welcome back. Your password is [hidden]. Card [hidden] on file. [hidden] again.");
  assert.equal(core.scrubText("nothing to hide", []), "nothing to hide");
  assert.equal(core.scrubText(null, ["x"]), "");
});

test("reading is bounded like browser_read and pages by offset", () => {
  const text = "a".repeat(core.READ_CHARS) + "b".repeat(50);
  assert.deepEqual(Object.keys(core.readSlice(text, 0)).sort(), ["offset", "text", "total"]);
  assert.equal(core.readSlice(text, 0).text.length, 20000);
  assert.equal(core.readSlice(text, 20000).text, "b".repeat(50));
  assert.equal(core.readSlice(text, 999999).text, "");
  assert.equal(core.readSlice(text, -5).offset, 0);
  assert.equal(core.readSlice(text, 0).total, 20050);
});

test("a visible password field is detected; a hidden one is not", () => {
  const shown = input({ type: "password" });
  const hidden = input({ type: "password" });
  const visible = (field) => field === shown;
  assert.equal(core.passwordVisible([hidden, shown], visible), true);
  assert.equal(core.passwordVisible([hidden], visible), false);
  assert.equal(core.passwordVisible([], visible), false);
  assert.equal(core.passwordVisible([input({ type: "text" })], () => true), false);
});

function facts(target, more = {}) {
  const role = core.roleOf(target);
  return { passwordVisible: false, element: target, connected: true, visible: true, label: "", mark: core.mark(role, "Search", core.inputType(target)), ...more };
}

test("every input is refused while a password field is visible, before anything else is looked at", () => {
  const field = input({ type: "text", name: "q" });
  const args = { ref: "aaaaaaaa", mark: core.mark("textbox", "Search", "text"), text: "socks", key: "Enter" };
  for (const operation of core.INPUT_OPERATIONS) {
    assert.equal(core.inputRefusal(operation, args, facts(field, { passwordVisible: true })), "password_visible", operation);
    // Even with nothing else wrong, and even with everything else wrong.
    assert.equal(core.inputRefusal(operation, args, { passwordVisible: true, element: null, connected: false, visible: false, label: "", mark: "" }), "password_visible");
    assert.equal(core.inputRefusal(operation, args, facts(field)), null, operation);
  }
});

test("an approved input is refused when the element is gone, changed, hidden, disabled, sensitive or not a field", () => {
  const field = input({ type: "text", name: "q" });
  const args = { ref: "aaaaaaaa", mark: core.mark("textbox", "Search", "text"), text: "socks" };
  assert.equal(core.inputRefusal("fill", args, facts(null)), "stale");
  assert.equal(core.inputRefusal("fill", args, facts(field, { connected: false })), "stale");
  assert.equal(core.inputRefusal("fill", args, facts(field, { mark: core.mark("textbox", "Delete my account", "text") })), "changed");
  assert.equal(core.inputRefusal("fill", args, facts(field, { visible: false })), "hidden");
  assert.equal(core.inputRefusal("fill", args, facts(input({ type: "text" }, { disabled: true }))), "disabled");
  assert.equal(core.inputRefusal("click", args, facts(element("button", { "aria-disabled": "true" }), { mark: args.mark })), "disabled");

  const card = input({ type: "text", autocomplete: "cc-number" });
  const password = input({ type: "password" });
  for (const operation of ["fill", "type", "press"]) {
    assert.equal(core.inputRefusal(operation, args, facts(card, { mark: args.mark })), "sensitive", operation);
    assert.equal(core.inputRefusal(operation, args, facts(password, { mark: args.mark })), "sensitive", operation);
    assert.equal(core.inputRefusal(operation, args, facts(field, { label: "One-time code" })), "sensitive", operation);
  }
  const button = element("button");
  assert.equal(core.inputRefusal("fill", args, facts(button, { mark: args.mark })), "not_editable");
  assert.equal(core.inputRefusal("type", args, facts(input({ type: "checkbox" }), { mark: args.mark })), "not_editable");
  assert.equal(core.inputRefusal("type", args, facts(input({ type: "file" }), { mark: args.mark })), "not_editable");
  assert.equal(core.inputRefusal("click", args, facts(button, { mark: args.mark })), null);
});

test("the fingerprint changes when the role, name or type of an element changes", () => {
  const base = core.mark("button", "Save", "");
  assert.match(base, /^[0-9a-f]{8}$/);
  assert.equal(core.mark("button", "Save", ""), base);
  assert.notEqual(core.mark("button", "Delete account", ""), base);
  assert.notEqual(core.mark("link", "Save", ""), base);
  assert.notEqual(core.mark("button", "Save", "submit"), base);
  assert.notEqual(core.mark("buttonS", "ave", ""), base, "the parts cannot be shifted into each other");
});

function fakeRandom() {
  let next = 0;
  return (count) => Uint8Array.from({ length: count }, () => (next = (next * 73 + 41) % 251));
}

test("refs are short random names bound to live elements and are dropped when invalidated", () => {
  const store = core.createRefStore(fakeRandom());
  const first = element("button");
  const second = element("a");
  const a = store.assign(first);
  const b = store.assign(second);
  assert.match(a, /^[a-z0-9]{8}$/);
  assert.notEqual(a, b);
  assert.equal(store.get(a), first);
  assert.equal(store.get(b), second);
  assert.equal(store.size, 2);
  assert.equal(store.get("zzzzzzzz"), null);
  for (const bad of [null, undefined, 5, "", "A".repeat(8), "../../etc", "constructor", "__proto__", "aaaaaaa"]) assert.equal(store.get(bad), null);
  // Navigation loads a new document with a new, empty store; an input action invalidates in place.
  store.invalidate();
  assert.equal(store.get(a), null);
  assert.equal(store.get(b), null);
  assert.equal(store.size, 0);
  assert.equal(core.createRefStore(fakeRandom()).get(a), null, "a new page knows no old ref");
});

test("refs from real randomness do not repeat", () => {
  const store = core.createRefStore((count) => crypto.getRandomValues(new Uint8Array(count)));
  const seen = new Set(Array.from({ length: 400 }, () => store.assign({})));
  assert.equal(seen.size, 400);
});

test("only the six fixed operations with valid arguments are accepted", () => {
  const mark = "0000000a";
  assert.deepEqual(core.validateCommand({ operation: "snapshot", arguments: {} }), { operation: "snapshot", arguments: {} });
  assert.deepEqual(core.validateCommand({ operation: "read", arguments: {} }), { operation: "read", arguments: { offset: 0 } });
  assert.deepEqual(core.validateCommand({ operation: "read", arguments: { offset: 20000 } }).arguments, { offset: 20000 });
  assert.deepEqual(core.validateCommand({ operation: "click", arguments: { ref: "abcdefgh", mark } }).arguments, { ref: "abcdefgh", mark });
  assert.deepEqual(core.validateCommand({ operation: "fill", arguments: { ref: "abcdefgh", mark, text: "" } }).arguments.text, "");
  assert.deepEqual(core.validateCommand({ operation: "type", arguments: { ref: "abcdefgh", mark, text: "hi" } }).arguments.text, "hi");
  for (const key of core.KEYS) assert.equal(core.validateCommand({ operation: "press", arguments: { ref: "abcdefgh", mark, key } }).arguments.key, key);
  // Extra fields on the command itself (id, origin) are dropped, never passed on.
  assert.deepEqual(Object.keys(core.validateCommand({ id: "x", origin: "y", operation: "snapshot", arguments: {}, script: "alert(1)" })), ["operation", "arguments"]);
});

test("everything else is refused: script, selectors, URLs, shortcuts, wrong types and oversized text", () => {
  const mark = "0000000a";
  const ref = "abcdefgh";
  for (const command of [
    null, undefined, "snapshot", [], {}, { operation: "snapshot" }, { operation: "snapshot", arguments: [] },
    { operation: "eval", arguments: { code: "alert(1)" } }, { operation: "evaluate", arguments: {} },
    { operation: "navigate", arguments: { url: "https://evil.example" } }, { operation: "open", arguments: {} },
    { operation: "constructor", arguments: {} }, { operation: "__proto__", arguments: {} },
    { operation: "snapshot", arguments: { script: "x" } }, { operation: "read", arguments: { offset: -1 } },
    { operation: "read", arguments: { offset: "0" } }, { operation: "read", arguments: { offset: 1.5 } },
    { operation: "read", arguments: { offset: 10000001 } }, { operation: "click", arguments: {} },
    { operation: "click", arguments: { ref } }, { operation: "click", arguments: { ref, mark: "nope" } },
    { operation: "click", arguments: { ref: "#buy", mark } }, { operation: "click", arguments: { ref, mark, selector: "body" } },
    { operation: "click", arguments: { ref: 7, mark } }, { operation: "fill", arguments: { ref, mark } },
    { operation: "fill", arguments: { ref, mark, text: 5 } }, { operation: "fill", arguments: { ref, mark, text: "x".repeat(10001) } },
    { operation: "fill", arguments: { ref, mark, text: "a\u0000b" } }, { operation: "type", arguments: { ref, mark, text: "" } },
    { operation: "press", arguments: { ref, mark } }, { operation: "press", arguments: { ref, mark, key: "Control+W" } },
    { operation: "press", arguments: { ref, mark, key: "F12" } }, { operation: "press", arguments: { ref, mark, key: "a" } },
    { operation: "press", arguments: { ref, mark, key: "Enter", ctrlKey: true } }, { operation: "press", arguments: { ref, mark, key: ["Enter"] } },
  ]) assert.equal(core.validateCommand(command), null, JSON.stringify(command));
});

test("roles come from the element; CAPTCHA frames and block-page titles are recognised", () => {
  assert.equal(core.roleOf(element("a")), "link");
  assert.equal(core.roleOf(element("button")), "button");
  assert.equal(core.roleOf(input({ type: "submit" })), "button");
  assert.equal(core.roleOf(input({ type: "checkbox" })), "checkbox");
  assert.equal(core.roleOf(input({ type: "email" })), "textbox");
  assert.equal(core.roleOf(element("select")), "combobox");
  assert.equal(core.roleOf(element("div", { role: "Switch" })), "switch");
  assert.equal(core.roleOf(element("div", {}, { isContentEditable: true })), "textbox");
  assert.equal(core.challengeFrame("https://www.google.com/recaptcha/api2/anchor?k=1"), true);
  assert.equal(core.challengeFrame("https://www.google.com/recaptcha/api2/anchor?size=invisible"), false);
  assert.equal(core.challengeFrame("https://challenges.cloudflare.com/turnstile/x"), true);
  assert.equal(core.challengeFrame("https://shop.example/frame"), false);
  assert.equal(core.challengeTitle("Just a moment..."), true);
  assert.equal(core.challengeTitle("Shop"), false);
});

test("names are one line and clipped", () => {
  assert.equal(core.oneLine("  Buy \n\t now  ", 120), "Buy now");
  assert.equal(core.oneLine("x".repeat(300), core.NAME_MAX).length, core.NAME_MAX);
  assert.equal(core.oneLine(null, 10), "");
});
