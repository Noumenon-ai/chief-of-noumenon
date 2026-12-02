# Security and reporting

Live Linux checks on 2026-11-04 demonstrated login-folder isolation through
shell commands, file tools and path traversal on the tested Claude Code and
Codex versions while normal workspace work remained possible. This is not a
claim about every future engine version. See [PROVEN_APPS.md](PROVEN_APPS.md).

Report a suspected vulnerability privately to [PLACEHOLDER: security contact
and reporting channel]. Include affected version, reproduction steps using
synthetic data, and expected/observed behavior. Do not include real credentials.
The operator must replace this contact before release.

## Threat model

One trusted owner operates the instance and chooses engines, workspaces,
providers and tools. Untrusted messages, web pages, app responses, files and
model output can contain prompt injections. We aim to prevent those inputs
from granting their own permissions or reading backend/provider credentials
through model-invoked tools. The OS, administrator, backend, installed engine
binaries and approved tool implementations remain trusted.

## Boundaries implemented

The owner passphrase, scoped device sessions, CSRF checks and loopback/default
host policy protect the API. Saved provider keys are encrypted with
`TOKEN_ENCRYPTION_KEYS`. Backend mailboxes hold connected-app credentials,
computer access and approval authority outside the engine. Actions pass through
the durable approval gate; plan mode rejects workspace mutation and saved
command rules remain scoped. Unknown external-write outcomes require a new
person decision before a retry.

On Linux, enabled bubblewrap turns use explicit mounts, private process and
temporary namespaces, and optional public HTTP(S) egress filtering. Failed
preflight does not retry unboxed. Claude native tools, including native web
fetch, are disabled with `--tools ""`; native settings/hooks are restricted.
Workspace operations use a separate backend-launched sandbox with a synthetic
home, no login mount, no provider-key environment and no owner-added path
grants. The engine sees an empty workspace at its normal working path so it
cannot auto-load model-written hooks or context-file symlinks. Selected skills
and memory still arrive through the app's context and mailbox mechanisms.

## What is not protected

A bot with internet access can send out anything it can read. Public egress
filtering is not data-loss prevention or a provider-only allowlist. Do not put
secrets in workspaces, prompts, memory, attachments or computer/browser sessions.
An allowed shell command can read all exposed workspace files and runtimes.
Approving it is not proof that it is safe.

The engine process itself retains its login folder and refresh ability; a
compromised CLI, trusted runtime, kernel or host administrator is outside this
boundary. Mailbox responses, engine transcripts and provider responses can
contain private information. The app does not promise protection from a CLI
that exposes internal state through a future native tool or extension.

Codex's protected adapter selects a generated `con` permission profile: root
access is denied, minimal/runtime/resolver paths are readable, and only the agent
workspace is writable (read-only for plan). Whole homes, CODEX_HOME, application
data, connector data and computer state are not granted. A native `codex sandbox`
preflight uses an app-created login canary, removes it afterwards, and fails closed.
Successful results are cached by version, workspace and exact profile. Each turn
uses a fresh app-server and selects the same named profile on start/resume and
turn start, without legacy sandbox overrides. See [the exact contract](ENGINES.md#codex).

Startup overrides disable inherited MCP servers, plugins, apps, hooks, host skill
discovery and web search. Only app-mounted MCP servers are attached to the thread.
Their shims run beside the trusted engine with credential-free launch descriptors;
connected-app credentials remain in backend mailbox handlers. This does not make
these unboxed shims safe against a compromised engine or malicious trusted code.

Untrusted approval policy and the user reviewer remain active in every protected
mode. Outside-workspace patches, grant-root requests and explicit command
permission expansions are denied without cards. Workspace edits and ordinary
command approval requests use existing cards and rules. Codex may run safe
commands without approval; the native sandbox, not the card, must deny login
reads. Completion after denial and successful unapproved patches stop the engine.
The event monitor cannot reverse effects or restore confidentiality after a read.

This does not sandbox the Codex process itself or prove that every future native
tool honors the command profile. Engine-level config/context reads and secrets
in the inherited environment remain outside the command filesystem boundary.
A CLI regression that drops permissions on resume must be caught by dispatcher
live tests as well as profile-response checks. Local help/schema and fake-engine
checks do not establish that guarantee. The optional HTTP egress gate cannot wrap
Codex's native sandbox: native networking is disabled when that gate is enabled;
otherwise network access is unrestricted with resolver reads allowed.

With sandbox protection explicitly disabled, legacy Codex/ACP/native desktop
behavior is not credential isolation. Do not disable it to claim release
readiness. ACP engines retain their differing native-tool policies and have not
received this split.

Browser sessions and native desktop control can act as logged-in users. App
permissions do not block visits to an app's website. External providers, prompt
correctness, account terms, malicious approved tools, backups, physical disk
access, availability attacks and multi-tenant hostile hosting are not secured
by approval cards. This is a single-owner system, not a hardened public service.

Keep the service behind TLS for remote access, keep default loopback/private
connector settings, restrict workspace contents, update trusted binaries, and
review [engine limitations](ENGINES.md) and [data retention](DATA_MAP.md).

## Private phone access and installable website

`/api/v1/phone/{status,on,off,pairing-code}` are POST endpoints requiring the
single server owner's admin session, JSON, the existing cookie CSRF check and
a shared per-process limit of 20 requests per minute. Hosted tenants, chat
sessions and anonymous callers cannot manage access. There is no user-supplied
command, host, port or target. The CLI uses subprocess argument lists, no shell,
closed stdin and a 12-second timeout per command. Tool errors redact keys and
URLs. No Tailscale auth key is requested or stored.

The listener remains loopback. Serve exposes only a private HTTPS proxy; no
Funnel or public/LAN binding is created. The app reads the current configuration,
reserves a free port from 443/8443/10000, records ownership, and removes only its
matching root handler. An externally changed entry is never removed. External
concurrent Serve edits remain outside the app's lock; do not edit this same
configuration concurrently. A Funnel entry is not recognized as private access.
The Tailscale personal account and network rules control device reachability.

Only the exact verified Self.DNSName is added to trusted hosts, never `*.ts.net`.
The standard same-origin checks and trusted-loopback proxy handling provide
HTTPS cookies and CSRF over that address. The ownership record persists the
verified name across restarts and is rechecked on phone-page operations. Turn
off disables advertisement and trust for that entry; revoking paired sessions
remains a separate operation in Devices.

QR codes use the existing hashed, five-minute, single-use pairing store and
put the code in the URL fragment, which never reaches an access log. The browser
removes it from history before redeeming. Pairing responses are not cached.
Phone codes grant Chat, including chat/attachments/approval answers; only
browser voice transcription was added to that scope. It still requires CSRF,
bounds audio size and rejects hosted tenants and autonomous assistant sessions.
Voice chat adds one more Chat route, `POST /threads/{id}/voice-chat`, which
stores the length of a call that ended: three bounded values and nothing else
(unknown fields are refused), for the same people who may transcribe, on their
own conversation only. A message may carry `spoken: true`; it is a label, is
ignored from an assistant credential, and changes nothing about approvals. A
spoken message is refused like any other while an approval waits, and unlike a
typed one it never answers an outstanding question card.
Phones do not gain administration or live computer control through pairing.

The service worker caches only the public offline explanation. It never caches
chat pages, API replies, attachments, audio or file downloads. Existing browser
drafts/local storage still follow DATA_MAP.md. Telegram receives alerts and
approval decisions only; owner messages cannot start turns or download media.

## Conversation cards

Question, connection and daily-brief suggestions are data, not authorization.
Claude, Codex and local engines that support tools receive bounded schemas for
`ask_question`, `suggest_connect` and `offer_daily_brief`. Engines without tool
support ask in plain text. Card tools are unavailable in autonomous, draft,
media-review and restricted-origin turns. They cannot answer their own cards,
configure providers, grant accounts or replace an action approval.

The local catalog validates provider identifiers, including blocked-provider
policy, both when a card is created and when it is completed. Cards accept no
credential fields. Recognizable credentials are rejected from tool input and
redacted from durable tool/approval records. Google client fields use only the
existing owner-only configuration call, never thread events, model prompts or
application log messages. Request bodies must not be logged by an operator's
reverse proxy. Provider output and choice text remain untrusted text in the UI.

Answers check authentication, CSRF for browser sessions, thread ownership and
person scope. A question answer and its next turn commit together; repeated
answers cannot start another turn. Connecting and granting require owner access;
a connection receipt verifies the account and saved bot grant before continuing.
Brief installation creates paused templates. Only an owner's explicit tap enables
the morning routine at 08:00 in their time zone, in read-only plan mode. Existing
action approvals remain separate and cannot be answered through a question card.

Confined workspace read, glob and grep tools run without an approval card in Ask
mode too. Paths still pass the existing relative-path, descriptor-based no-follow,
symlink/hardlink and private-login-file guards. Writes, edits, shell commands and
outside-folder access retain their existing gates. A free read is not permission
to escape the workspace or read engine login material.


## Laptop folders and local browser

Folder listing/creation and local-browser settings, clear, stop and viewer
endpoints require the server-authenticated owner principal. All paired-device
bearers are refused, including admin bearers; browser mutations retain CSRF.
Directory paths are canonicalized before a common rule checks system roots,
app data/config (including CHIEF_CONFIG_DIR), private credential stores, browser
profiles and their ancestors/descendants. Directory creation accepts one bounded
name, opens parents without following links, and never overwrites an entry.
Trusted engine/runtime mounts and app-created default workspaces are separate
internal grants, not user-selected folders.

Local browser input cannot reuse desktop turn grants or routine grants. An
individual approval may save the exact broker-observed origin for that
conversation. A private, exact one-use permit carries that origin, and the broker
rechecks it at execution. Cross-origin iframe inputs require human takeover.
Reads do not grant input; plan mode refuses inputs. Password/verification fields
and prompt-dialog text require the owner. The live viewer shares the existing
lease and single-use tickets, and takeover blocks agent calls.

## Handed browser tab

The [browser extension](EXTENSION.md) is the one path into the owner's own
Chrome, and it is a separate boundary from everything above. Its paired
credential has the single scope `browser_tab`: it reaches the hand-off routes
and its own sign-out, and no other route; no other credential, including the
owner's session and loopback trust, reaches those routes. A `chrome-extension`
Origin is accepted only there, for the pairing exchange and for sign-out. The
extension asks Chrome for `activeTab`, `scripting`, `storage`, `alarms` and the
Chief address only, so it cannot see any tab the owner did not hand over.
Reads are free and logged. Each click and keystroke is one approval for one
action, spent before the command is sent; saved rules, turn grants, site
grants, Accept edits, engine reviewers and routine grants never apply, and
Plan mode refuses. Password, one-time-code and card fields are never read or
written, and a visible password field stops all input. The tab answers six
fixed operations; no script, selector or address can be sent to it. Everything
it reports is size-limited, validated and treated as untrusted page content.
A handed tab gives the bot whatever that site shows the owner: hand over only
a tab the bot may read in full.

The local Chromium profile is isolated per bot under app data, never mounted
as a workspace. The public HTTP(S) proxy blocks private/LAN, loopback, metadata,
link-local, reserved and multicast addresses, pins resolved addresses, and
rechecks redirects. It does not sandbox the browser process at OS level or
prevent sending data to public sites. The trusted host and Chromium binary can
access host resources; profile privacy is not protection against a malicious
host administrator or compromised trusted process. No normal browser cookies
or saved passwords are copied. Browser settings do not change shell/network
permissions of the bot’s other tools. See [browser behavior](BROWSER.md).

## Pages

A [page](PAGES.md) is HTML written by a model, so it is untrusted content with
its own boundary. The server stores title and HTML as text, never renders or
cleans them, and returns the HTML only to the owner's signed-in session as a
string in a JSON body; no route serves a page as a document, and no public or
shared address exists. The web UI shows a page only in a sandboxed `<iframe>`
loaded through `srcdoc`: an opaque origin with no cookies, storage or reach
into the app, and no top navigation, popups, forms, downloads or modal dialogs.
**Scripts are off by default**: the frame has `sandbox=""` and the policy says
`script-src 'none'`, so no script of the page runs. The owner can turn
Interactivity on for one page after a confirmation; the frame is then
`sandbox="allow-scripts"` with inline scripts allowed. That setting is a column
on the page that only the owner's admin session can change: no bot tool carries
it, a bot's update and a restore keep it, and paired devices can only read it.
The framed document is written by the app with a Content-Security-Policy as the
first element of `<head>` (`default-src 'none'`, inline style, inline script
only when interactive, `data:`/`blob:` images and media, `connect-src 'none'`,
`form-action 'none'`, `base-uri 'none'`, `frame-src 'none'`, and
`webrtc 'block'` as hardening for browsers that enforce it). The page sits in a second frame inside a trusted shell
carrying the same policy, because only the embedding document's `frame-src`
stops a frame from navigating itself. The app has no `postMessage` channel with
a page. Links are inert and show their address as text.

Bots use four tools scoped to the calling bot (the bot id comes from the running
turn, never from arguments); another bot's page is "not found". A page write
follows the conversation's approval mode exactly as a workspace file write:
Plan refuses, Accept edits allows, otherwise a card waits for the person. Each
call has its own approval row, spent before the write. Limits (title, 512 KB,
200 per bot, 2000 per owner, write rate) are enforced on the server. A paired
chat device may read pages; changes need the owner's admin session; assistant
and browser-extension credentials reach nothing.

Not covered: with Interactivity ON, WebRTC remains open. Chromium does not
enforce `webrtc 'block'`, so a page whose scripts run could signal a small
amount of its own content to an outside server; it still holds nothing of the
app or the owner's session. With Interactivity off (the default) no script runs
and this gap does not exist. DNS prefetch is outside Content-Security-Policy
and was not tested. The
approval card shows title, size and digest, not the HTML. The isolation is
proven in Chromium only (`frontend/tests/pages.browser.mjs`).

## Web Push and activity

Attention endpoints require the authenticated human browser/device session; the
owner and session are never request fields. Assistant credentials are refused.
Chat devices manage only their own subscriptions and see only events linked to
existing owned conversations. Shared preferences require admin. Cookie writes
retain CSRF. Subscription input is bounded; endpoint URLs must use HTTPS on 443,
without credentials or fragments, and every resolved address must be public.
Loopback, private, link-local, multicast, mapped IPv6 and reserved addresses are
refused. Delivery repeats validation, pins the selected IP and verifies TLS using
the original hostname. No redirects or environment proxies are used. Endpoints,
keys and payloads are never application log fields.

The scheduler worker encrypts RFC 8291 `aes128gcm` payloads with `http-ece` and
signs RFC 8292 VAPID with `py-vapid`, delivering with the existing httpx transport.
A durable unique event/subscription receipt prevents duplicate successful sends;
Topic coalesces retries, TTL is 86400 seconds, and approval urgency is high.
Only explicit 429/5xx replies retry, with bounded exponential delay (and bounded
Retry-After), at most five attempts and 24 hours. Transport uncertainty/crashes
after reservation are terminal to avoid duplicate delivery. 404/410 removes a
subscription. This favors at-most-once delivery over guaranteed arrival. A test
send queues work and is rate limited to one per device subscription per minute.
The request path never sends push traffic.

VAPID keys are created without following symlinks; non-regular files and hard
links are refused, a lock serializes first use, and permissions are enforced as
0600. To rotate: remove subscriptions through each device's Settings, stop the
backend, remove `web-push-vapid.pem` from app data, restart, then toggle push off
and on in each installed browser to create subscriptions for the new public key.
Keep the contact as a `mailto:` address; its default is `mailto:owner@localhost`.
Changing the contact alone does not rotate the key. Never put the private key in
source control, logs or browser storage.
