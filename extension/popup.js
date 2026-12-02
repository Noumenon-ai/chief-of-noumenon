// The popup: pair once, then hand the tab you are looking at to a bot, or take it back.
// It only asks the service worker to do things (background.js); it holds no credential itself.
import { DEFAULT_SERVER, cleanPairingCode, errorKey, normalizeServer, originOf, permissionPattern, popupView } from "./lib/protocol.js";

const $ = (id) => document.getElementById(id);
const t = (key, ...values) => chrome.i18n.getMessage(key, values.map(String)) || key;
let tab = null;
let busy = false;

function ask(message) {
  return chrome.runtime.sendMessage(message).then((answer) => {
    if (!answer || !answer.ok) throw Object.assign(new Error("refused"), { code: (answer && answer.code) || "failed" });
    return answer.value;
  }, () => {
    throw Object.assign(new Error("unreachable"), { code: "failed" });
  });
}

function showError(code) {
  $("error").textContent = code ? t(errorKey(code)) : "";
  $("error").hidden = !code;
}

function setBusy(value) {
  busy = value;
  for (const button of document.querySelectorAll("button")) button.disabled = value;
}

async function run(work) {
  if (busy) return;
  setBusy(true);
  showError(null);
  try {
    render(await work());
  } catch (error) {
    showError(error.code || "failed");
    try {
      render(await ask({ type: "state" }), true);
    } catch {
      // Keep what is on screen.
    }
  } finally {
    setBusy(false);
  }
}

function botName() {
  const select = $("bot");
  return select.selectedOptions.length ? select.selectedOptions[0].textContent : "";
}

async function loadBots() {
  $("bots-status").hidden = false;
  $("bots-status").textContent = t("loadingBots");
  $("hand-over").hidden = true;
  let bots = [];
  try {
    bots = (await ask({ type: "bots" })).bots || [];
  } catch (error) {
    showError(error.code);
    if (errorKey(error.code) === "errorSignedOut") render(await ask({ type: "state" }), true);
    $("bots-status").hidden = true;
    return;
  }
  const select = $("bot");
  select.replaceChildren(...bots.map((bot) => {
    const option = document.createElement("option");
    option.value = String(bot.id);
    option.textContent = String(bot.name);
    return option;
  }));
  if (!bots.length) {
    $("bots-status").textContent = t("noBots");
    return;
  }
  $("bots-status").hidden = true;
  $("hand-over").hidden = false;
  $("hand").textContent = t("handOverTo", botName());
}

function render(state, keepError = false) {
  if (!keepError) showError(null);
  const shown = popupView(state, tab);
  $("pair-view").hidden = shown.view !== "pair";
  $("handed-view").hidden = shown.view !== "handed";
  $("ready-view").hidden = shown.view !== "ready";
  $("paired-footer").hidden = shown.view === "pair";
  if (shown.view === "pair") {
    if (!$("server").value) $("server").value = (state && state.server) || DEFAULT_SERVER;
    return;
  }
  $("connected").textContent = t("connectedTo", state.server.replace(/^https?:\/\//, ""));
  if (shown.view === "handed") {
    $("handed-text").textContent = t("handedThis", shown.handoff.agentName);
    $("handed-title").textContent = `${shown.handoff.title} (${shown.handoff.origin.replace(/^https?:\/\//, "")})`;
    return;
  }
  $("other").hidden = !shown.other;
  if (shown.other) $("other-text").textContent = t("handedOther", shown.other.agentName, shown.other.title);
  $("not-web").hidden = shown.webPage;
  if (shown.webPage) {
    void loadBots();
  } else {
    $("bots-status").hidden = true;
    $("hand-over").hidden = true;
  }
}

$("pair-view").addEventListener("submit", (event) => {
  event.preventDefault();
  void run(async () => {
    const server = normalizeServer($("server").value);
    const code = cleanPairingCode($("code").value);
    if (!server) throw Object.assign(new Error("address"), { code: "bad_address" });
    if (code.length < 8) throw Object.assign(new Error("code"), { code: "pairing_code_invalid" });
    // Chrome asks the owner before this extension may reach an address other than the default.
    const origins = [permissionPattern(server)];
    if (!(await chrome.permissions.contains({ origins })) && !(await chrome.permissions.request({ origins }))) {
      throw Object.assign(new Error("permission"), { code: "permission_denied" });
    }
    const state = await ask({ type: "pair", server, code });
    $("code").value = "";
    return state;
  });
});

$("bot").addEventListener("change", () => {
  $("hand").textContent = t("handOverTo", botName());
});
$("hand").addEventListener("click", () => void run(() => {
  if (!tab || !originOf(tab.url)) throw Object.assign(new Error("page"), { code: "not_a_web_page" });
  return ask({ type: "handOver", tabId: tab.id, agentId: Number($("bot").value) });
}));
$("take-back").addEventListener("click", () => void run(() => ask({ type: "takeBack" })));
$("take-back-other").addEventListener("click", () => void run(() => ask({ type: "takeBack" })));
$("disconnect").addEventListener("click", () => void run(() => ask({ type: "disconnect" })));

async function start() {
  document.documentElement.lang = chrome.i18n.getUILanguage();
  document.documentElement.dir = chrome.i18n.getMessage("@@bidi_dir") || "ltr";
  for (const node of document.querySelectorAll("[data-i18n]")) node.textContent = t(node.dataset.i18n);
  [tab = null] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    render(await ask({ type: "state" }));
  } catch (error) {
    showError(error.code);
    render({ paired: false });
  }
}

void start();
