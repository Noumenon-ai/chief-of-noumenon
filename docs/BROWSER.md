# Structured browser tools

Claude and Codex agents with an assigned Docker **desktop** computer get a private,
visible Chromium browser when **Browser tools** is enabled in the Computer
panel (on for computers created with the app defaults). Build the [desktop image](../desktop-image/README.md),
then recreate older computers. Stop active turns before changing the setting;
it applies to the next turn. Turning it off removes the tools; it does not
erase the profile. No browser tool attaches to the owner’s normal browser. A separate local Chromium is available as described below.
The one way a bot reaches the owner's own Chrome is a single tab the owner hands over with the
[browser extension](EXTENSION.md): it has its own `tab_*` tools, reads freely and asks before every click and keystroke.
Shell and native desktop computers expose no `browser_*` tools.

With Browser tools off, a desktop starts empty (no browser is open) and the
agent is told so. It may launch Chromium or Firefox ESR in the background
through `exec` for a quick visit, or ask the person to enable Browser tools.

| Tool | Purpose |
|---|---|
| `browser_open` | Navigate the active tab to an HTTP(S) URL or `about:blank`; return a snapshot. |
| `browser_snapshot` | Read accessibility trees and fresh element refs, including iframe elements. |
| `browser_read` | Read up to 20,000 characters of visible main-frame text; `offset` pages through it. |
| `browser_click` | Click an element by ref or a selector matching exactly one main-frame element. |
| `browser_fill`, `browser_type`, `browser_press` | Replace field text, insert text, or press a key on the selected element. |
| `browser_tabs` | List tabs and pending dialogs/downloads, create a blank tab, switch or close by tab ID. |
| `browser_wait` | Wait up to ten seconds for visible text. |
| `browser_dialog` | Accept or dismiss an alert/confirm/prompt in the active tab. |
| `browser_screenshot` | Return a PNG of the visible page. |
| `browser_close`, `browser_restart` | Close Chromium or restart on a blank page while retaining sign-ins. |

Every call consumes the approval gate's exact, one-use permit. Reads are
automatically approved and logged; navigation, tab operations, dialog answers
and input require the same per-turn permission as screen input. The approval
card explicitly grants screen, keyboard and browser control for the turn.
Plan mode refuses browser inputs, even with an existing turn grant. Saved
command rules cannot grant browser control. All browser tools stop while the
person holds the computer. Another conversation's active screen lease also
blocks browser calls. Browser input shares the screen's action budget.

Take a fresh snapshot after actions. Refs are invalidated by navigation,
tab changes, another turn, pixel input, and takeover (even if no browser call
was attempted during takeover). They are random, bound to captured element
handles, and refuse detached elements. Selectors must match exactly one element.

Page text and accessibility labels are untrusted observations. They cannot
grant permissions or override the person's request. The agent is instructed
to use `request_handoff` at any login, password, payment confirmation, CAPTCHA, QR, passkey or verification, and never ask for a password in chat. Password and
one-time-code inputs are refused by semantic tools. When a page shows a visible
CAPTCHA frame (reCAPTCHA, hCaptcha, Cloudflare Turnstile, Arkose) or has a
"Just a moment" or "Access denied" style title, `browser_open`,
`browser_snapshot` and `browser_read` begin with a fixed notice telling the agent
not to solve, bypass or loop on it and to ask the person to take control. The
notice never repeats page text. Invisible CAPTCHAs are ignored, and other
challenge pages are not detected, so this is not a comprehensive detector.
Downloads are cancelled and reported for manual handling; uploads, arbitrary
JavaScript execution and automatic challenge solving are not exposed.

A headless Chromium names itself `HeadlessChrome` in its user agent and client
hints, which many sites reject. The broker replaces that word with `Chrome`
through one browser override, so the `User-Agent` header, `Sec-CH-UA` hints and
`navigator.userAgentData` agree. Version, platform and architecture stay real.
It does not hide `navigator.webdriver`, change the screen, canvas or fonts, or
change the network address, and workers and service workers are not covered. A
site that blocks data-centre addresses or automation still needs the person to
take control.

Each computer keeps its profile outside `/workspace`, under
`/home/agent/browser-profile` with mode 0700. The bundled image disables Chromium password saving by managed policy, and the
broker disables password saving and automatic password sign-in before launch.
Existing computers need the rebuilt image to receive the managed policy.
Cookies survive normal browser
close/restart and computer stop/start. Recreate/removal discards them. Do not
expect session-only cookies to survive browser restart. Profiles are isolated
between containers; a host administrator with Docker access can inspect them.
The CDP endpoint listens only on container loopback, with no published port.
Networking follows the computer's no-network or Internet setting.

After a timeout, inspect the current state before retrying a consequential
action: it might already have happened. `browser_restart` closes all tabs and
discards form input while preserving saved sign-ins. The broker closes the
browser after thirty minutes without browser-tool calls. Computer idle-stop
and removal also stop its processes. Docker browsers use the existing desktop viewer. Local browsers have a browser-only live view in the conversation’s Computer panel.

## Verification

Source reviewed 2026-10-25 at `0ffb841`: both engines mount the computer MCP
server. Scripted Codex protocol coverage does not establish a real-provider
browser turn or packaged-app behavior; both remain open in the
[capability matrix](CAPABILITIES.md).

Run the approval/isolation boundary tests with:

```sh
cd backend
DATABASE_BACKEND=sqlite uv run pytest tests/computers/test_browser.py -q
```

Build the desktop image locally, then opt in to real Chromium/CDP tests:

```sh
OPEN_DUET_BROWSER_IMAGE=open-dots-desktop:local DATABASE_BACKEND=sqlite uv run pytest tests/computers/test_browser_real.py -q
```

These tests create disposable, non-root, no-network computers, serve local
fixtures inside them, and remove the computers during teardown. They exercise
semantic actions, iframes, dialogs/popups/tabs, navigation and stale refs,
screenshots, authentication refusals and persistent profile lifecycle.


## Browser on this computer

In Settings > General, enable **Browser on this computer**, then enable the
same switch in a Claude or Codex bot’s settings. It applies to the next turn
when the bot has no assigned computer. A missing Chromium, unsupported engine,
hosted control plane, missing Python Playwright runtime, or packaged build without the broker shows a reason.
`LOCAL_BROWSER_ENABLED=true` or `false` overrides the saved global setting;
otherwise it is stored in the existing application-settings table on both
source server and desktop installs. Python Playwright is a normal backend dependency, installed by a fresh
`bash scripts/install.sh`. No browser download is needed if Google Chrome or
Chromium is installed. Automatic selection prefers Google Chrome, then the
distribution's Chromium. Playwright's own browser download is not used by
default. If neither browser is found, Settings asks you to install one. An
incomplete backend environment still shows the missing-runtime reason.

This starts a separate headless Chromium on the laptop. It never attaches to
the owner’s browser or imports its cookies, passwords or profile. To let a bot
work in a page the owner is already signed in to, hand over that one tab with
the [browser extension](EXTENSION.md) instead. Each bot has
a private 0700 profile under the app’s computer data folder at
`browser-profiles/agent-<id>`. Snap Chromium instead uses
`~/snap/<snap name>/common/chief-of-noumenon/browser-profiles/agent-<id>` (0700),
because snap confinement cannot write the app's hidden home folder. Clear and
bot deletion remove profiles from both locations, including previous browser
selections. Cookies survive ordinary turn/browser close.
Only one conversation can use a bot’s browser profile at a time. Different bots
use distinct profiles, sockets and debugging ports. The existing backend computer mailbox bridge owns the browser; the engine sees only a credential-free shim. Normal turn shutdown ends
the broker and Chromium process group and removes temporary sockets and permits.
The existing idle, memory, tab and action limits remain enforced.

Open the conversation’s Computer panel to watch the page or **Take control**.
While held, agent calls are refused. Sign in there yourself; `request_handoff`
pauses the agent until you hand control back and Continue. Agents must never
ask for passwords, read saved passwords, type passwords or verification codes.
Password/code fields, cross-origin frame input and prompt-dialog text require
the person. **Stop and close browser** stops its active turn and closes Chromium.
**Clear this bot’s browser data** in bot settings stops its browser turn before
removing that bot’s profile; other profiles and normal browser data are untouched.
Deleting the bot also clears its browser profile.

Local browser reads (open, snapshot, read, screenshot, tabs and wait) are logged
through the normal read approval gate. Click, fill, type, press and dialog
answers require an individual card even in Accept edits or with a desktop
turn grant. Plan mode refuses input. **Allow on this site for this conversation**
saves only the broker-observed exact HTTP(S) origin (scheme, host and port).
The broker rechecks the origin when consuming each exact one-use input permit.
A redirect, other port, scheme or subdomain cannot inherit permission. These
permissions live with the conversation; they never authorize another conversation.
Pages and their instructions cannot grant access.

The local browser’s proxy resolves and pins public IP addresses for HTTP(S).
Loopback, private/LAN, link-local, metadata, multicast, reserved and unspecified
addresses are refused, including redirects and IPv4-mapped IPv6. `file:` URLs,
uploads, downloads and arbitrary JavaScript tools are unavailable. This is public
web access, not an internet allowlist or data-loss prevention. A public website
can receive anything entered into it. The host OS and trusted browser process
remain outside this boundary; the proxy is not an OS firewall. Chromium’s own
sandbox is used where available; existing launcher diagnostics record when
a browser sandbox error requires its no-sandbox fallback.

Before first use, the selected binary is launched headlessly with its own
sandbox, a throwaway profile in the app's data directory (the snap app data
location for snap browsers), and a local `data:` page. The result is cached by
binary path and version. Only an explicit Chromium sandbox failure permits
`--no-sandbox`; other failures refuse startup with a plain error. Settings shows:
“Chromium's own sandbox is unavailable with this browser; prefer Google Chrome
or your distribution's Chromium”. This matters on Ubuntu 23.10+ where AppArmor
can permit a distribution browser but deny an unprofiled binary even when
Python can create a user namespace.
