# Everyday features: search, attachments, workspace files, usage

Four small features that make daily use easier, plus a pass over the chat's
error and empty states. Each one works on SQLite and PostgreSQL alike and needs
no new tables: they read what the app already stores (threads, turns, events)
or keep files next to the database.

## Conversation search

`GET /api/v1/search?q=...` (chat scope).

- **What is searched.** Conversation titles, what the person wrote
  (`turn.started` events) and what the agent answered (`assistant.message`
  events). Tool output, approvals and typing previews are not searched.
- **How.** Every word of the query (up to 6) must appear, in any order and
  case, inside one title or one message: a portable `lower(...) LIKE` with
  escaped wildcards. Message text is read from the event's JSON with
  SQLAlchemy's JSON element access, which compiles to `json_extract` on SQLite
  and `->>` on PostgreSQL. No FTS index: a personal history is small enough
  for a scan, and one query path on both databases is easier to trust. A
  query under 2 characters returns nothing.
- **Filters.** `agent_id`, `since` / `until` (ISO dates, inclusive),
  `include_archived` (off by default), `limit` (1 to 100, default 40).
- **Paging.** `offset` (0 to 500) skips that many hits. The response carries
  `has_more` and, while it is true, `next_offset` to ask for next; a page can
  come back empty after a full last one. A conversation with any message hit
  never also shows its title as a hit, so pages come from one stable order.
  Hits beyond 500 are not reachable; narrow the query or the dates.
- **Result.** Newest first. Each hit names its conversation (id, title, agent,
  archived), where it matched (`title`, `user` or `assistant`, with the event
  `seq` and turn), when, and a snippet of about 160 characters around the
  first match with `highlights`: `[start, length]` pairs into the snippet, one
  per matched word occurrence. The UI marks them; it never renders the snippet
  as HTML.
- **UI.** A search box at the top of the conversation list. Typing waits a
  moment, then shows hits with the matching words marked; choosing one opens
  that conversation. Filters: archived, agent.

## Attachments and images

`POST /api/v1/threads/{id}/attachments` (multipart, field `file`) uploads one
file and returns `{id, name, mime, bytes, kind}`. `POST .../turns` takes
`attachment_ids` (up to 8). `GET .../attachments/{attachment_id}` returns the
bytes. All chat scope.

- **Storage.** A private folder outside every workspace:
  `<data>/attachments/<thread id>/<uuid><ext>` with a small `<uuid>.json`
  beside it (display name, type, size, sha256). `<data>` is
  `ATTACHMENTS_DIR`, else `~/.open-dots/attachments`, else the desktop data
  folder. Folders `0700`, files `0600`. The stored file name is always a fresh
  UUID plus an extension chosen from the type; the person's file name is only
  ever a display name (control characters and path separators removed,
  shortened).
- **What is accepted.**
  - Images: PNG, JPEG, GIF, WebP, up to 10 MB, and the bytes must start with
    that format's signature (a renamed file is refused).
  - Text: `.txt .md .csv .tsv .json .log .yaml .yml .xml .html .css .js .ts
    .tsx .py .sh .sql .toml .ini`, up to 1 MB, valid UTF-8 with no NUL bytes.
  - Anything else: 415 with the list above. Over a limit: 413. An empty file:
    400. A thread holds at most 200 MB of attachments (507 after).
- **To the engine.** Text files are added to the message as fenced blocks
  under their display names (every engine reads them). Images go only to an
  engine whose capability flags say `images`. Today that is Claude: the CLI
  gets one stream-json user message with text and base64 image content blocks.
  Sending an image to any other engine is refused before the turn starts:
  422 `images_unsupported`, "<Engine> can't read images. Remove the image or
  use an engine that can."
- **In the transcript.** The `turn.started` event carries the attachment list
  (never the bytes), so the user's message shows image thumbnails and file
  chips, after a reload too. The prompt stored on the turn stays what the
  person typed.
- **Composer.** Paste an image, drag files onto the chat, or pick with the
  paperclip. Chips show name and size with a remove button; an upload that
  fails says why and is not sent.

## Workspace files

`GET /api/v1/threads/{id}/files?path=` lists a folder of the conversation's
pinned workspace (for an agent's conversation, the agent's workspace).
`GET .../files/content?path=` previews a text file (first 256 KB) or an image
(up to 10 MB), whose bytes come from `GET .../files/raw?path=`.
`GET .../files/download?path=` downloads a file (up to 50 MB).
`GET .../files/zip?path=` downloads a folder, or the whole workspace when
`path` is empty, as a zip (at most 2000 files and 200 MB in total before
compression; over either is 413 `too_large`).
Needs the `files` scope (or admin): a paired chat-only device cannot browse files. The
zip stays admin-only.

Confinement, checked on every request:

- `path` is relative. An absolute path, a `..` part, a backslash, NUL or a
  drive prefix is 400 before the disk is touched.
- The workspace root and the target are both canonicalised (`realpath`); the
  target must be inside the root. A symlink that points outside (file or
  folder, anywhere on the path) is 403 `outside_workspace`; a listing skips
  such entries rather than show them.
- The file is opened with `O_NOFOLLOW` and its inode compared with the
  canonical path after opening, so a swap between check and open is refused.
- Secrets are never served, even inside the workspace: `.env` and `.env.*`,
  `.git/`, `.ssh/`, `.aws/`, `.gnupg/`, `.netrc`, `.npmrc`, `.pypirc`,
  `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*`, `id_ecdsa*`.
  Listings show them as `hidden` with no size; reading one is 403
  `secret_file`.
- Downloads are `Content-Disposition: attachment` with a safe file name,
  `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`.
  A listing returns at most 500 entries (`truncated` says so).
- A zip applies the same rules to every file in it: it holds only what a
  listing would show as a file (secret files, `.git/` and the other secret
  folders, links out of the workspace and special files are left out, with no
  error), each file is opened with the same `O_NOFOLLOW` and inode check
  (which also refuses a file whose folder was swapped for a link to a secret
  folder), and links to folders are not followed (a link loop cannot make it
  grow). Files and folders whose names are unsafe inside a zip (a backslash, a
  drive prefix, control or bidi/format characters, names that are not UTF-8)
  are left out too; the `X-Skipped-Unsafe-Names` header counts them. The zip
  is written to a temporary file that is deleted once it has been sent, or
  as soon as building it fails; a file that grows past the cap while it is
  being zipped stops the download with 413. Each request stages up to about
  200 MB in the system temporary folder and requests are not limited in
  number; the route is admin-only (the `files` scope does not reach it).

UI: a Files panel for the open conversation: folders, sizes, a text or image
preview, a download link, and **Download zip** for the folder being shown.

An assistant Markdown link to an absolute file path becomes a **Download**
action only when the path is inside that conversation's pinned workspace. The
app sends the relative path through the existing workspace download route, so
its permission, containment, symlink, secret-file and size checks still apply.
Paths outside the pinned workspace remain plain text; the app never opens a
`file://` URL from a message.

## Usage and cost

Engines report tokens and cost at the end of a turn when they know them
(Claude: input, output, cache read and cache write tokens, and cost in USD).
The turn stores exactly what was reported. Nothing is estimated.

- Each finished turn in the transcript shows its tokens and cost, or
  "usage not reported".
- A finished turn's `turn.completed` / `turn.failed` event carries the
  `usage` its engine reported (absent when it reported nothing).
- `GET /api/v1/usage?month=YYYY-MM` (admin; months and days in UTC): totals for the month, by
  conversation, by engine and model, and by day. A total counts `turns`,
  `reported_turns` and `unreported_turns`; `cost_usd` is the sum of reported
  costs and is null when no turn in that group reported one.
- `GET /api/v1/usage.csv?month=YYYY-MM` (admin): one row per turn of that
  month (time, conversation, engine, model, status, tokens, cost), with cells
  that start like a spreadsheet formula neutralised.
- UI: a Usage panel (month picker, totals, by conversation, CSV link), and a
  conversation total in the header.

## Errors and empty states

Every refusal a person can act on has a sentence that says what to do:
images to a text-only engine, a file too big or of the wrong type, search
with no results, an empty workspace, a month with no usage, and a turn that
failed with its reason.

## Not in this version

- Attached text files reach the engine only in the turn they were sent with;
  an engine that rebuilds context from stored history (OpenAI-compatible)
  sees the typed message, not the file, on later turns. Text inside attached
  files is not searched.
- SQLite's `lower()` folds ASCII only, so search is case-insensitive for
  ASCII letters; other scripts match case-sensitively there (PostgreSQL folds
  them).

- Ranking by relevance, stemming, or an FTS index.
- PDFs and office documents as attachments; images for Codex, ACP and
  OpenAI-compatible engines.
- Editing or deleting workspace files from the browser.
- Budgets, alerts or price tables for engines that do not report cost.


## Voice chat with one bot

A spoken conversation with one bot, in the website on a computer or a phone. It
is not a phone call: nobody is dialled, and no telephony or cloud speech service
is involved. The native phone app does not have it.

**Starting.** In a bot's conversation, with the message box empty, press **Start
voice chat** (the waveform button beside Send). The button is offered only when
a message could be sent. If this browser or sign-in cannot hold a voice chat, a
sentence says why instead of starting: the page is not on a secure address, the
browser cannot record, the server does not transcribe for this sign-in, or the
browser has no speech output. A refused microphone permission is also said in a
sentence.

**During the call** a call bar replaces the message box. It shows the state
(Listening, Thinking, Speaking, Reconnecting, Waiting for you on screen, Muted),
a level meter, the elapsed time, and Mute, Show transcript, Voice options and
Hang up. Escape hangs up. The conversation stays visible and keeps updating.
The call belongs to that one conversation: opening another bot, team or page
hangs up.

**Turn taking.** The browser measures the microphone level and decides when a
sentence has ended (`frontend/lib/voice-chat.ts`): speech must last 150 ms to
count, 0.9 s of silence ends it, less than 0.3 s of voice is dropped as noise,
and a sentence is cut at 60 s. The finished sentence is transcribed by the same
local service as the microphone button (`POST /api/v1/voice/transcribe`) and
sent as an ordinary message through `POST /api/v1/threads/{id}/turns`, marked
**Spoken** in the conversation. Empty and noise-only transcripts are dropped.
Words said while the bot is still answering are held and sent as one message
when it has finished.

**Speaking.** The reply is read aloud sentence by sentence as it is written, by
the browser's built-in speech synthesis. Only a voice the browser reports as
on this device (`localService`) is ever used, so the reply text is not sent to a
speech service. The voice follows the language of the reply (a Hebrew reply
uses a Hebrew voice). If the device has no such voice for that language nothing
is spoken: the call bar says so and the call goes on as hands-free dictation
with the reply shown as text. The chosen voice and speed are remembered in this
browser. Code, addresses, tables, tool output, receipts and cards are never
read aloud.

**Interrupting.** Speaking over the bot stops its voice at once. So that the bot
cannot answer itself, the microphone is ignored while its voice is playing
unless the level is at least 0.12 and at least three times the echo measured
from the speaker, for 0.25 s; nothing can interrupt during the first 0.3 s of
speech or for 0.4 s after it. An interruption whose transcript is the bot's own
words coming back is dropped. The browser's echo cancellation is also asked for.

**Approvals and cards.** Voice never approves, denies or answers anything.
While an approval, a question card or a connect card waits for you, the call
stops listening, says "I need your approval on screen" once, and goes on after
you answer with the controls on screen. Nothing said during the wait is
recorded, transcribed or sent, and a spoken message never answers a question
card on the server either.

**Ending.** When the call ends (Hang up, Escape, leaving, a lost microphone or a
lost connection) a **Voice chat** card with its length stays in the
conversation; the spoken turns are the ordinary messages above it. A dropped
connection is given 15 seconds to return before the call ends with that reason.
The card is stored by `POST /api/v1/threads/{id}/voice-chat` as three values
(`duration_seconds`, `spoken_messages`, a fixed `reason`), never audio or text.

**Audio is not kept.** A recording that is not a finished sentence never leaves
the page. A finished sentence is posted for transcription exactly like the
microphone button: the server writes it to a temporary file, transcribes it,
and removes the file on success and on failure. Only the resulting text is
stored, as the message.

Not verified by the automated tests: a real microphone, a real speaker, real
echo in a room, and Safari on iPhone (which may require a tap before it speaks).

## Audio and direct podcast media

Attach supported WAV, MP3, M4A, OGG, FLAC or WebM audio, or choose Audio URL for a
direct public media URL. The server advertises availability only when
`AUDIO_TRANSCRIPTION_API_KEY`, ffmpeg and ffprobe are available. It limits audio
to 25 MB and 20 minutes, validates its media format, and asks for explicit OpenAI
processing consent before uploading. Inaccessible pages and unsupported media
return errors instead of fabricated transcripts. The fetcher blocks non-public
addresses and validates every redirect, pins resolved addresses, and bounds
bytes, redirects and time.

The conversation stores original media and the returned transcript. The default
`AUDIO_TRANSCRIPTION_MODEL=gpt-transcribe` returns text without timestamps; the
UI labels timing unavailable instead of inventing it. An explicitly configured
legacy `whisper-1` route can return timed segments, but is supported only until
2027-02-26 according to the [OpenAI transcription guide](https://developers.openai.com/api/docs/guides/speech-to-text). Both remain until the conversation is deleted; temporary validation
files are cleaned after processing. OpenAI's retention policies also apply to
remote transcription. Cancel audio processing stops pending processing and
avoids storing partial output. Review the visible transcript before relying on
names, quotations or a summary; quality and timestamps still need live-provider
qualification. Transcript review turns have tools denied; request later actions
in a separate person-authored turn. Source playback and summary quality still
need installed-app checks. A configured server feature does not establish that
packaged desktop builds contain the required media executables.

## Provider sources in Today

With the lead agent's read access and connected accounts, Today shows bounded
inbox records from the last seven days and primary-calendar events for the
local day. Each source keeps IDs, links and timestamps; cancelled and all-day
events are labeled and overlapping timed events show conflicts. The snapshot
is capped at 30 records per provider and labels continuation/truncation as
partial coverage. Multiple accounts without an unambiguous selection are
unavailable rather than guessed. Source failures stay distinct from a quiet
inbox/calendar. A five-minute cache shows when providers were checked and is
invalidated for changed grants, owner, lead, timezone or day. These records
perform no external writes and do not themselves trigger attention alerts.
Live accounts and installed apps remain unqualified.

### Settings and personal details

General contains appearance, language, updates and the setup guide. Your day
contains the time-zone list, quiet hours, briefs and reminders. Advanced groups
contact aliases and post drafts and explains which app to connect first.
Settings navigation wraps on phones so every page stays discoverable.

A profile uses a display name chosen in the app, defaulting to “You”. The app
never reads a host git name, email or operating-system username for a profile.
It does not represent a local display name as an email account.

The old hosted tasks page redirects to chat. Local computer setup no longer
offers hosted Boat accounts. Apps puts connected accounts and bot access before
its searchable, categorized catalog. The chat engine label omits a model when
its actual identity is unknown. Full file paths remain in advanced fields or
hover descriptions; approval content and commands remain available for review.

Hebrew coverage now includes settings navigation, bot rail controls, file-panel
headings, known approval fields, app-picker controls and phone setup. Specialist
forms and some engine/provider status messages still use English. This includes
Apps and More tools, the bot editor and its Notes and Skills forms, routine and
planner editors, profile statistics, notification settings and advanced engine
configuration. Chat errors now offer a retry when the computer cannot be reached;
a failed notification save keeps the previous preference and reports the failure.

## While you were away and phone notifications

After 30 minutes without interactive activity on this browser or paired device,
returning to chat shows a dismissible **While you were away** panel if records
changed. Settings → Notifications changes the threshold from 15 to 1440 minutes.
The bell's Notifications link retains the most recent away window after dismissal;
Next and Previous show all entries, including the panel's **and N more** entries.

Activity has an explicit protocol: the authenticated UI sends
`POST /api/v1/attention/activity` when a visible page opens, returns to focus, or
receives trusted pointer/keyboard input, at most once per 30 seconds per mounted
UI. The native app records foreground screen returns and foreground touches.
Those requests use the session's server-side identity and cookie CSRF rules.
Ordinary GETs, background polling, event streams, engine requests and idle timers
never count. `auth_session.last_seen_at` remains a separate authentication metric.
Timestamps and summary bounds come from the server, never a client timestamp.

The summary is deterministic: stored workspace-job plans/results/failures,
routine outcomes (including missed runs and input requests), delegated jobs,
pending approvals, bot tests, reminders and other feed notices. It groups by kind,
puts things needing the owner first, sorts each group newest first, reports counts
and shows at most 50 rows. Each linked conversation supplies its bot name. A
chat-scoped phone only sees existing conversations it can read; unlinked owner
notices, deleted conversations and other owners' records are excluded. No model
is called. The summary reads original records even if quiet-mode feed delivery
was deferred. A new absence replaces this session's previous summary window.

Push switches are shared owner preferences. Approvals, job plans/results, routine
failures/input requests, tests, delegated jobs, reminders and urgent-mail notices
are on by default; routine successes are off. Each device must separately opt in
to browser permission and subscribe. Chat devices can subscribe but cannot change
shared choices, the contact address or the away threshold.

Push obeys both Notifications' daily quiet hours (interpreted in the Day settings
timezone) and the existing Day quiet-mode windows. Even approvals wait unless the
owner enables **Allow urgent approvals during quiet hours**. Quiet windows longer
than the 24-hour lifetime may expire pushes; the in-app records remain available.
Push text is generic, such as “A job result is ready”; it contains no message,
file, result, task title, bot-provided text or secret. Tap it to open the result's
conversation. See [phone setup](PHONE.md).
