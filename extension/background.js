// The service worker: the only part that talks to Chief, and the only part that can reach the
// handed tab. It carries the server's commands to the content script and the answers back.
//
// It never acts on a tab the owner did not hand over: the tab is reached through Chrome's
// activeTab grant, which exists only for the tab the owner clicked the extension's button on
// and which Chrome withdraws when that tab leaves its site.
//
// Chrome suspends a service worker that is idle, so nothing important lives in memory: the
// pairing and the hand-off are in chrome.storage.local, the command loop is a long poll that
// is simply started again, and an alarm restarts it after a suspension.
import {
  API, POLL_SECONDS, acceptCommand, backoffSeconds, leftSite, normalizeServer, originOf, registration,
  resultBody, storedHandoff,
} from "./lib/protocol.js";

const ALARM = "chief-tab-pump";
const CONTENT_FILES = ["lib/page-core.js", "content.js"];
let pumping = false;
let pollController = null;

// --- storage --------------------------------------------------------------------------

async function pairing() {
  const { server, token } = await chrome.storage.local.get(["server", "token"]);
  const origin = normalizeServer(server);
  return origin && typeof token === "string" && token ? { server: origin, token } : null;
}

async function currentHandoff() {
  return storedHandoff((await chrome.storage.local.get("handoff")).handoff);
}

// --- the server -----------------------------------------------------------------------

class ServerError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function call(pair, method, path, body, timeoutSeconds = 15, onController = null) {
  const controller = new AbortController();
  if (onController) onController(controller);
  const timer = setTimeout(() => controller.abort(), timeoutSeconds * 1000);
  try {
    const response = await fetch(pair.server + API + path, {
      method,
      headers: { ...(pair.token ? { Authorization: `Bearer ${pair.token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!response.ok) {
      const detail = data && data.detail && typeof data.detail === "object" ? data.detail : {};
      throw new ServerError(response.status, String(detail.error_code || ""), String(detail.message || ""));
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

// --- the badge ------------------------------------------------------------------------

async function showBadge(tabId, on) {
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#4338ca" });
    await chrome.action.setBadgeTextColor({ tabId, color: "#ffffff" });
    await chrome.action.setBadgeText({ tabId, text: on ? "ON" : "" });
  } catch {
    // The tab is gone; there is nothing to mark.
  }
}

// --- ending ---------------------------------------------------------------------------

// Forget the hand-off here and tell the server why. Local first: once the owner (or Chrome)
// says it is over, no further command reaches the tab even if the server cannot be told.
async function endHandoff(reason, tellServer = true, onlyId = null) {
  const handoff = await currentHandoff();
  if (!handoff || (onlyId && handoff.id !== onlyId)) return;
  await chrome.storage.local.remove("handoff");
  await chrome.alarms.clear(ALARM);
  if (pollController) pollController.abort();
  await showBadge(handoff.tabId, false);
  const pair = await pairing();
  if (tellServer && pair) {
    try {
      await call(pair, "POST", `/browser-tab/extension/handoffs/${handoff.id}/end`, { reason });
    } catch {
      // The server ends a hand-off by itself when this extension stops asking for commands.
    }
  }
}

async function tabOrigin(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    return originOf(tab.url);
  } catch {
    return undefined; // no such tab
  }
}

// --- one command ----------------------------------------------------------------------

async function runCommand(handoff, command) {
  const before = await tabOrigin(handoff.tabId);
  if (before === undefined) return { ended: "tab_closed" };
  if (before !== handoff.origin) return { ended: "navigated" };
  let reply;
  try {
    // A same-site navigation loads a new page without the script; putting it there again is harmless.
    await chrome.scripting.executeScript({ target: { tabId: handoff.tabId }, files: CONTENT_FILES });
    reply = await chrome.tabs.sendMessage(handoff.tabId, { type: "chief-tab-command", command, origin: handoff.origin }, { frameId: 0 });
  } catch {
    // Chrome refused: the tab left the site (the grant is gone) or closed.
    const now = await tabOrigin(handoff.tabId);
    if (now === undefined) return { ended: "tab_closed" };
    if (now !== handoff.origin) return { ended: "navigated" };
    reply = { ok: false, error: "failed" };
  }
  const after = await tabOrigin(handoff.tabId);
  if (after === undefined) return { ended: "tab_closed" };
  if (after !== handoff.origin || !reply || reply.origin !== handoff.origin) return { ended: "navigated" };
  return { body: resultBody(command.id, reply, after) };
}

// --- the command loop -----------------------------------------------------------------

async function stillCurrent(handoff) {
  const now = await currentHandoff();
  return Boolean(now && now.id === handoff.id);
}

async function pump() {
  if (pumping) return;
  pumping = true;
  let failures = 0;
  try {
    // Each round reads the hand-off again, so one loop serves whatever is handed over now and
    // stops when nothing is.
    for (;;) {
      const [pair, handoff] = await Promise.all([pairing(), currentHandoff()]);
      if (!pair || !handoff) return;
      let answer;
      try {
        answer = await call(pair, "GET", `/browser-tab/extension/handoffs/${handoff.id}/next?wait=${POLL_SECONDS}`,
          undefined, POLL_SECONDS + 8, (controller) => { pollController = controller; });
        failures = 0;
      } catch (error) {
        if (!(await stillCurrent(handoff))) continue; // taken back or replaced while waiting
        if (error instanceof ServerError && [401, 403, 404].includes(error.status)) {
          // Revoked, or the server no longer knows this hand-off: it is over.
          if (error.status === 401) await chrome.storage.local.remove("token");
          await endHandoff("taken_back", false, handoff.id);
          continue;
        }
        failures += 1;
        await new Promise((resolve) => setTimeout(resolve, backoffSeconds(failures) * 1000));
        continue;
      } finally {
        pollController = null;
      }
      if (!(await stillCurrent(handoff))) continue;
      if (!answer || answer.live !== true) {
        await endHandoff("taken_back", false, handoff.id);
        continue;
      }
      if (!answer.command) continue;
      const command = acceptCommand(answer.command, handoff);
      if (!command) {
        if (typeof answer.command.id === "string") {
          await call(pair, "POST", `/browser-tab/extension/handoffs/${handoff.id}/results`,
            resultBody(answer.command.id, { ok: false, error: "invalid" }, handoff.origin)).catch(() => {});
        }
        continue;
      }
      const outcome = await runCommand(handoff, command);
      if (outcome.ended) {
        await endHandoff(outcome.ended, true, handoff.id);
        continue;
      }
      try {
        const posted = await call(pair, "POST", `/browser-tab/extension/handoffs/${handoff.id}/results`, outcome.body);
        if (posted && posted.live === false) await endHandoff("navigated", false, handoff.id);
      } catch {
        // The server times the command out; the next round carries on.
      }
    }
  } finally {
    pumping = false;
  }
}

async function ensurePump() {
  const handoff = await currentHandoff();
  if (!handoff) {
    await chrome.alarms.clear(ALARM);
    return;
  }
  // Tab events can be missed while Chrome has this worker suspended, so the tab is looked at
  // again on every wake-up.
  const origin = await tabOrigin(handoff.tabId);
  if (origin !== handoff.origin) {
    await endHandoff(origin === undefined ? "tab_closed" : "navigated", true, handoff.id);
    return;
  }
  await chrome.alarms.create(ALARM, { periodInMinutes: 0.5 });
  void pump();
}

// --- what the popup asks for ----------------------------------------------------------

async function pair(server, code) {
  const origin = normalizeServer(server);
  if (!origin) throw new ServerError(0, "bad_address", "");
  const answer = await call({ server: origin, token: null }, "POST", "/auth/pair", { code, label: "Chrome extension", cookie: false });
  const scopes = answer && answer.session && answer.session.scopes;
  if (!answer || typeof answer.token !== "string" || !Array.isArray(scopes) || scopes.length !== 1 || scopes[0] !== "browser_tab") {
    // Not the narrow credential this extension is for: give it straight back.
    if (answer && typeof answer.token === "string") {
      await call({ server: origin, token: answer.token }, "POST", "/auth/logout").catch(() => {});
    }
    throw new ServerError(0, "pairing_scope_mismatch", "");
  }
  await chrome.storage.local.set({ server: origin, token: answer.token });
}

async function disconnect() {
  await endHandoff("taken_back");
  const current = await pairing();
  if (current) await call(current, "POST", "/auth/logout").catch(() => {});
  await chrome.storage.local.remove(["token", "handoff"]);
}

async function handOver(tabId, agentId) {
  const current = await pairing();
  if (!current) throw new ServerError(401, "auth_required", "");
  // Only the tab the owner is looking at, with the grant Chrome gave when they clicked the button.
  const tab = await chrome.tabs.get(tabId);
  const body = registration(tab, agentId);
  if (!body) throw new ServerError(0, "not_a_web_page", "");
  await endHandoff("taken_back");
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_FILES });
  } catch {
    throw new ServerError(0, "tab_unavailable", "");
  }
  const answer = await call(current, "POST", "/browser-tab/extension/handoffs", body);
  const handoff = storedHandoff({ id: answer.handoff.id, tabId, origin: body.origin, agentName: answer.handoff.agent_name, title: answer.handoff.title });
  if (!handoff) throw new ServerError(0, "bad_answer", "");
  await chrome.storage.local.set({ handoff });
  await showBadge(tabId, true);
  await ensurePump();
  return handoff;
}

async function state() {
  const current = await pairing();
  const stored = (await chrome.storage.local.get("server")).server;
  return { paired: Boolean(current), server: current ? current.server : normalizeServer(stored), handoff: await currentHandoff() };
}

const REQUESTS = {
  state: () => state(),
  pair: (message) => pair(message.server, message.code).then(state),
  disconnect: () => disconnect().then(state),
  bots: async () => {
    const current = await pairing();
    if (!current) throw new ServerError(401, "auth_required", "");
    return call(current, "GET", "/browser-tab/extension/bots");
  },
  handOver: (message) => handOver(message.tabId, message.agentId).then(state),
  takeBack: () => endHandoff("taken_back").then(state),
};

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  // Only this extension's own pages (the popup). A web page or a content script cannot ask.
  if (sender.id !== chrome.runtime.id || sender.tab || !message || !Object.hasOwn(REQUESTS, message.type)) return false;
  REQUESTS[message.type](message).then(
    (value) => reply({ ok: true, value }),
    async (error) => {
      if (error instanceof ServerError && error.status === 401 && message.type !== "pair") {
        await chrome.storage.local.remove(["token", "handoff"]);
      }
      reply({ ok: false, code: error instanceof ServerError ? error.code || String(error.status) : "failed" });
    },
  );
  return true;
});

// --- the tab's own life ---------------------------------------------------------------

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const handoff = await currentHandoff();
  if (handoff && handoff.tabId === tabId) await endHandoff("tab_closed");
});

chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  const handoff = await currentHandoff();
  if (!handoff || handoff.tabId !== tabId) return;
  if (change.url !== undefined || change.status === "loading") {
    // Chrome hides the address of a tab that left the handed site; hidden or different both end it.
    if (leftSite(handoff.origin, tab.url)) {
      await endHandoff("navigated");
      return;
    }
  }
  if (change.status === "complete") await showBadge(tabId, true);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) void ensurePump();
});
// A new browser session has new tabs and no grant for any of them: whatever was handed over is over.
chrome.runtime.onStartup.addListener(() => void endHandoff("tab_closed"));
chrome.runtime.onInstalled.addListener(() => void ensurePump());
void ensurePump();
