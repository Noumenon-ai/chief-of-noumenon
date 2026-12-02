// The rules of the handed tab, as pure functions over a minimal element interface
// (tagName, type, isContentEditable, getAttribute, value, checked, disabled). No DOM
// lookups and no chrome APIs here, so every rule is tested with plain objects
// (tests/page-core.test.mjs).
//
// Loaded two ways from the same file: injected into the handed tab as a classic script
// before content.js, and imported by the node tests. Both read it from
// globalThis.ChiefTabCore, so the file has no import or export statements.
(function (root) {
  "use strict";

  const OPERATIONS = ["snapshot", "read", "click", "fill", "type", "press"];
  const INPUT_OPERATIONS = ["click", "fill", "type", "press"];
  // No modifiers and no shortcuts: a chord could close the tab or leave the page.
  const KEYS = ["Enter", "Tab", "Escape", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
    "Home", "End", "PageUp", "PageDown", "Space"];
  const MAX_ELEMENTS = 400;
  const NAME_MAX = 120;
  const VALUE_MAX = 200;
  const READ_CHARS = 20000;
  const TEXT_MAX = 10000;
  const MAX_OFFSET = 10000000;
  const REF = /^[a-z0-9]{8,16}$/;
  const MARK = /^[0-9a-f]{8}$/;

  // Words that mean a password, a one-time code or payment-card details when they appear
  // in a field's name, id, label, placeholder or autocomplete value.
  const SENSITIVE_WORDS = new RegExp(
    "pass\\s*word|pass\\s*code|passphrase|\\botp\\b|one[\\s_-]*time|verification\\s*code|security\\s*code" +
    "|\\bcvv2?\\b|\\bcvc2?\\b|\\bcsc\\b|card\\s*(number|no\\b|num\\b)|cardnumber|\\bccnum" +
    "|\\bcc[\\s_-]*(number|num|no|cvv|cvc|exp)|credit\\s*card|debit\\s*card|\\biban\\b", "i");
  const SENSITIVE_AUTOCOMPLETE = /(^|\s)(one-time-code|current-password|new-password|cc-[a-z-]+)(\s|$)/i;
  const CHALLENGE_FRAME = /recaptcha|hcaptcha|challenges\.cloudflare\.com|arkoselabs|funcaptcha/i;
  const INVISIBLE_FRAME = /size=invisible|checkbox-invisible/i;
  const CHALLENGE_TITLE = /^\s*(just a moment|attention required|access denied|verify you are human|are you a robot|security check|pardon our interruption|checking your browser)/i;
  const NON_TEXT_INPUTS = ["button", "submit", "reset", "checkbox", "radio", "file", "image", "color", "range", "hidden"];

  function attribute(element, name) {
    const value = element && typeof element.getAttribute === "function" ? element.getAttribute(name) : null;
    return typeof value === "string" ? value : "";
  }

  function tag(element) {
    return String((element && element.tagName) || "").toLowerCase();
  }

  function inputType(element) {
    return tag(element) === "input" ? (attribute(element, "type") || String(element.type || "text")).toLowerCase() : "";
  }

  function oneLine(text, limit) {
    const flat = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
    return flat.length <= limit ? flat : flat.slice(0, limit - 1).trimEnd() + "…";
  }

  function sensitiveWords(text) {
    return SENSITIVE_WORDS.test(String(text || ""));
  }

  // A password field, a one-time-code field or a payment-card field. `label` is the text of
  // the field's own label, found by the caller. Such a field is never read and never written.
  function isSensitiveField(element, label) {
    if (!element) return false;
    if (inputType(element) === "password") return true;
    if (SENSITIVE_AUTOCOMPLETE.test(attribute(element, "autocomplete"))) return true;
    const editable = isEditable(element);
    if (!editable) return false;
    const hints = [attribute(element, "name"), attribute(element, "id"), attribute(element, "aria-label"),
      attribute(element, "placeholder"), attribute(element, "data-testid"), label || ""].join(" ");
    // camelCase and separators are spelled out so "cardNumber" and "card_number" read as "card number".
    return sensitiveWords(hints.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_\-.[\]]+/g, " "));
  }

  function isEditable(element) {
    const name = tag(element);
    if (name === "textarea" || name === "select") return true;
    if (name === "input") return !NON_TEXT_INPUTS.includes(inputType(element));
    return Boolean(element && element.isContentEditable);
  }

  // The value shown for a field in a snapshot: nothing at all for a sensitive one.
  function shownValue(element, label) {
    if (!isEditable(element) || isSensitiveField(element, label)) return "";
    return oneLine(element.value, VALUE_MAX);
  }

  // True while any visible password input exists: every input action is then refused.
  // `fields` is every input of type password on the page; `visible` says whether one can be seen.
  function passwordVisible(fields, visible) {
    return Array.from(fields || []).some((field) => inputType(field) === "password" && visible(field));
  }

  function roleOf(element) {
    const explicit = attribute(element, "role").toLowerCase();
    if (explicit) return oneLine(explicit, 40);
    const name = tag(element);
    if (name === "a") return "link";
    if (name === "button" || name === "summary") return "button";
    if (name === "select") return "combobox";
    if (name === "textarea") return "textbox";
    if (name === "input") {
      const type = inputType(element);
      if (["button", "submit", "reset", "image"].includes(type)) return "button";
      if (type === "checkbox" || type === "radio") return type;
      return "textbox";
    }
    return element && element.isContentEditable ? "textbox" : "element";
  }

  // A short fingerprint of an element as the snapshot listed it (FNV-1a, 32 bit). The server sends
  // it back with an approved action, and the action is refused if the element no longer matches:
  // the person approved a click on "Save", not on whatever now sits behind the same ref.
  function mark(role, name, type) {
    const text = [role, name, type].join("\u0000");
    let hash = 0x811c9dc5;
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, "0");
  }

  // Refs are short random names bound to live elements. They are dropped on every navigation
  // (a new document has a new store) and after every input action.
  function createRefStore(randomBytes) {
    let byRef = new Map();
    function fresh() {
      const bytes = randomBytes(8);
      let ref = "";
      for (const byte of bytes) ref += "abcdefghijklmnopqrstuvwxyz0123456789"[byte % 36];
      return ref;
    }
    return {
      assign(element) {
        let ref = fresh();
        while (byRef.has(ref)) ref = fresh();
        byRef.set(ref, element);
        return ref;
      },
      get(ref) {
        return typeof ref === "string" && REF.test(ref) ? byRef.get(ref) || null : null;
      },
      invalidate() {
        byRef = new Map();
      },
      get size() {
        return byRef.size;
      },
    };
  }

  // Page text with the value of every sensitive field cut out, in case the page repeats it
  // in its own text. `secrets` are the current values of password, code and card fields.
  function scrubText(text, secrets) {
    let out = String(text || "");
    for (const secret of secrets || []) {
      const value = String(secret || "");
      if (value.length >= 3) out = out.split(value).join("[hidden]");
    }
    return out;
  }

  function readSlice(text, offset) {
    const start = Math.min(Math.max(0, offset || 0), text.length);
    return { text: text.slice(start, start + READ_CHARS), total: text.length, offset: start };
  }

  function challengeFrame(address) {
    return CHALLENGE_FRAME.test(address || "") && !INVISIBLE_FRAME.test(address || "");
  }

  function challengeTitle(title) {
    return CHALLENGE_TITLE.test(title || "");
  }

  // A command is one of six fixed operations with checked arguments. Anything else is refused:
  // there is no way to send script, a selector or a URL through here. Returns a clean copy or null.
  function validateCommand(command) {
    if (!command || typeof command !== "object" || Array.isArray(command)) return null;
    const { operation } = command;
    const args = command.arguments;
    if (!OPERATIONS.includes(operation) || !args || typeof args !== "object" || Array.isArray(args)) return null;
    const allowed = { snapshot: [], read: ["offset"], click: ["ref", "mark"], fill: ["ref", "mark", "text"],
      type: ["ref", "mark", "text"], press: ["ref", "mark", "key"] }[operation];
    if (Object.keys(args).some((key) => !allowed.includes(key))) return null;
    const clean = {};
    if (operation === "read") {
      const offset = args.offset === undefined ? 0 : args.offset;
      if (!Number.isInteger(offset) || offset < 0 || offset > MAX_OFFSET) return null;
      clean.offset = offset;
    }
    if (INPUT_OPERATIONS.includes(operation)) {
      if (typeof args.ref !== "string" || !REF.test(args.ref)) return null;
      if (typeof args.mark !== "string" || !MARK.test(args.mark)) return null;
      clean.ref = args.ref;
      clean.mark = args.mark;
    }
    if (operation === "fill" || operation === "type") {
      if (typeof args.text !== "string" || args.text.length > TEXT_MAX || args.text.includes("\u0000")) return null;
      if (operation === "type" && args.text === "") return null;
      clean.text = args.text;
    }
    if (operation === "press") {
      if (typeof args.key !== "string" || !KEYS.includes(args.key)) return null;
      clean.key = args.key;
    }
    return { operation, arguments: clean };
  }

  // Why an approved input is refused at the last moment, or null to go ahead. The order matters:
  // a visible password field stops everything before anything else is looked at.
  //   facts: { passwordVisible, element, connected, visible, label, mark }
  function inputRefusal(operation, args, facts) {
    if (facts.passwordVisible) return "password_visible";
    if (!facts.element || !facts.connected) return "stale";
    if (facts.mark !== args.mark) return "changed";
    if (!facts.visible) return "hidden";
    if (facts.element.disabled || attribute(facts.element, "aria-disabled") === "true") return "disabled";
    const sensitive = isSensitiveField(facts.element, facts.label);
    if (sensitive && operation !== "click") return "sensitive";
    if ((operation === "fill" || operation === "type") && !isEditable(facts.element)) return "not_editable";
    if ((operation === "fill" || operation === "type") && inputType(facts.element) === "file") return "not_editable";
    return null;
  }

  root.ChiefTabCore = {
    OPERATIONS, INPUT_OPERATIONS, KEYS, MAX_ELEMENTS, NAME_MAX, VALUE_MAX, READ_CHARS, TEXT_MAX, MAX_OFFSET,
    attribute, tag, inputType, oneLine, sensitiveWords, isSensitiveField, isEditable, shownValue, passwordVisible,
    roleOf, mark, createRefStore, scrubText, readSlice, challengeFrame, challengeTitle, validateCommand, inputRefusal,
  };
})(globalThis);
