# Features

Chief of Noumenon is a workspace for named AI agents, durable conversations, teams,
and recurring work. This page describes the repository's current source;
features added after a desktop release tag may not be in that installer. See
the [README](../README.md) for install options and the [roadmap](ROADMAP.md)
for remaining work and the [capability matrix](CAPABILITIES.md) for engine,
platform and release qualification limits.

## First ten minutes

- **Starter skills.** Preview and add eight bundled English or Hebrew skills.
  Added copies start enabled, keep their provenance, and only apply when chosen
  for a message. Existing names are never replaced. See [skills](SKILLS.md).
- **Ideas in an empty chat.** Eight translated prompts fill the message box,
  focus it and select the first bracket to replace. They never send, and disappear
  after the first message.
- **Connection safety.** A short informational card accompanies the first app
  connection on a device. Got it is remembered locally; Apps has a Staying safe
  link to reopen it. Connecting never waits for dismissal.
- **Cheat sheet.** Settings links to real keyboard shortcuts, a four-part request
  guide and six useful habits, in English and Hebrew. `/` focuses the message box
  outside fields and dialogs; Escape closes panels, dialogs and pickers.

## Agent workspace

- **Describe and test a bot.** Add bot offers description, templates and the
  existing form. A capable Claude or Codex lead creates the bot, offers app
  connections scoped to that bot, and a single read-only test before owner
  review. Keep leaves routines paused until separately enabled; corrections
  update the same bot. Web and native phone cards respect paired-device scopes.
  Settings link to the last test. See [chat management](CHAT_MANAGEMENT.md).

- **Work folders.** Owner-only folder browsing, search, breadcrumbs, recent
  folders and new-folder creation share the agent API and sandbox’s protected
  folder policy. Review access before selecting; existing conversations keep
  their pinned folder. See [setup](SETUP.md#choosing-a-work-folder).


- **Agents and starting roles.** Create named agents with their own
  instructions, engine/model, workspace, approval mode, notes and skills. Use
  the bundled, searchable role gallery to start an agent; the person reviews
  and saves the configuration. Agent files can be exported and imported with
  safer defaults. See [templates](TEMPLATES.md), [skills](SKILLS.md), and
  [setup](SETUP.md#the-chat-page).
- **Chat and files.** Conversations persist across reloads, stream answers and
  tool activity, and support stop, search, text/image attachments, workspace
  file browsing and downloads, and reported token/cost visibility. See
  [everyday features](EVERYDAY.md).
- **Memory.** Agents can use private notes, topic notes, cross-chat recall,
  past-conversation search, memory proposals and upkeep, compaction, and a
  journal with undo. Availability of model-powered upkeep depends on the
  selected engine or a configured helper. See [memory](MEMORY.md).
- **Teams and rooms.** A Claude or Codex lead can delegate to specialists and manage
  shared rooms with member mentions, shared instructions, responder settings,
  queued replies, approvals and run status. Team tools are gated and require
  Claude or Codex. Room settings can add or remove members, change the shared
  instructions and the default responder, and rename the room; a phone paired
  with *Chat, files and agents* can do the same. See [teams](TEAMS.md).
- **Several teams, each with its own chief.** Up to twelve independent teams,
  each with a name, one chief, its own specialists, work, rooms and activity.
  You talk to a team's chief directly; a chief sees and manages only its own
  team. The top row shows the chiefs (an amber dot marks a team with something
  waiting for you), the selected team's bots sit beside the conversation, and
  bots in no team are under Solo. The Today card and away summary cover every
  team and name the team on each row. See
  [several teams](TEAMS.md#several-teams-each-with-its-own-chief).
- **Skills.** Save or import reviewed Markdown instructions for an agent and
  choose them explicitly for a message. Skills do not execute scripts or grant
  permissions. See [skills](SKILLS.md).

## Engines, approvals and computers

- **Browser on this computer.** Claude and Codex bots can use separate local
  Chromium profiles with global and per-bot switches, individual input cards,
  conversation permissions for exact site origins, live viewing, human sign-in,
  stop and profile clearing. Normal browser profiles are never used. See
  [browser tools](BROWSER.md#browser-on-this-computer).
- **Hand over one browser tab.** A Chrome extension in `extension/` lets the
  owner hand one tab of their everyday Chrome to a Claude or Codex bot. The bot
  reads that tab freely; every click and keystroke waits for its own approval,
  and no saved rule, mode or grant answers for the owner. It never reads or
  fills password, one-time-code or card fields, and stops while a page shows a
  password field. Take it back with one click; it also ends when the tab closes
  or leaves the site. Tested in a real Chromium against the real backend with
  the fake engine; a real Claude or Codex turn with a handed tab has not been
  run. See [browser extension](EXTENSION.md).


- **Engines.** The source includes Claude, Codex, generic ACP and
  OpenAI-compatible/OpenRouter paths, plus opt-in Gemini and Cursor ACP presets
  and experimental OpenCode, plus managed Google Antigravity account setup.
  Engine capabilities differ: for example,
  attachments, teams, memory tools and computers are not available on every
  engine. See [engine setup and capabilities](ENGINES.md).
- **Approvals.** Ask, Accept edits, Approve for me (native Claude/Codex/Cursor reviewer) and Plan modes, saved command rules, a safety
  floor, a redacted decision log and a read-only health scan. Computer actions
  use the same approval boundary. See [setup and approvals](SETUP.md#approval-modes-saved-rules-and-the-decision-log).
- **Agent computers.** An agent can run in its own Docker shell or Linux
  desktop with bounded tools, resource limits, a workspace mount, live viewing
  and take-control. Structured Chromium tools are opt-in for Claude and Codex
  Docker agents; real Codex browser/provider qualification remains open.
  The desktop app also has a separate opt-in native macOS preview. These
  features remain experimental; remote SSH computers and enforceable egress
  allowlists are not implemented. See [computers](COMPUTERS.md),
  [browser tools](BROWSER.md) and [native desktop](NATIVE-DESKTOP.md).
- **Connected apps.** Connect opens Composio's managed sign-in by default when
  supported. Guided key setup resumes the requested connection; the advanced
  own-credentials local route remains available. Chat, Apps, bot settings,
  test results and missing-app controls share the flow, and phone controls open
  the owner browser. Return origins are allowlisted; exact account grants require
  a separate owner confirmation. Expired accounts preserve their original route.
  See [connected apps](CONNECTED_APPS.md) for privacy and setup.
  GitHub, Gmail and Google Calendar have their own bounded tools; any other app
  is used through a general search-and-run pair where you approve every call.
  Changes ask on a card and are never retried. See
  [connected apps](CONNECTED_APPS.md).

## Routines, access and distribution

- **Routines.** Run an agent on a schedule, by webhook or on demand. Runs have
  durable history, missed/interrupted states, approval handling, notifications
  and configurable retry of failed runs. A routine never approves actions by
  itself. See [routines](ROUTINES.md).
- **Owner access and self-hosting.** Use a local desktop, or run a personal
  server with owner sign-in, paired-device scopes, HTTPS proxy guidance,
  backups and updates. This is a single-owner product; multi-user organization
  hosting is not implemented. See [authentication](AUTH.md) and
  [self-hosting](SELF-HOSTING.md).
- **Phone app.** An early, source-only app pairs with your server as a chat-only
  device to list and start conversations, follow answers live, stop one, and
  allow or deny tool calls. Native push is not included; the installed website supports encrypted Web Push. No store release, and not yet
  tried on iOS or a physical phone. See [the phone app guide](MOBILE.md).
- **Desktop app.** The app has first-run setup, engine settings, a doctor
  command, SQLite storage and unsigned Windows/macOS installers. The `v0.3.0`
  prerelease has a Windows x64 installer; the newest macOS arm64 DMG is
  `v0.2.0`. The `v0.3.0` Windows app includes an assisted, checksum-verified
  updater; it does not install an update automatically. The release-to-release
  update path has not been verified end to end.
- **Optional legacy path.** The original Boat sandbox tasks
  remain separate from the local agent workspace. Neither is needed for local
  chat or routines.

The website is the main app; [phone setup](PHONE.md) provides private HTTPS and
home-screen installation. [Telegram](TELEGRAM.md) provides optional alerts and
approval buttons. Browser voice recording uses the shared local transcription.

- **Voice chat with one bot.** Talk to a bot and hear its answer, hands-free,
  until you hang up; the conversation keeps the transcript and a card with the
  call's length. Speech to text is the local transcription service; the answer is
  read by a voice of your own device and by no other. Voice never approves,
  denies or answers anything: the call waits while you answer on screen. No
  phone calls are made and no audio is kept. See
  [Voice chat with one bot](EVERYDAY.md#voice-chat-with-one-bot).

- **Pages.** A Claude or Codex bot can build a page for you: a dashboard, a
  tracker, a report, a checklist or a comparison. It opens beside the chat (in
  the conversation's place on a medium screen, full screen on a phone), the bot
  can update it later, also from a routine, and it stays on your computer. Each
  bot has a Library of its pages (open, rename, delete, Download .html) and the
  last 10 versions can be viewed and restored. A page is untrusted: it is shown in a
  sealed frame that cannot reach the network, the app or your files, with its
  scripts off until you turn Interactivity on for that page. There is no
  public link. Proven against a hostile page in Chromium with fixtures; not tried
  with a real Claude or Codex turn. See [Pages](PAGES.md).

- **Script routines.** For a simple job that repeats and needs no judgment, a
  Claude or Codex bot can propose a small Python script. You read the whole
  script on its approval card (with the schedule, the next three run times,
  whether it asks for network access, its SHA-256 and its limits) and approve
  or reject it. An approved script is off until you press Test run once and
  switch it on; then it runs on its schedule with no AI turn. The bot is woken
  only when the script fails, times out or prints a line starting with
  `ATTENTION:`; a line starting with `NOTIFY:` sends you a short note. Routines
  shows each one with a Script badge and its saving, for example "42 runs, 1
  woke the bot". Only the exact approved text runs, in an isolated box with no
  passwords, keys or tokens and no network unless you approved it. Works on
  Linux with bubblewrap; elsewhere it says there is no isolated place and does
  not run. Tested with real hostile scripts in the sandbox; not tried with a
  real Claude or Codex turn. See [Script routines](SCRIPT_ROUTINES.md).

- **Jobs.** Hand a bot a goal, approve its read-only plan, review a complete workspace change manifest and bounded text diffs, then Accept or Undo with per-file conflict protection. Start from chat or Tasks; formatted plans live in the job card, with expandable planning replies and goal-only message bubbles in chat. See [Jobs](JOBS.md).

- **While you were away:** per-session, deterministic summaries of jobs, routines,
  approvals, delegated jobs, bot tests and notifications, with scoped conversation
  links, counts, dismissal and history. Configurable 15-minute to 24-hour threshold.
- **Phone Web Push:** opt-in browser subscriptions, private encrypted event notices,
  owner kind switches, quiet hours, bounded background retries and per-device tests.
  iPhone requires the installed website on iOS 16.4+. No Expo push service. See
  [Everyday](EVERYDAY.md) and [Phone](PHONE.md).

### Standing bot jobs

Optional agent jobs combine two paused-by-default routines with assigned Tasks
board cards: bounded check-ins inside working hours, progress notes and Review
handoff, daily/weekly reports with database counts, starter presets and Team at
work. Phone and phone-width website clients can read/add tasks and, with agents
access, switch jobs on or pause them. See [Teams](TEAMS.md#bots-with-standing-jobs).
