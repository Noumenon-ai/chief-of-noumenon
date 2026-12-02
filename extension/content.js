// Runs only in the one tab the owner handed over, injected by background.js after the owner
// clicked "Hand this tab to ..." (never declared in the manifest, never on any other page).
// It answers six fixed operations and nothing else: there is no eval, no script argument,
// no selector and no URL. The rules themselves are in lib/page-core.js.
(function () {
  "use strict";
  if (globalThis.__chiefTabContent) return;
  globalThis.__chiefTabContent = true;

  const core = globalThis.ChiefTabCore;
  const refs = core.createRefStore((count) => crypto.getRandomValues(new Uint8Array(count)));
  const CANDIDATES = [
    "a[href]", "button", "input:not([type=hidden])", "select", "textarea", "summary",
    "[role=button]", "[role=link]", "[role=checkbox]", "[role=radio]", "[role=tab]", "[role=menuitem]",
    "[role=option]", "[role=switch]", "[role=textbox]", "[role=combobox]", "[contenteditable=''],[contenteditable=true]",
  ].join(",");

  function visible(element) {
    if (!element || !element.isConnected) return false;
    const box = element.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return false;
    const style = getComputedStyle(element);
    return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) !== 0;
  }

  function labelText(element) {
    const parts = [];
    const labelledBy = core.attribute(element, "aria-labelledby");
    for (const id of labelledBy.split(/\s+/).filter(Boolean)) {
      const target = document.getElementById(id);
      if (target) parts.push(target.textContent);
    }
    if (element.labels) for (const label of element.labels) parts.push(label.textContent);
    return core.oneLine(parts.join(" "), core.NAME_MAX);
  }

  function nameOf(element, label) {
    const tag = core.tag(element);
    const candidates = [
      core.attribute(element, "aria-label"), label, core.attribute(element, "placeholder"),
      core.attribute(element, "alt"), core.attribute(element, "title"),
      tag === "input" && ["button", "submit", "reset"].includes(core.inputType(element)) ? element.value : "",
      core.isEditable(element) ? core.attribute(element, "name") : element.innerText || element.textContent,
    ];
    return core.oneLine(candidates.find((text) => String(text || "").trim()) || "", core.NAME_MAX);
  }

  function describe(element) {
    const label = labelText(element);
    const role = core.roleOf(element);
    const name = nameOf(element, label);
    return { label, role, name, mark: core.mark(role, name, core.inputType(element)) };
  }

  function pageFacts() {
    const passwords = document.querySelectorAll("input[type=password]");
    const frames = Array.from(document.querySelectorAll("iframe")).filter(visible);
    return {
      password_visible: core.passwordVisible(passwords, visible),
      challenge: core.challengeTitle(document.title) || frames.some((frame) => core.challengeFrame(frame.src)),
    };
  }

  function snapshot() {
    refs.invalidate();
    const elements = [];
    let truncated = false;
    for (const element of document.querySelectorAll(CANDIDATES)) {
      if (!visible(element)) continue;
      if (elements.length >= core.MAX_ELEMENTS) {
        truncated = true;
        break;
      }
      const { label, role, name, mark } = describe(element);
      const sensitive = core.isSensitiveField(element, label);
      const row = { ref: refs.assign(element), mark, role, name, sensitive, editable: core.isEditable(element) };
      const value = core.shownValue(element, label);
      if (value) row.value = value;
      if (element.disabled || core.attribute(element, "aria-disabled") === "true") row.disabled = true;
      if (element.checked === true || core.attribute(element, "aria-checked") === "true") row.checked = true;
      elements.push(row);
    }
    return { title: core.oneLine(document.title, 200), elements, truncated, ...pageFacts() };
  }

  function read(offset) {
    const secrets = [];
    for (const field of document.querySelectorAll("input, textarea")) {
      if (core.isSensitiveField(field, labelText(field)) && field.value) secrets.push(field.value);
    }
    const text = core.scrubText(document.body ? document.body.innerText : "", secrets);
    return { ...core.readSlice(text, offset), ...pageFacts() };
  }

  function setValue(element, value) {
    if (element.isContentEditable) {
      element.textContent = value;
    } else if (core.tag(element) === "select") {
      const wanted = value.trim().toLowerCase();
      const option = Array.from(element.options).find((o) => o.value.toLowerCase() === wanted || o.text.trim().toLowerCase() === wanted);
      if (!option) return false;
      element.value = option.value;
    } else {
      // The page's framework may have replaced the value setter; use the element's own.
      const proto = core.tag(element) === "textarea" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(element, value);
    }
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function press(element, key) {
    const real = key === "Space" ? " " : key;
    const init = { key: real, code: key === "Space" ? "Space" : key, bubbles: true, cancelable: true };
    const proceed = element.dispatchEvent(new KeyboardEvent("keydown", init));
    element.dispatchEvent(new KeyboardEvent("keyup", init));
    if (!proceed) return;
    // A page-made key event has no default action, so the two everyday ones are done by hand.
    if (key === "Enter" || key === "Space") {
      const tag = core.tag(element);
      const clickable = tag === "button" || tag === "a" || tag === "summary" || ["button", "link", "checkbox", "radio", "switch", "tab", "menuitem", "option"].includes(core.roleOf(element));
      if (clickable) element.click();
      else if (key === "Enter" && tag === "input" && element.form) element.form.requestSubmit();
    }
  }

  function act(operation, args) {
    const element = refs.get(args.ref);
    const described = element ? describe(element) : { label: "", mark: "" };
    const refusal = core.inputRefusal(operation, args, {
      passwordVisible: pageFacts().password_visible,
      element,
      connected: Boolean(element && element.isConnected && element.ownerDocument === document),
      visible: visible(element),
      label: described.label,
      mark: described.mark,
    });
    if (refusal) return { ok: false, error: refusal };
    element.scrollIntoView({ block: "center", inline: "center" });
    if (operation === "click") {
      element.click();
    } else if (operation === "press") {
      element.focus();
      press(element, args.key);
    } else {
      element.focus();
      const current = element.isContentEditable ? element.textContent : element.value;
      if (!setValue(element, operation === "fill" ? args.text : String(current || "") + args.text)) return { ok: false, error: "invalid" };
    }
    // The page changed: every ref from before the action is void.
    refs.invalidate();
    return { ok: true, data: {} };
  }

  function run(message, expectedOrigin) {
    // The hand-off is for one site. A command stamped for another is never run.
    if (location.origin !== expectedOrigin || window.top !== window) return { ok: false, error: "invalid" };
    const command = core.validateCommand(message);
    if (!command) return { ok: false, error: "invalid" };
    if (command.operation === "snapshot") return { ok: true, data: snapshot() };
    if (command.operation === "read") return { ok: true, data: read(command.arguments.offset) };
    return act(command.operation, command.arguments);
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    // Only this extension's own service worker: a page cannot send to this listener.
    if (sender.id !== chrome.runtime.id || sender.tab || !message || message.type !== "chief-tab-command") return false;
    let result;
    try {
      result = run(message.command, message.origin);
    } catch {
      result = { ok: false, error: "failed" };
    }
    reply({ ...result, origin: location.origin });
    return false;
  });
})();
