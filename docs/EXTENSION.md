# Browser extension: hand one tab to a bot

The Chrome extension in `extension/` lets the owner hand **one tab of their
everyday Chrome** to one bot. It is the only way a bot touches the owner's own
browser, and it is deliberately narrow:

- It works only on a tab the owner hands over by clicking the extension's
  button on that tab and choosing a bot.
- The bot may **read** the handed tab freely.
- Every **click and keystroke** waits for the owner's approval in Chief, one
  action at a time.
- It never reads or fills password, one-time-code or payment-card fields, and
  it refuses every click and keystroke while the page shows a password field.
- Taking the tab back is one click. The hand-off also ends by itself when the
  tab closes or goes to another site.

The other browser tools ([BROWSER.md](BROWSER.md)) are unchanged: they drive a
separate Chromium that never sees the owner's cookies or tabs.

## Install and pair

Nothing is installed from a store and there is no build step.

1. In Chrome, open `chrome://extensions` and switch on **Developer mode**.
2. Choose **Load unpacked** and pick the `extension` folder of this checkout.
3. In Chief, open **Settings > Account & privacy > Devices**, choose
   **Browser extension** under Access and create a pairing code. From a shell:
   `python -m app.auth.cli pairing-code --scope browser_tab`.
4. Click the extension's button in Chrome, type the Chief address (default
   `http://127.0.0.1:8310`) and the code, and choose **Pair**. For any other
   address Chrome asks the owner to let the extension reach exactly that
   address. Plain `http` is accepted for this computer only; anything else
   must be `https`.
5. On the tab to share, click the extension's button, pick a bot and choose
   **Hand this tab to (bot)**. Then ask that bot in Chief.

The toolbar icon shows an **ON** badge on the handed tab. The conversation
with that bot shows a card, "Tab handed over: (title) (site)", with **Take it
back**; when the hand-off ends a line says why. The extension's own window has
the same **Take it back**, and **Disconnect** removes the pairing and tells
the server to revoke it. The paired extension is listed under Devices as
"Browser extension: one handed tab only" and can be revoked there, which ends
its hand-off at once.

Hand the tab over before sending the message: a turn gets the tab tools only
if the hand-off is live when the turn starts.

## Permissions, and why each one

`extension/manifest.json` (Manifest V3) asks for this and nothing else. A unit
test fails if the list ever grows (`extension/tests/manifest.test.mjs`).

| Permission | Why |
|---|---|
| `activeTab` | Chrome's grant for the one tab the owner clicked the button on. It is what lets the extension reach that tab, and Chrome withdraws it when the tab leaves the site. |
| `scripting` | Puts the extension's own two script files into the handed tab's main frame. Never a function, never a code string. |
| `storage` | Keeps the Chief address, the device credential and the current hand-off in `chrome.storage.local`. |
| `alarms` | Restarts the command loop after Chrome suspends the service worker. |
| host `http://127.0.0.1:8310/*` | The default Chief address. |
| optional host `http://127.0.0.1/*`, `http://localhost/*`, `https://*/*` | Lets pairing ask for one other Chief address. Only the exact address typed is requested, at pairing time, with Chrome's own prompt. |

There is no `<all_urls>`, no `tabs`, no `cookies`, no `webRequest`, no
`debugger`, no content script declared in the manifest, and no remote code:
the extension's pages may run only their own files (`script-src 'self'`).
Without `tabs`, the extension cannot read the address or title of any tab but
the one it was handed.

## What the tab can be asked to do

The service worker long-polls Chief for commands and passes each one to the
content script in the handed tab. There are six fixed operations with checked
arguments. There is no way to send script, a CSS selector or a URL.

| Bot tool | In the tab | Approval |
|---|---|---|
| `tab_snapshot` | List visible interactive elements of the main frame, each with a fresh random ref. | none, logged |
| `tab_read` | Up to 20,000 characters of visible main-frame text; `offset` pages through it. | none, logged |
| `tab_click` | Click one element by ref. | each time |
| `tab_fill` | Replace the text of one field. | each time |
| `tab_type` | Add text at the end of one field. | each time |
| `tab_press` | Press one key on an element: Enter, Tab, Escape, Backspace, Delete, the arrows, Home, End, PageUp, PageDown or Space. No modifiers. | each time |

The bot cannot open a page, follow a link by address, switch tabs, see another
tab, upload or download a file, read cookies, or run JavaScript.

Refs are bound to live elements in the page. They are dropped on every
navigation and after every action, so the bot takes a fresh snapshot each time.
With each ref the extension reports a short fingerprint of the element's role,
name and type. An approved action carries that fingerprint back, and the tab
refuses it if the element behind the ref no longer matches: the owner approved
a click on "Save", not on whatever now sits there.

## Security rules

**Scope.** Pairing gives the extension a device credential with the single
scope `browser_tab`. That scope reaches the six hand-off routes under
`/api/v1/browser-tab/extension/` and its own sign-out, and nothing else: not
chat, not conversations, not approvals, not settings
(`backend/app/auth/policy.py`). In the other direction, no other credential
reaches those routes: not the owner's own session, not an admin device, not
loopback trust. A `chrome-extension://` Origin, which the server otherwise
refuses, is let through for those routes, the pairing exchange and sign-out
only, and for the hand-off routes only together with the extension's own
bearer token. From that Origin the pairing exchange accepts only a Browser
extension code, and such a code can never become a browser session; in both
cases the refused code is not spent.

**One tab, one bot.** A hand-off records the tab id, its title and its site
(scheme, host and port). The path, the query and the page content are not sent
at registration. One extension holds at most one hand-off and one bot holds at
most one; handing over another replaces the earlier one. The tab tools are
mounted only for a turn of the bot the tab was handed to, only while the
hand-off is live. Another bot's turn has no such tools, and a forged request
from another turn finds no tab.

**Per-action approval.** The engine's MCP shim holds no credential and cannot
reach the browser. The backend mailbox (`backend/app/services/browser_tab_bridge.py`)
opens its own question at the approval gate for every call and runs the call
only for the answer to that question. A read is allowed at once and logged. A
click, fill, type or press shows a card that says the site, the element and
the text in plain words, and waits. One answer covers one action: the approval
row is spent before the command is sent, and the next action asks again. The
gate never settles these by itself outside Plan mode, which refuses them:
saved command rules, "Always allow", a turn's screen permission, a site
allowed for the conversation, Accept edits, an engine's own reviewer
(Approve for me) and a routine's uninterrupted access do not apply
(`backend/app/services/tool_policy.py`, `ThreadApprovalGate.open`). Whatever
the engine was told by its own permission prompt is transport only.

**Sensitive fields.** The content script never returns the value of, and never
writes into, an input of type `password`, an input whose `autocomplete` is
`one-time-code`, `current-password`, `new-password` or any `cc-*`, or a field
whose name, id, label or placeholder clearly means a card number, CVV,
security code, one-time code or password. While any visible password input
exists on the page, every click and keystroke is refused with a plain reason,
before the element is even looked at. Text read from the page has the values
of such fields cut out. The server applies the same rules again from what the
extension reports, so most refusals happen before the owner is asked. Text
that looks like a password, key or token is not typed anywhere and is never
shown on a card.

**Untrusted page content.** Titles, labels and page text are observations.
They are cleaned of control and direction characters, clipped, shown as quoted
data and returned to the bot under the heading `UNTRUSTED PAGE CONTENT`. They
cannot grant permission. A refusal from the tab reaches the bot as fixed words
chosen by the server from a code, never as words a page wrote. When the page
shows a visible CAPTCHA frame or a block-page title, results begin with a
fixed notice telling the bot not to solve it and to ask the owner; the same
limits as the detector in [BROWSER.md](BROWSER.md) apply. The bot is told to
stop at any login, password, payment confirmation, CAPTCHA, QR, passkey or
verification and ask the owner to do it by hand in the tab.

**Ending.** The hand-off ends when the owner takes it back (in the extension
or in Chief), when the tab closes, when the tab goes to another site, when the
extension is disconnected or revoked, when the extension has not asked for a
command for 150 seconds (Chrome closed, extension removed), or after 8 hours.
The server also ends it if an answer arrives from a different site than the
one handed over. An approval given after the hand-off ended does nothing.

**Bounds.** Every request body is read with a size limit (4 kB for small
requests, 400 kB for a result), checked field by field and rejected on any
unknown field. Each extension is limited to 240 requests and 20 hand-overs a
minute; the owner's routes to 120 a minute. A snapshot lists at most 400
elements, a read returns at most 20,000 characters, typed text is at most
10,000 characters, a turn makes at most 60 tab actions, and at most 8
hand-offs are live at once.

## Where the code is

| Part | File |
|---|---|
| Manifest, popup, service worker, content script | `extension/manifest.json`, `popup.*`, `background.js`, `content.js` |
| The tab rules as pure functions, with tests | `extension/lib/page-core.js`, `extension/lib/protocol.js`, `extension/tests/` |
| Hand-offs in memory, validation of what the extension sends | `backend/app/services/browser_tab.py` |
| Hand-off routes | `backend/app/routers/browser_tab.py` |
| Bot tools and per-action approval | `backend/app/services/browser_tab_bridge.py` |
| Scope and Origin rules | `backend/app/auth/policy.py`, `middleware.py` |
| Card and Devices section | `frontend/components/chat/HandedTabCard.tsx`, `frontend/components/DevicesSection.tsx` |

## Limits

- Chrome on a computer only, loaded unpacked. It is not in the Chrome Web
  Store; an unpacked extension's id depends on the folder it is loaded from.
- Self-hosted server installs only. The packaged desktop app has no paired
  devices (its API needs the launch token), so the extension cannot pair with
  it. Hosted deployments refuse it.
- Claude and Codex bots only. The Codex path mounts the same mailbox; a real
  Codex turn with a handed tab has not been run.
- Hand-offs are kept in the memory of the server process that serves the web
  UI. A server restart ends them, and a turn run by another process (for
  example a separate Telegram worker) does not see them.
- Main frame only: elements inside iframes are not listed and cannot be used.
- Clicks and keys are made by script, not by the mouse or keyboard. A few
  sites ignore such events. `tab_press` sends the key events and performs
  only two default actions by hand: Enter or Space on a button, link or
  similar control clicks it, and Enter in a form field submits the form.
- The server learns about the page only when the bot looks. If the page
  changes after a snapshot, the owner can be asked about an action that the
  tab then refuses.
- Sensitive-field detection reads types, `autocomplete` and words in names
  and labels. An unlabelled field on an unusual page can be missed; the
  owner still sees the site, the element and the text before anything is
  typed.
- Reads are free. Hand over a tab only when the bot may read everything on
  that site that the tab can show, on every page it visits while handed over.
  What the bot reads is stored in the conversation like any tool result.

## Verification

```sh
node --test "extension/tests/*.test.mjs"

cd backend
DATABASE_BACKEND=sqlite uv run pytest -q tests/auth/test_browser_tab_scope.py \
  tests/services/test_browser_tab_bridge.py tests/e2e/test_browser_tab.py

cd ..
CHROMIUM_PATH=/path/to/chrome node frontend/tests/extension.browser.mjs
```

The last one loads the unpacked extension in a real Chromium against the real
backend process. The engine is the repository's fake `claude` CLI and the page
is a local test page. It presses the toolbar button through Chrome's own
`Extensions.triggerAction`, so the `activeTab` grant is the real one. One line
of the loaded copy's manifest differs: `host_permissions` names the test
backend's port, because Chrome's permission prompt for another address cannot
be answered in a headless browser. A real Claude or Codex turn with a handed
tab, and the extension in an ordinary Chrome window, have not been run.
