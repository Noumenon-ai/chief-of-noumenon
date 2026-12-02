# Pages

A bot can build a **page** for you to read and use: a dashboard, a tracker, a
report, a checklist or a comparison. It opens beside the chat, the bot can
update it later (also from a routine or a job), and it stays on your computer.

Pages are private. There is no public link, no share action and no address at
which a page is served: this was not approved and does not exist in any form.

## Using it

Ask a bot for a page ("build me a tracker for the supplier quotes"). When it
saves one, the conversation shows a receipt line and a card with the page's
title and **Open**. After the bot updates the page, the earlier card says
**Updated below** and the newest card opens the newest version.

- Over 1100 px the page is shown large with the chat as a narrower panel beside
  it, so you can keep talking; the message box says **Message about (title)**.
- From 721 to 1100 px the page takes the conversation's place, with **Chat**
  and **Page** buttons to switch between the two. The page is not reloaded.
- On a phone the page is full screen with a close button. Escape also closes it
  while the focus is on the page's header; keys pressed inside the page stay
  inside the page, because the app listens to nothing from it.

**Library** (in the bot's header menu, in the tools drawer and in the page's own
header) lists that bot's pages with title, last update and size. There you can
open a page, rename it, delete it after a confirmation, and **Download .html**.
Deleting removes every version.

### Interactivity (scripts are off by default)

A page opens with its scripts **off**. Text, tables, images embedded in the page
and CSS work; filters, switches and live charts do not. Under the page's header
is the switch **Interactivity** with the line "Filters, switches and live charts
are off. Text and tables work."

Turning it on asks first, in plain words: scripts in this page will run in a
sealed frame that cannot reach your Chief or the internet, with one known gap (a
page with scripts could signal a small amount of its own content to an outside
server through WebRTC); turn it on only for pages you asked for. Turning it off
needs no question. The setting belongs to the page: it stays as you left it when
the bot updates the page and when you restore a version. The Library shows
which pages are interactive, and Download .html saves the file with the page's
current setting.

Only the owner's own session can change it. A bot cannot: no tool has such an
argument, and a new page always starts off. A paired chat device sees the state
and cannot change it.

The page keeps its last 10 versions. Choose a version in the page's header to
look at it; **Restore this version** makes it the newest one as a new version,
so nothing is overwritten.

## What a bot can do

Claude and Codex bots get four tools, in every turn of a bot (a chat, a routine
or a job):

| Tool | What it does |
|---|---|
| `page_create(title, html)` | Creates a page and returns its id |
| `page_update(page_id, html, title?)` | Replaces the HTML (and the title) as a new version |
| `page_list()` | Lists the bot's own pages |
| `page_read(page_id, offset?)` | Returns the current HTML, 60,000 characters per call |

Bots are told that pages open with scripts off, so a page must be useful without
JavaScript, with scripts as an enhancement.

A bot sees and changes only its **own** pages. Another bot's page answers as
"not found", whether that bot is in the same team, another team or no team. No
tool takes a bot id: the bot is always the bot of the running turn. The owner
sees every page.

Creating or updating a page is a local, reversible write of the bot's own
material, so it follows the conversation's approval mode exactly as a
workspace file write does:

| Mode | A page write |
|---|---|
| Plan | Refused, on the record |
| Accept edits | Allowed, on the record |
| Ask first, Approve for me | Waits for your answer on a card |

The card names the title, the size and a SHA-256 digest of the HTML; it does not
show the HTML. One answer covers one save. "Always allow" does not exist for a
page write. Reading and listing need no answer and are logged. A routine or a
job uses the same tools under the same rules and nothing more.

Limits, enforced on the server: a title of 1 to 120 characters without line
breaks; HTML of at most 512 KB (UTF-8); at most 200 pages per bot and 2000 per
owner; at most 20 page writes per bot per minute and 120 owner changes per
minute (counted in memory, per server process). Refusals that need no person
(a size, a count, another bot's page) are made before you are asked.

Engines other than Claude and Codex do not get the page tools.

## How a page is isolated

Page content is written by a model. It is treated as untrusted from the moment
it arrives to the moment it is shown.

- **Stored and returned as data.** The server validates sizes and shapes and
  stores the title and HTML exactly as given. It never renders, parses or cleans
  the HTML. The API returns it only to a signed-in session of the owner, only as
  a string inside a JSON body (`application/json`, `nosniff`, `no-store`). No
  route serves a page as a document.
- **Never in the app's own document.** The web UI shows a page only inside a
  sandboxed `<iframe>` loaded through `srcdoc`. With Interactivity off (the
  default) the attribute is `sandbox=""`, with no token at all: no script of
  the page runs, whether an inline script, an event handler attribute, an
  `<svg onload>` or a `javascript:` link. With Interactivity on it is exactly
  `sandbox="allow-scripts"`. In both modes there is no `allow-same-origin`, so
  the frame has an opaque origin: no cookies, no storage and no reach into the
  app. Without `allow-top-navigation`, `allow-popups`, `allow-forms`,
  `allow-downloads` and `allow-modals` it cannot move the app, open a window,
  post a form, download a file or show a dialog. The frame also carries
  `referrerpolicy="no-referrer"` and a `csp` attribute.
- **No network.** The document given to the frame is written by the app. Its
  first element in `<head>` is this policy, and the page's HTML is placed in
  `<body>` after it:

  `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'; connect-src 'none'; frame-src 'none'; webrtc 'block'`

  With Interactivity off, `script-src` is `'none'` instead. `webrtc 'block'` is
  extra hardening in both modes: a browser that knows the directive refuses peer
  connections, and one that does not (Chromium at the time of writing) ignores
  it. With Interactivity on, inline scripts and styles work, so filters, switches
  and charts drawn in code work. Remote scripts, styles, images, fonts and media, `fetch`,
  `XMLHttpRequest`, WebSocket, EventSource, beacons, workers and forms do not.
  A Content-Security-Policy `<meta>` or a `<base>` that the page supplies is
  removed (and would be ignored anyway).
- **No navigation.** A sandboxed frame may still navigate itself, and a policy
  inside a document does not decide where that document goes next; the
  embedding document's `frame-src` does. So there are two frames: the app's
  frame holds a small trusted shell with the same policy and no script, and the
  shell's frame holds the page. The shell's `frame-src 'none'` refuses every
  navigation of the page (a script, a link, a refresh tag) before a request is
  made.
- **Links are inert.** With Interactivity on, a click on a link shows its
  address as text inside the frame and goes nowhere (a small helper script the
  wrapper adds). With it off there is no helper script: links do not take the
  pointer, and a link followed by keyboard is refused like any navigation, which
  leaves an empty frame until the page is opened again. Both are conveniences,
  not boundaries: a page that removes them still cannot navigate.
- **No channel to the app.** The app listens to nothing the page says. There is
  no `postMessage` protocol, not even for sizing: the frame fills its panel.
- **Download** builds the file in your browser from the JSON data, with the
  policy of the page's current setting as the first element of `<head>`.
- **Titles** are text everywhere: escaped in the wrapper and rendered as text by
  the app. A title or a page cannot change how the app behaves.

`frontend/tests/pages.browser.mjs` opens a hostile page in the real frame in
Chromium. With Interactivity off it proves that no script runs at all (inline
script, `<body onload>`, `<svg onload>`, an image handler, a click handler, a
`javascript:` link, a refresh tag), that the page therefore never creates an
`RTCPeerConnection`, that nothing reaches the network, and that the page's text,
table and `<noscript>` content are shown. It then turns the switch on as the
owner would and, with Interactivity on, proves: it cannot read `parent.document`, the app's
`localStorage`, `sessionStorage` or cookies; `fetch`, `XMLHttpRequest`,
WebSocket, EventSource, `sendBeacon`, remote `<img>`, `<script src>`, `<link>`,
`@import`, fonts, media, frames, workers, dynamic `import()` and a form post make
no request (every request the browser attempts is recorded, and none comes from
the frame, to another site or to the app's own origin); `top.location`, parent
navigation, self-navigation, a refresh tag and `window.open` do nothing; no
dialog, popup or download appears; and an inline script still runs a filter.

### Known limits

- **WebRTC, with Interactivity on.** Chromium does not enforce the
  `webrtc 'block'` directive, and no sandbox flag covers WebRTC (ICE and STUN).
  A page whose scripts run could therefore signal a small amount of its own
  content to a server of its choosing. This is why scripts are off by default
  and why turning them on says so. With Interactivity off there is no script and
  so no WebRTC. A page holds only what its own bot wrote into it, and nothing of
  the app, the owner's session or other bots.
- DNS prefetch is outside what Content-Security-Policy controls and was not
  tested, in either mode.
- The proof is for Chromium. Firefox and Safari enforce the same sandbox and
  policy rules, and were not run.
- The approval card for a page write shows the title, size and digest, not the
  HTML. You approve a save of something you have not read; what protects you is
  the frame, not the review.
- A downloaded `.html` file is an ordinary file on your disk. Opened from disk
  it keeps the policy (no network loads), but it is no longer inside the app's
  sandboxed frame, and its links work.
- Rooms do not show page cards; a page a bot saves during a room turn is in its
  Library.
- The rate limits are kept in memory per server process.

## Paired devices

- A device paired for **chat** (also files and manage) may list and open pages
  and look at kept versions. It can already read every conversation, and the
  phone needs it to show a page full screen.
- Renaming, restoring, deleting and the Interactivity switch need the owner's
  admin session.
- The **assistant** (MCP client) and **browser extension** credentials reach no
  page route.

## Data

Two tables in the main database (migration `c3f7a9e2d415`): `page` (owner, bot,
title, newest version number and size, `interactive` (off by default, set only
by the owner), the conversation it was first made in, created and updated times) and `page_version` (page, version number, HTML, size,
created time, `created_by` "bot" with the turn id or "owner" with the version
restored from). Only the last 10 versions of a page are kept.

Deleting a bot deletes its pages and all their versions, like its notes and
skills; its conversations stay, and their page cards then say the page was
deleted. Deleting a page deletes its versions. Page HTML is never copied into a
conversation event or an approval: those hold the title, version, size and a
digest. See [the data map](DATA_MAP.md#pages).
