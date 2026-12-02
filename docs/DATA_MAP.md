# Data map

This describes this checkout's stores, not a hosted service. Paths are settings
names so an operator can find their own instance without publishing values.
Unless a row specifies expiry, there is **no automatic age-based deletion**.
Archiving a bot or conversation is not erasure. Backups and provider copies
survive deletion in the app.

| Store | Contents and location | Retention |
|---|---|---|
| Main database | SQLite at `SQLITE_PATH` (default `~/.open-dots/open-dots.db`) or configured PostgreSQL. Bots, threads, prompts, answers, tool inputs/results, approvals, saved permission rules, task boards, schedules, routines and run receipts, teams (name, lead, display position; up to twelve per owner), team jobs/rooms (each recording the team it belongs to), notifications, needs-you state, webhook receipts, connector grants/outcomes, community MCP configuration, onboarding, reminders, preferences, contact aliases and social drafts. | Until relevant deletion/reset; many audit/setting records have no separate delete UI. Operator database lifecycle applies. |
| Saved credentials | Encrypted `user_credential` rows, engine configurations, connector connection bindings, optional provider/Telegram/Boat keys. Decryption uses `TOKEN_ENCRYPTION_KEYS`. Credential files are not the same as encrypted records. | Until forgotten, disconnected or instance deletion; revoking a provider grant is separate. |
| Owner authentication | Main DB: password hash, hashed browser/device tokens, CSRF/session metadata and hashed pairing codes. Browser cookie stores the session bearer secret. | Browser sessions renew at 30 days with a 180-day maximum age; pairing codes expire after 5 minutes. Devices can be revoked. Expiry invalidates access, not guaranteed immediate physical row erasure. |
| Phone access | `phone-access.json` beside `SQLITE_PATH`: verified Tailscale DNS name, chosen HTTPS port, loopback target and enabled flag; no auth keys. Tailscale stores its own network/Serve configuration. | Until operator removal; Turn off removes only the owned proxy handler and disables the saved address. Pairing/session expiry follows Owner authentication above. |
| Telegram alert state | `AppSetting` rows: delivered approval card IDs, notification cursor, update offset and last owner redirect timestamp. Existing Telegram-origin chat history remains in the main database. Incoming media is not downloaded. | Until instance/setting deletion; redirect timestamp enforces one reply per minute across restarts. |
| Offline website | Service worker Cache Storage holds only `offline.html`, a public explanation. No API replies, attachments or chat pages are added. | Replaced on worker version update or browser storage removal. |
| Installer configuration | `CHIEF_CONFIG_DIR/server.env`, default under the owner's XDG configuration directory, mode 0600; generated encryption/hook keys, paths, settings. `start.sh` and optional user systemd unit contain startup paths. | Until owner removal. Reinstall preserves `server.env` and connector secrets. Back up keys separately. |
| Folder choices | Existing agent `workspace_path` and thread pinned path in the database; up to eight recent canonical paths in browser local storage `chief.recentFolders`. Directory listings are transient names/access metadata, never file content. | Agent/conversation lifecycle; recents remain until browser storage removal. Folder selection and bot deletion never delete the chosen workspace. |
| Browser tab hand-off ([extension](EXTENSION.md)) | Server memory only, never the database: hand-off id, extension session id, bot id, tab id, page title, site (scheme, host and port) and the role and label of each element in the latest snapshot. The paired extension is an ordinary `auth_session` row with scope `browser_tab` (hashed token). In Chrome, `chrome.storage.local` holds the Chief address, the device token and the current hand-off. Page text a bot reads, and the site, element and text of each approved action, are stored with the conversation as tool results and approvals. | A hand-off ends on take back, tab close, leaving the site, revocation, 150 seconds without the extension, 8 hours, or server restart; an ended one is listed for 15 minutes, then forgotten. The device row lasts until revoked or expired. Conversation records follow conversation deletion. |
| Local browser controls | `agent.local_browser_enabled`, global `AppSetting.LOCAL_BROWSER_ENABLED` and setting audit records; `thread.browser_origins` exact scheme/host/port grants. Approval input stores the broker-observed origin. | Settings persist until changed; origin grants follow conversation deletion. |
| Chromium sandbox probe cache | App computer data root `browser-profiles/.sandbox-probes`: a boolean decision keyed by a hash of invoked/resolved binary paths and version, with per-key lock files. Probe profiles are temporary and removed immediately (in snap app data for snap browsers). No page or browser diagnostic text is stored. | Reused across turns and backend restarts for the same binary version; removed with app data. |
| Local Chromium profiles | App computer data root `browser-profiles/agent-<id>`, or, for snap browsers, `~/snap/<snap name>/common/chief-of-noumenon/browser-profiles/agent-<id>`, mode 0700: cookies, cache and website state. Debug port/socket metadata and per-turn origin permits are private transient files. No owner-profile import or password saving. Live frames are transient. | Profiles survive ordinary close and turns; clear-browser-data and bot deletion remove that bot’s profiles from both locations, including previous snap selections. Normal turn shutdown closes processes and removes runtime sockets/permits. Backups and crash remnants follow operator lifecycle. |
| Workspace and bot notes | `LOCAL_WORKSPACE_ROOT/agents/<id>` by default, or the bot's selected external workspace. Files, `MEMORY.md`, topic notes and working artifacts; skills/templates also come from configured project and user locations. | Until explicit file deletion/reset. External workspaces are not automatically erased with a conversation. |
| Memory state | `memory-state` beside the attachments directory: journals (`journal/<id>.ndjson`), proposals, upkeep, settings and pending capture state. | Until memory deletion/reset or operator cleanup; bounded reads do not imply retention expiry. |
| Workspace Jobs | Main DB: `workspace_job` plans, goals, turn links and outcomes; thread `turn.started` events also record the job ID, planning/execution phase and goal for conversation display (the engine prompt remains intact); `workspace_job_file` full before/after metadata, hashes and durable undo intents/results. Private `job-checkpoints/<job id>/<sha256>` beside the attachments directory stores deduplicated original content, never in the workspace. | Content is removed on Accept, completed Undo, or after 30 days by scheduled cleanup. Manifest/result metadata follows database lifecycle. Lock files contain no content. |
| Attachments | `ATTACHMENTS_DIR/<thread>` (default `~/.open-dots/attachments`): uploaded files, metadata and transcripts. Attachment text/images may enter prompt history. | Removed with thread attachment cleanup; copies in prompts, exports and backups remain. |
| Decision log | Monthly local records under `DECISION_LOG_DIR`, default `~/.open-dots/decisions`: approval and action audit summaries. | Whole months older than `DECISION_LOG_RETENTION_DAYS` (default 180) are pruned, checked at most hourly on writes. |
| One-tap / Composio | Sub-processor Composio stores app sign-ins and processes bot app requests/results. The existing encrypted `user_credential` row holds the project key, installation user ID and session ID. Exact bot account grants remain in the main DB. Return origin and hosted link live transiently in the browser/request. | Project key until removed; remote sign-ins until disconnected/revoked under Composio/provider retention. Removing the project key alone does not revoke remote accounts. |
| Local connector | `CONNECTOR_DATA_DIR/connector.db`: connections, encrypted provider credentials, OAuth and API-token/tenant metadata. `.secret.key` and `.admin_token` are owner-only files beside it. Default directory is `~/.local/share/chief-of-noumenon/connector`; installer uses its configuration data directory. | Until connection/token deletion or owner removal; provider copies and grants must be handled separately. |
| CLI engine account and history | The official CLI's own home/config folders: login tokens, configuration, native conversation sessions and CLI logs. The app calls status/logout commands and does not parse login files. | CLI-controlled; removing an app conversation does not erase native sessions or sign out. |
| Antigravity runtime/profile | `antigravity` beside the SQLite path, including downloaded runtime and private UUID account profiles. Encrypted engine config references the selected profile. | Account removal/switch cleanup governs profiles; external Google grant revocation is separate. |
| Computers and browser state | `~/.open-dots/computers` (desktop/tenant data root when applicable), per-turn permits and screen state; Docker container writable layers, workspace mounts and persistent browser profiles. Optional Boat computers live at that provider. Native desktop uses the person's existing desktop/browser. | Computer permits expire after 15 minutes and are cleaned on close; browser sessions survive stop/start but not recreate. Computer deletion and provider lifecycle govern other copies. |
| Transient execution | Private temporary directories: MCP request/reply mailboxes, egress sockets, per-tool `/tmp`, temporary images and audio. Engine PID records under `ENGINE_PROCESS_DIR` or beside SQLite allow orphan recovery. | Normal turn/process shutdown removes transient files. Crashes can leave artifacts; operator cleanup/recovery applies. |
| Browser voice typing | With `VOICE_BROWSER_SPEECH=true` (default), supported browser speech recognition sends microphone audio to the browser maker. Google is the processor for Chrome; other browsers decide their own processor. Live text enters the draft and sent text enters conversation history. | Browser processor retention applies to audio; drafts and conversations follow their respective retention. `VOICE_BROWSER_SPEECH=false` keeps all chat voice processing on the computer using local transcription. |
| Voice chat with one bot | Each spoken sentence is posted to local transcription like a microphone recording and its temporary file is removed. The text is a normal conversation message whose `turn.started` event carries `spoken: true`. A `voice.chat.ended` event holds `duration_seconds`, `spoken_messages` and a fixed `reason`. Replies are spoken by an on-device browser voice only. Browser speech recognition is never used. | No audio is kept. Messages and the card follow conversation retention. |
| Voice/model caches | Temporary voice files are removed on success/failure; Whisper models cached under `whisper-models` in the voice data folder. Model downloads go to their distributor. | Models remain until deleted; resulting transcript follows conversation retention. Optional cloud transcription sends audio to the selected service. |
| Browser storage | Local storage: drafts, reactions, unread timestamps, profile/engine choice cache, theme, language and the browser voice privacy notice acknowledgement (`open-duet:browser-speech-notice`) and the voice chat's chosen voice and speed (`chief.voiceChat.speech`). Authentication cookies; paired clients hold device tokens. | Until cleared, signed out where implemented, or browser/profile removal. Clearing server history does not clear every browser cache. |
| Desktop profile | Desktop application data: profile DB/files, encrypted account/device material, local preferences, optional Boat key, logs and update downloads. Legacy account support is a separate third-party service. | Desktop reset/delete and OS application-data removal; CLI sign-ins and external computers remain separate. |
| Backups and exports | `backups` beside SQLite by default; migration backup copies, downloaded history/files, operator snapshots. Backup archives can contain clear conversations, notes and workspace files; encryption keys and CLI sign-ins are not included by the built-in backup. | Operator-managed, no automatic global expiry. Delete every copy separately. PostgreSQL needs its own backup tooling. |
| Logs and in-memory caches | Backend/connector stdout/stderr, systemd journal/proxy logs, engine error tails, short-lived status/catalog caches, OAuth state, login rate limits and event subscribers. | Memory ends with process lifetime or cache expiry; file/journal retention is operator-controlled. Errors can contain submitted data; keep logs private. |

The installer places application data and secrets outside the checkout. Default
legacy paths and explicitly chosen external workspaces may still be elsewhere.
Inspect configured path names, computer volumes, client profiles and backups
before claiming to have erased an instance. Disk deletion is not secure erasure.

Conversation cards use existing thread `Event` rows (`chat.card`,
`chat.card.answered`, and `user.message` for an explicit connect request).
Call cards (`prepare_call`) store a normalized phone number, name, purpose, talking points and optional details; the owner opens a `tel:` link and calls himself. Only an explicit outcome answer starts a bot turn. Chat cards are not mirrored to Telegram.
They store bounded question text/options, a catalog provider/name, a random card
ID and a person's answer. Reconnect cards also store the original integration, exact account ID and target bot ID; answering rechecks owner, target, active account and grant. They contain no API keys, OAuth client fields or tokens.
They follow the conversation's deletion/export lifecycle. A question answer is
also the next turn's person message. Greeting and one-time brief-offer markers
are owner-scoped `AppSetting` values; deleting a conversation does not reset them.
The deterministic greeting makes no model call. Daily brief activation uses the
existing routine and schedule rows. Google client configuration is shared across
Gmail and Calendar in the local connector's encrypted store; fields live briefly
in the form's memory, are cleared after sign-in begins, and are never saved in
browser draft storage. The sign-in tab holds the provider's own session.


Granted Gmail detail reads: the connector projects MIME messages before credential
cleaning. It keeps at most 30 messages and 12,000 plain-text characters per message,
with bounded MIME depth and part count. It drops HTML, raw MIME and attachments
(including base64 attachment data); HTML-only mail reports that no plain-text body
is available. Bodies are untrusted tool data returned only when the live bot turn
bridge has checked its Gmail read grant and consumed its read authorization.
Background briefs do not opt into body text. Mail input/output content remains
excluded from connector audit summaries. Text used by an engine can appear in its
conversation history under the existing history retention/export controls.

Engine replay reads at most the latest 2,000 events and labels omitted older
history; full transcript access and exports retain their existing scope. Note-file searches
and note loading run outside the request event loop, as does connector cleaning.


Guided bot tests store `agent_test` rows in the main database: owner and bot IDs,
lead conversation ID, bounded suggested/accepted sample task, required and
missing app provider IDs, a settings revision hash, test conversation and turn
IDs, review status and creation/completion times. Test answers remain in the
ordinary turn/event history; result cards contain the test and bot IDs. Connect cards also identify the
local connector or Composio integration, without account credentials. No
credentials or copied app grants are stored in a test. A correction is a normal
person message in the lead conversation. Test prompts and results are sent to
the chosen engine under the normal conversation rules. Startup reconciliation
settles saved turns without rerunning them. Deleting the bot or either linked
conversation cascades its test rows; deleting a bot keeps its conversations and
card history under the existing retention/export lifecycle. Backups retain
their own copies. Keep records readiness only; routine activation remains a
separate routine write.

## Pages

[Pages](PAGES.md) a bot builds are stored in the main database. `page` holds the
owner and bot IDs, the title (1 to 120 characters, the bot's or the owner's
text), the newest version number and its size, `interactive` (a boolean, off by
default: whether the owner allowed this page's scripts to run; only the owner's
own session changes it, never a bot), the ID of the conversation the page was
first made in, and created/updated times. `page_version` holds the page
ID, version number, the HTML (at most 512 KB, exactly as the bot wrote it), its
size, the creation time, who made it (`bot` with the turn ID, or `owner` with the
version restored from). Only the last 10 versions of a page are kept; older ones
are deleted when a newer one is saved.

Page HTML is model-written content and may contain anything the bot knew when it
wrote it, including text from connected apps the bot could read. It is returned
only to the owner's signed-in session (and to a paired chat device, which can
already read conversations) as JSON data, and is never sent to a third party by
this feature: a page has no public link, and the frame it is shown in has no
network. The bot's engine receives a page's HTML when the bot reads its own page
with `page_read`, under the normal conversation rules for that engine.

Conversation events (`page.saved`) and approval rows for page tools hold the
page ID, title, version, size and a SHA-256 digest, never the HTML. Deleting a
page deletes all its versions. Deleting a bot deletes its pages and versions;
its conversations and their page cards stay under the existing retention and
export lifecycle. Database backups retain their own copies. "Download .html"
writes a file to the device that asked for it; that file is outside this app's
control. The write-rate counters live in server memory only.

## Script routines

[Script routines](SCRIPT_ROUTINES.md) are stored in the main database.
`script_routine` holds the owner and bot IDs, the name (the bot's text, at most
80 characters), the approved schedule, time zone, network flag and time limit,
the ID and SHA-256 of the one approved version, whether it was tested, the
switch, a pause reason, the next and last run times, the count of failures in a
row and the totals of runs and of runs that woke the bot.
`script_routine_version` holds, for a routine, the approved version and at most
one waiting proposal: the script (at most 64 KB, exactly as written), its
SHA-256 and size, the schedule, network flag and time limit it was proposed
with, the bot's explanation (at most 2,000 characters), who made it (`bot` with
the turn and conversation IDs, or `owner`) and when it was created and approved.
Approving a version deletes the previously approved one; rejecting a proposal
deletes it. `script_routine_run` holds the trigger (schedule, Run now or Test
run), state, start time, duration, exit code, the output (standard output and
error, at most 64 KB), whether it was cut, the SHA-256 of the script that ran,
where it ran, whether a bot turn was started and its conversation ID, the number
of notes sent, and an error sentence. Only the last 50 runs of a routine are
kept.

A script and its explanation are model-written content. A run's output is
whatever the script printed: it can contain anything the script read in the
bot's workspace folder. Scripts and output are returned only to the owner's
signed-in session (and, to read, to a paired chat device) as JSON data. When a
run wakes the bot, up to about 8,000 characters of the output are sent to that
bot's engine as part of the turn's message, under the normal rules for that
engine; a `NOTIFY:` line (at most 300 characters) is stored in the notification
feed and copied to Telegram if that is set up. A script that was approved with
network access can send what it reads to public web addresses; one without
cannot reach any network.

The script receives no credential: its environment holds only `PATH`, `HOME`,
`LANG` and `TZ`, and the app's database, settings and connected-app tokens are
not in its box. Conversation events (`script_routine.proposed`) and the record
of a tool call hold the routine ID, name, size, line count, network flag and
SHA-256, never the script. While a script runs, a private read-only copy exists
in a temporary folder outside every workspace and is deleted when the run ends.
Deleting a script routine deletes its versions and runs. Deleting a bot deletes
its script routines, versions and runs; conversations a run started stay under
the existing retention and export lifecycle. Database backups retain their own
copies. The proposal-rate counters live in server memory only.

## Away summaries and browser Web Push

- `owner_activity`: one row per `auth_session`, with runtime owner id, last
  interactive activity, the most recent away-window start/end, and dismissal.
  This is separate from authentication last-seen; polling never updates it.
  No conversation content is copied. Session deletion cascades to this row.
- `push_subscription`: owner and session ids, HTTPS endpoint capability URL,
  SHA-256 endpoint digest, browser P-256 public key and authentication secret,
  creation/last-success timestamps and failure count. Treat the endpoint and
  auth secret as private. APIs return metadata, never endpoint URLs or keys.
  Device removal, revocation/expiry upkeep and 404/410 responses delete them.
- `push_delivery`: unique subscription/event receipt, kind, app-relative link,
  timestamps, attempts and status. No source body, message or file data. Receipts
  expire after seven days; pending messages expire after 24 hours and five tries.
  Removing a subscription deletes its receipts.
- `application_setting`: the owner-keyed `chief.v1.<owner hash>.attention` value
  holds the away threshold, kind switches, quiet-hours bypass and VAPID contact.
- `web-push-vapid.pem`: server P-256 signing key beside
  `notification-preference.json` in the configured app data directory (desktop
  profile data, configured SQLite directory, otherwise `~/.open-dots`). A data path inside the source tree is refused. Generated
  on first key request/send, file mode `0600`; not a repository asset or log value.
  Back up it with the private app data if subscriptions should survive recovery.

Browser permission/subscription storage is managed by the browser. No new
conversation cache is added to the service worker. Push providers hold encrypted
payloads for at most the requested 24-hour TTL; their own service policies apply.

## Standing jobs

`agent_role` stores the owner/bot, bounded job configuration (title, duties,
time zone, working days/hours, check-in and report schedules, item bound),
Off/On/Paused state, two linked routine IDs, report conversation ID and the last
successful report cutoff. `work_item_run.role_run_id` links existing task
attempts to shared check-in executions; such attempts have no private routine
of their own. Existing task events contain short progress/status notes.
Routine run prompts store bounded task context; report outcome details store
the database count/item snapshot and cutoff. These prompts and summaries enter
the chosen LLM provider under existing conversation rules. No service is added.

Role/bot deletion removes the role, both routines, their run receipts and the
associated task attempt receipts. Task cards and activity notes remain with
receipt links cleared. Check-in/report conversations and Notifications follow
their existing retention; deleting a report conversation clears its role link.
Backups keep their independent copies. Presets store no app connections or
credentials and perform no work until the owner confirms On.
