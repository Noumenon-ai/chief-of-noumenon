# Script routines

A script routine is a small Python script that a bot wrote once, that you read
and approved, and that then runs on a schedule **without an AI turn**. It is for
jobs that never change: count the files in a folder, check that a public page
answers, see whether a report is older than a day. An ordinary
[routine](ROUTINES.md) wakes the bot every time; a script routine wakes it only
when the script fails or says the result needs judgment.

Status: new. The service, the approval rules and the result protocol are covered
by automated tests, and the isolation is tested with real hostile scripts on
Linux with bubblewrap. It has not been tried with a real Claude or Codex turn
proposing a script.

## The three safety rules

1. **It runs inside an isolated box, never loose on your computer.** If this
   computer has no such box, the script does not run. There is no fallback.
2. **Only the exact version you approved runs.** The script is stored with its
   SHA-256. Before every run the stored text is hashed again; if it differs by
   one byte from what you approved, the run is refused, the routine is paused
   and you are told. A changed script needs your approval again.
3. **It gets no passwords, keys or tokens**, and it has no way to call a
   connected app or a bot tool. Anything that sends or changes something
   outside still goes through the normal approval, which a script cannot give.

## How it works

1. A Claude or Codex bot calls `script_routine_propose(name, schedule, script,
   explanation, needs_network?, timeout_seconds?)`. This stores a proposal and
   runs nothing. Plan mode refuses it.
2. A card appears in the conversation and in **Routines**. **Read and decide**
   opens the approval card: the name, the schedule in plain words with the next
   three run times in your time zone, the bot's own description (marked as the
   bot's text, not checked), whether it asks for network access, the limits, and
   the **whole script** in a scrolling block with its line count and SHA-256.
3. **Approve this script** stores that exact text as the approved version.
   **Reject** deletes the proposal; nothing of it is kept.
4. An approved routine is **off until tested**. Press **Test run** once and read
   the output. Then one switch, **Run on schedule**, turns it on.
5. From then on the scheduler runs the approved script at its times. Exit code 0
   means fine and nothing else happens: no AI turn, no notification.

You can pause and resume it with the same switch, **Run now**, open **History**,
**Edit** the script yourself, and **Delete** it at any time.

### Who can approve

Only you, on the approval card, from your own signed-in session on the computer
(the admin session). This is a separate decision from the approvals in a
conversation: no approval mode ("Accept edits", "Approve for me"), no saved
"always allow" rule, no per-turn grant and no routine grant can approve a
script, because approving is not a decision of the conversation's approval gate
at all. The bot's tool call only stores the proposal.

A paired phone with chat access may open the card and read the script, but it
has no Approve or Reject button: a script is hard to read on a phone, and the
decision belongs on the computer. An assistant or browser-extension credential
reaches none of it.

The card sends back the SHA-256 of the script you are looking at. If the bot
replaced its proposal after you opened the card, the server refuses the
approval and the card shows the new text to read.

### Changes

A changed script, schedule or network flag is a new proposal (the bot proposes
again under the same name). Its card shows a line diff against the approved
version, the changed settings in words, and the new script in full. Until you
approve it, the approved version keeps running on the approved schedule. There
is at most one waiting proposal per routine; a newer one replaces it.

If you edit the script yourself, saving asks for a confirmation and then counts
as your approval of exactly that text: it is hashed again and becomes the
approved version. The schedule, the network flag and the limits stay as
approved. A newly approved change, or your own edit, does not need another test
run: a routine that is on continues with the new version.

When the app paused a routine because its stored script no longer matched the
approved one, open **Edit**: it shows the stored text. Read it, then **Save**
approves exactly that text (or correct it first), and you can switch the routine
on again. Or delete it and let the bot propose it again.

A bot proposes only for itself. A chief cannot propose a script routine for a
member of its team: the tool has no argument that names another bot, and a bot
sees only its own script routines.

## Where it runs, and what that isolates

The script runs with `python3` inside the per-turn Linux sandbox this app
already uses for engine tools: [bubblewrap](https://github.com/containers/bubblewrap)
with user, PID, IPC, UTS and network namespaces (`backend/app/core/script_sandbox.py`).

- **Files.** The box starts from an empty root. `/usr`, `/bin`, `/lib` and a
  few files from `/etc` are mounted read-only so that Python works. The bot's
  own workspace folder is mounted at `/workspace` and is the only folder of
  yours the script can read or write. Your home folder, the app's database and
  settings, other bots' folders, Docker and every socket of this computer are
  not in the box. `/tmp` is a private 64 MB memory disk that is thrown away.
- **Environment.** Exactly `PATH`, `HOME` (a folder inside the box), `LANG` and
  `TZ`. Nothing of the app's own environment is passed on. With approved
  network access the four proxy variables are added and nothing else.
- **Network.** None by default: the box has its own network namespace with no
  interface, so it cannot reach the internet, your home network or this
  computer. If the approved version asked for network access, the box still has
  no interface of its own; its only way out is the app's HTTP(S) gate, which
  reaches public addresses on ports 80 and 443 and refuses this computer and
  private, link-local and cloud-metadata addresses.
- **Processes.** A private process table, no capabilities, and at most 64
  processes, so a fork bomb stops at the limit.
- **Time.** 60 seconds per run by default, 300 at most. When the time is up the
  whole box is killed, including anything the script started.
- **Memory.** 512 MB of address space per process; `/tmp` and `/dev/shm` are
  capped at 64 MB each.

What it does not do:

- It is not a virtual machine. The script shares this computer's kernel; a
  kernel bug could break the box.
- The script can read the read-only system folders (`/usr`, and `/etc/passwd`,
  `/etc/hosts`, `/etc/resolv.conf`), like any program on the computer.
- The memory limit is per process, not for the whole box: 64 processes could
  together use more than 512 MB. CPU use is limited only by the time limit.
- Disk space inside the bot's workspace folder is not limited. A script can
  fill it, and it can change or delete the files in that folder.
- With approved network access, anything the script can read in its workspace
  can be sent to a public web address. That is what the network line on the
  approval card asks you to accept.
- On kernels older than 5.14 the process limit counts all of your processes, so
  a script that starts another process may simply fail there.
- If the app itself runs as the system's root user, the kernel does not apply
  the process limit. Run the app as an ordinary user, as the Docker image does.

### Where it does not run

- **macOS and Windows, and the Desktop app.** They have no bubblewrap sandbox.
  Script routines report "no isolated place to run" and stay off. The bot is
  not given the tools or told about the feature there.
- **Linux with the turn sandbox switched off** (`TURN_SANDBOX_ENABLED=false`),
  without bubblewrap, or without unprivileged user namespaces. The same.
- **A bot's Docker or cloud computer is not used.** A bot's own Docker computer
  would be a natural place, but it cannot keep the rules above: its network is
  fixed when the machine is made and defaults to Docker's bridge, which reaches
  the internet and your home network, and a desktop computer holds a browser
  profile with signed-in sessions. So a script routine of a bot that has a
  Docker computer still runs in the bubblewrap box, on the same workspace
  folder that is mounted in that computer, or not at all.

The box is checked before every run (the check starts the same box around a
harmless probe and confirms that it cannot see a private file, has its own
process and network namespaces, has no route out and holds only the four
environment names). If the check fails, the run is recorded as "did not run",
the routine is paused and you get a notice.

## The result protocol

- **Exit code 0**: fine. Nothing else happens.
- **A non-zero exit code, or the time limit**: the bot is woken with one
  ordinary routine turn in a new conversation.
- **A line on standard output that starts with `ATTENTION:`**: the bot is woken
  the same way, even with exit code 0.
- **A line on standard output that starts with `NOTIFY:`**: you get a plain
  notification with that line (at most 300 characters, at most 5 per run). No
  AI turn.
- **Three failures in a row** (non-zero exit or time limit): the routine is
  paused and you are told. Switching it on again clears the count.

The turn that wakes the bot is an ordinary routine turn. Its message contains
the script's output (at most about 8,000 characters) inside one delimited
block, marked as untrusted data produced by a program, with the characters
that could close the block escaped. The turn asks before it acts, like any
routine turn: it uses the stricter of "Ask every time" and the bot's own mode.
Text in the output is not an instruction, and whatever it says, the bot cannot
approve or change a script: it can only propose a new version for you to read.

A **Test run** shows you the output and does nothing else: no turn, no
notification, and it does not count as a failure.

## Limits

All enforced on the server.

- Script: at most 64 KB.
- Time per run: 60 seconds by default, 300 at most.
- Memory: 512 MB of address space per process. Processes: 64.
- Output kept: 64 KB of standard output and error, cut with a marker.
- One run of a routine at a time. If it is still running when the next time
  comes, that time is skipped.
- A schedule fires at most once every 5 minutes.
- At most 20 script routines per bot.
- History: the last 50 runs per routine, each with its start, duration, exit
  code, output, the SHA-256 of the script that ran and whether a bot turn was
  started. The totals (runs, and runs that woke the bot) are kept beyond those.

Scheduled runs wait during your quiet hours, like ordinary routines. Times that
passed while the app was not running are not replayed: it runs once and then
continues on its schedule.

## Data

Three tables (migration `d4a8b6f3e527`): `script_routine`,
`script_routine_version` (the approved version and one waiting proposal) and
`script_routine_run`. Deleting a bot deletes its script routines, versions and
runs. See [the data map](DATA_MAP.md#script-routines).

## Code and tests

- `backend/app/core/script_sandbox.py`: the box.
- `backend/app/services/script_routines.py`: storage, the owner's decisions,
  the runner and the result protocol.
- `backend/app/services/script_routines_bridge.py`,
  `backend/app/script_routines_mcp_server.py`,
  `backend/app/services/script_routine_tools.py`: the bot's three tools.
- `backend/app/routers/script_routines.py`: the owner's routes.
- `frontend/components/chat/ScriptRoutines.tsx`, `ScriptProposalCard.tsx`,
  `frontend/lib/script-routines.ts`.
- Tests: `backend/tests/core/test_script_sandbox.py` (real hostile scripts
  where bubblewrap is present), `backend/tests/services/test_script_routines*.py`,
  `backend/tests/routers/test_script_routines_api.py`,
  `backend/tests/db/test_script_routines_migration.py`,
  `frontend/lib/script-routines.test.mjs`,
  `frontend/tests/script-routines.browser.mjs`.
