# Teams and delegated work

A team has a lead and specialists. Existing agents keep their settings until you choose a lead or add them to the team. A team can contain an agent on any engine; team tools are available through Claude and Codex. Choose the lead and coordinated agents in the new-agent form or existing agent settings. See [chat management](CHAT_MANAGEMENT.md) for conversational setup, supported controls and verification limits.

## Several teams, each with its own chief

Approved by the owner on 2026-12-01. You can have up to twelve teams. Each team has a name, exactly one lead (its chief), its own specialists, its own work board (delegated jobs), its own rooms and its own activity. A bot is in at most one team. You talk to a team's chief directly: the Instagram chief does not go through the main chief.

**What a chief can reach.** A chief creates, configures, delegates to and sees only its own team's bots, jobs and rooms. It cannot read, message, change or list another team's bots, jobs or rooms, and it cannot reach a bot that is in no team. The team is never taken from a tool's arguments: the server reads it from the acting bot's own row when the turn starts (`thread_runtime` builds `TurnTeam` from `agent.team_id`) and again when the tool runs (`service.member(..., team_id=run.ctx.team.team_id)`, then `service.team_by_id` with the bot's own team). A team id inside the arguments is ignored or refused as an unknown field. Another team's room or job answers exactly like one that does not exist. The lead's `refresh_today` snapshot leaves out every other team's items and uses that chief's own Gmail and calendar grants.

**Creating a team.** In the top row choose **New team**, name it, then choose its chief: a bot that is in no team, or a new bot made through the usual bot form (the team is created when that bot is saved). A lead needs an engine with team tools (Claude or Codex). Names are one line of at most 80 characters, checked again on the server, and two teams cannot share a name. A name is data everywhere it is shown, including in a chief's tool results.

**Renaming and deleting.** The team panel's options (the three dots beside the team name; on a phone the three dots at the team's section header in the Bots sheet) rename a team or delete it. Only an empty team can be deleted: one with bots, running work or rooms is refused with the reason. Remove the specialists first; the last bot of a team (its chief) may then leave in Team coordination, which leaves the team empty. A deleted team's finished jobs, events and setup receipts stay in the database as history.

**The first team.** The team you already had is the first team, unchanged: its members, jobs, rooms, events and setup requests keep working. The Today card stays in the first chief's conversation.

**One place for what waits for you.** The Today card (`GET /needs-you`, the Today button in any chat header), the away summary (`GET /attention/away`) and `GET /teams/attention` cover every team and label each row with its team name; an item of a bot in no team has no label. In the top row a chief shows a small amber dot when anything in its team is waiting for you.

**Layout (owner's decision, 2026-12-01).** Over 1100 px the top row of round avatars shows the chiefs, one per team, with the team name under the chief's name; bots in no team are reached through one **Solo** circle at the end of the row, shown only when such bots exist. Selecting a chief shows that team's bots, chief first, in a 220 px panel on the start side of the conversation; the chief's own chat is the default. From 721 to 1100 px the panel is a 72 px strip of avatars with tooltips. The chiefs row and the panel are tablists: arrow keys (mirrored in Hebrew, up and down in the panel), Home and End. Up to 720 px there is no avatar row and no panel (owner's decision, 2026-12-02): the start side of the conversation header is one button with the open bot and its team, and it opens a **Bots** sheet with a section per team (the selected team first, its chief first), **Solo**, **New team**, **Add bot** and each team's options.

**Rooms.** A room belongs to one team (or to none when all of its bots are in no team). Bots of two different teams cannot share a room; a bot in no team may sit in any room. A chief lists, creates and posts in its own team's rooms only.

**API.** `GET /teams` lists every team with its bots (chief first), how much is waiting in each, and the bots in no team. `POST /teams` (`name`, `lead_agent_id`), `PATCH /teams/{id}` (`name`) and `DELETE /teams/{id}` and `GET /teams/attention` are owner-only; `GET /teams` and `GET /teams/{id}` are also open to a paired chat device, like `GET /team`. The older `/team` routes keep working and mean the first team unless the request adds `?team_id=` (or `team_id` in the body of `POST /team/lead`), which is checked against ownership every time; `/team/jobs`, `/team/activity`, `/team/setup` and `/rooms` take the same filter. The phone app keeps calling `GET /team` and is unchanged.

**Team templates.** **New team** also offers **Start from a template**: a ready-made team the server defines (`backend/app/team/templates.py`). The owner picks a template, reads its summary (each bot with one line, and what the team will not do), may change the team name, and one press creates the team with its chief and bots, then opens the chief with its first starter prompt in the message box (nothing is sent). One template ships, **Social team**: Social chief (takes the goal for the week, splits the work, keeps one content calendar, brings everything for approval), Writer, Visuals, Publisher and Analyst. It does official publishing only. Each bot's instructions say, in plain words, that the team never follows or unfollows automatically, never comments on, likes or reacts to other people's posts automatically, never fakes a human or engagement, never uses several or disguised accounts, never collects data from behind a login and never gets around a network's rules. The Publisher publishes only posts the owner approved, only through an app the owner connected on Apps and granted to it, and every publish waits on the normal approval card; with no publishing app it says so and hands over a ready-to-post package. Every bot starts in "Ask first" with no connected app and its own folder: a template grants nothing, and no new integration comes with it. The bots start on the engine a chief of the owner already uses, else the first ready engine with team tools; without one nothing is created (`lead_engine`). Bot names take the next free number when a name is in use (`Writer 2`). Each bot's description holds its starter prompts. Creation is one transaction: at the team limit (`team_limit`), when the template's bots do not fit under the live bot limit (`agent_limit`), when the team name is taken or anything fails part way, nothing is created.

`GET /teams/templates` (`language`: `en` or `he`) lists the templates with whether each fits under the limits now; `POST /teams/from-template` (`template_id`, optional `name`, `language`) creates one and answers like `GET /teams/{id}` plus `template` (each new bot's key, id and starter prompts). The client sends a template id, never template content: unknown fields are refused, an id outside the bundled set is `404 template_not_found`. Both routes are owner-only, like `POST /teams`.

**Data.** Migration `b9e5d7f1a234` drops the one-team-per-owner index, adds `team.position` (display order), `agent_job.team_id` and `room.team_id`, and fills them for the existing team. Its downgrade refuses, without changing anything, while any owner has more than one team.

Verification: SQLite tests cover two teams end to end (tools, routes, wrong owner, no session, the limit, names, the migration both ways); browser tests cover the layout at 1440, 900, 390 and 320 px in English and Hebrew. Not verified: a real Claude or Codex chief on a second team, and the native phone app (it shows the first team only).

As of Chief of Noumenon `a2e6404` (2026-11-03), Team coordination opens a full-screen
workspace with **Agents**, **Work** and **Rooms** views. Agents shows the lead
and specialists, their configured engine and current idle, working or waiting
state, along with the existing membership controls. Work groups delegated jobs
by attention, running, waiting and finished; cards show the requester, assignee,
parent job, elapsed or completion time, and the existing approval, open-work and
stop actions. Search narrows jobs by brief, status or agent. Rooms lists the
shared conversations that can be opened directly.

The database stores team membership, creation records, jobs, room membership and reply queues. Chat threads keep their existing kind after migration. Job and member work use their own conversation records; room conversation records hold visible messages.

The foundation migration uses additive columns and new tables, with an SQLite-safe downgrade. It does not start paid work or change existing agents automatically.

## Shared rooms

A room is a shared conversation for selected agents, with shared instructions
and one visible transcript. Create one from the Chat page's Rooms panel or let
a Claude or Codex team lead create it with `create_room`. Choose one to twelve agents
when creating it. You can edit the
room name, shared instructions, roster and default responder setting later.

Room settings adds or removes members without deleting the conversation or any
member's work history. Choose one to twelve distinct live agents you own; agents
assigned to a team must belong to your team. Removing the default responder
requires choosing another responder or a different response rule in the same save.
Queued replies for a removed member are skipped. Running work must finish before
removal: use Stop, wait for it to settle, then save. Stop keeps the dispatch busy
while the provider is cancelling, including during startup, and discards late results.
Roster changes appear as durable room notices. A concurrent roster edit refuses a
stale save; reopen settings to review the current members.

Re-adding a member reuses their existing work thread and history, clears Hold, and
starts their next prompt with messages posted after rejoining. Missed messages and
old queued or failed replies are not replayed. Existing conversation history stays
in the room; a re-added member can explicitly search it. While removed, a member
cannot post to the room, receive new room work, search its shared history, or create
new memory from it. Previously learned notes are retained. Deleting the room cleans
up work threads for both active and removed members.

The HTTP roster edit is `PATCH /rooms/{id}` with `member_ids` and the unchanged
`expected_member_ids` from the roster the person reviewed. The room-row lock
serializes edits with message routing and dispatch claims. Responses use
`roster_conflict`, `member_busy` or `invalid_responder` to explain refused edits.
Automated checks on 2026-10-26 cover SQLite and a disposable local PostgreSQL
instance. PostgreSQL lock-barrier tests use independent sessions to verify that
reply completion waits for the room before locking its dispatch, avoids deadlock
with Stop, and rechecks work settled by a preceding writer. Real-provider and
packaged app qualification remain separate gates.

For a message without a tag, choose **Only tagged members**, **One member**, or
**Everyone**. Tag an individual with `@name` or use `@everyone` to direct a
message to members. Members take turns, so room work is queued rather than
running every responder at once. Each member has a separate work conversation;
the room shows replies, pending approvals, progress, failures and links to that
work. Owners can hold or resume a member, stop work, retry a failed dispatch,
and export the room transcript as Markdown or JSON. Tool approvals still use
each agent's normal approval mode.

The room conversation fills the workspace, with a docked message composer and
a details panel for member controls, shared instructions and room actions. The
reply queue shows its order and routing reason. The `@` picker supports keyboard
selection; when agent names match, it adds the selected agent's ID to the
mention token so the intended member receives the message.

There is no model-based automatic responder for untagged messages.

## Handing work out without waiting

The lead's `delegate` tool assigns work to one to four teammates and returns receipts at once. The lead then ends its turn. Each result is stored in an inbox; when every awaited result is in, or a teammate asks the person a question, the lead is resumed once in a new turn on the same conversation, with the results in a message written by the app. Results are quoted data and never approve a tool call. `ask_agent` stays for a short question the lead must have answered before it can go on (it waits up to `TEAM_JOB_WAIT_SECONDS`). A teammate that needs the person ends its reply with a last line `NEEDS INPUT: <question>`; the person answers in that teammate's own conversation and the job runs again. Pressing Stop on a lead that is waiting stops what it handed out and it is not resumed. After a restart, a job interrupted before its engine took the prompt is queued again once; otherwise it is marked failed, and a lead whose turn was cut is resumed with a note to check what it already did.

Verification: the migrated SQLite schema and PostgreSQL DDL snapshots were checked locally. Focused macOS source-build checks exercised a Claude lead delegating to specialists and one- and two-member room replies. This does not establish broad engine compatibility, long-running room behavior, hostile-input resistance, or PostgreSQL multi-backend execution.

## When a teammate's run goes wrong

A teammate's chat that fails, stalls (nothing happened for `TURN_STALL_SECONDS`), cannot start, or is cut off by a crash is reported to the lead once the turn has settled. The report is a harness message in the lead's "Team incidents" conversation (listed with your chats): the request, the teammate's last words and what failed, quoted as data inside JSON, redacted, one line each. A Stop is never reported, nor is a shutdown. A failure of a delegated job is reported to the lead that is waiting for it as the job's result, with outcome `stalled` for a stall, not as an incident.

The lead can call `retry_thread` to continue that conversation. It refuses with a code when the caller is not the lead, the teammate or thread is not on the team, the thread is a room or job conversation, it is running, it finished a run since it was reported, it was already retried twice within the hour, or its session is broken. The teammate keeps its own permission mode, and is told the lead asked. Each thread has at most five reports an hour: the third says retries are used up, after the fifth they are muted and you are told once.

If the lead is busy, reports wait and are folded into one turn when it is free; none is refused. If there is no lead, the lead itself failed, or it cannot take the report, you get a notification instead (not twice for something you already heard about, such as a failed routine).

**Escalations** (setting `TEAM_ESCALATIONS`, off by default): a teammate can call `raise_escalation` to flag a gate only you can lift, and an approval left unanswered for ten minutes is flagged the same way. The lead is told in "Team escalations" and assigns nothing: it tells you what is asked and where to answer. Three flags an hour per thread, then muted.

Not verified: a real Claude lead taking an incident and retrying; computers for notice turns (a lead whose computer is unavailable fails the report turn and you are notified).

## Today brief

The lead's existing Needs you card now appears as **Today**. It combines
pending approvals and teammate questions, failed/missed/interrupted routines,
automatic pauses, durable engine sign-in/limit failures, due incomplete tasks,
and aggregated routine completions for the owner's local day. Each row names
its source, shows its source timestamp and links to the conversation, routine
history or task. Recorded engine failures persist across refreshes until a
later settled turn on that provider supersedes them. Live engine probes remain
separate from those recorded failures.

Presence supplies the owner's IANA time zone; the existing once-a-minute tick
updates one card per local day only when its content changes. It starts no AI
turn, avoids an active conversation and suppresses empty first cards. Completion
rows do not create notifications. Calendar and Gmail are explicitly unavailable;
an unavailable connector is never reported as an empty day or inbox. New local
question, task and completion queries each return at most 100 records; the
compact card shows six rows and counts additional collected rows.

Concurrent first visits and Today refreshes are serialized in the database,
including across backend processes. The card, its notification and a new Today
conversation commit together. Publishing locks the conversation before checking
that it is idle, so it cannot insert a card after a turn starts.

## Bots with standing jobs

A bot's **Job** tab packages its existing routines and Tasks board assignment.
Set a title, up to twelve standing duties, an owner time zone, working days and
hours (including overnight windows), a routine check-in schedule, and a daily
or weekly report time. Check-ins reserve at most three Ready or In progress
items by default (configurable from one to ten), ordered by priority then board
position. Backlog requires owner review before work starts. Finished work goes
to Review; only the owner can move it to Done on the Tasks board.

Creating a job leaves it Off and creates exactly two private routines: work
check-in and report. Editing preserves its status and routine IDs, cancels old
queued work and stops active work before applying the new settings.
Ordinary routine controls cannot edit, run, export, or enable them independently.
The status switch asks for confirmation before turning On and shows the
schedules, working hours and item bound. Switching off an On job pauses it;
Turn off returns it to Off. Both actions cancel queued occurrences and stop
active work through the existing conversation runtime. The computer must stay
awake and the backend must run. Check-in admission checks the time zone and
working window again after waiting for a busy bot and stops active work at the
end of the window on the next scheduler poll. Reports run at their own time.

Owners with agents access can use **Check in now** and **Report now** in the Job
tab or phone (`POST /roles/{agent_id}/check-in` and `/roles/{agent_id}/report`).
These queue the linked routine while On or Paused, bypass working hours and
retain normal approvals, run records and notifications. Off jobs explain that
they must be turned on first. A second owner request is refused while either
linked routine is queued, running or awaiting input. Scheduled reports can
still report on a check-in waiting for approval.

Each reserved task gets an ordinary Run & history attempt linked to the shared
check-in conversation, plus task activity notes. The `job_progress` team tool
accepts only that active bot's reserved tasks and In progress, Waiting or Review.
`job_add_todo` saves only Backlog: specialists can propose tasks for themselves;
the lead can assign to its teammates with jobs. Neither tool decides approvals.
Normal bot permissions and routine approval timeouts still apply. The owner
answers approval cards and receives existing notification/push alerts. With no
tasks, the bot works on standing duties; with neither, the database records a
quiet empty check-in without starting a model. Connected-source quiet results
retain the routine's existing verification requirements.

Reports use a persistent report conversation, append an assistant message,
and create the usual routine completion Notification (Web Push follows the
routine-success device setting). Database counts are captured when the report
starts; the bot supplies narrative in Plan mode alongside those counts. A report
can run while a work check-in is waiting for owner approval. Reports cover Done
since the last successful report, In progress, Waiting, Review and Ready next.
An interrupted check-in remains interrupted on restart and is never replayed;
its task attempts remain available for review.

Inbox, Calendar, Research and Builder presets suggest Inbox manager, Calendar
keeper, Researcher and Builder jobs. Applying a preset saves Off and never
connects apps, grants access or starts work. The Connected apps section retains
the existing connect flow. **Team coordination → Team at work** shows status,
next check-in, open tasks, Waiting/Review counts and the last report link. A
phone or browser with chat access can read jobs and add Backlog tasks; changing
job settings, priorities or status requires agents (`manage`) access. The native
phone offers the overview, status switch, Check in now, Report now and Job task list; detailed schedule
editing stays in the website.

Deleting the job or bot removes both routine definitions and their execution
receipts. Task cards and activity notes remain, as do report/check-in
conversations under the existing conversation lifecycle. Archiving a bot pauses
execution; unarchiving alone does not reactivate its schedules.
