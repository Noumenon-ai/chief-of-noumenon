# Jobs

Choose **Job** beside the chat composer actions or beside **Run & history** on a
Tasks card. Enter a goal, choose a bot, and attach up to eight files using the
same attachment handling as chat. An existing conversation keeps its bot,
engine and pinned workspace; a new conversation uses the chosen bot's workspace.
Jobs never accept a client-supplied workspace path. See [workspace identity](SETUP.md).

The first turn uses **Plan only**. Read the formatted plan in the job card,
then choose **Approve**, **Change** (send a correction and run another read-only
planning turn), or **Cancel**. An unsuccessful or empty planning answer fails the
job. Planning replies in the conversation are collapsed and can be expanded;
they have no generic quick replies. Job message bubbles show the owner’s goal,
while the engine still receives the internal planning or execution instruction.
Plans and result summaries use the same safe Markdown renderer as chat.
An engine without the explicit `plan` capability is refused before a turn
starts. No execution is automatically retried or resumed after a crash. See
[engines](ENGINES.md) for the approval and sandbox boundaries.

Approve first saves a checkpoint outside the workspace, then starts one normal
turn with the stricter of the job and bot approval modes. Tool approvals and
**Stop** work in the conversation as usual. Engine fallback is disabled for job
turns so the approved engine cannot silently change. Other ordinary turns in
that workspace are refused while the job is planning, waiting for approval,
checkpointing, running, or undoing.

Open **Tasks → Jobs** for job history and conversation/result links. The
conversation's **Result** card appears after execution, including failed,
stopped and interrupted turns. Its full view contains the final summary,
outcome, created/changed/deleted files, original/new sizes and modes, and a
paginated complete manifest. Text diffs are limited to 2,000 lines and 256 KB;
larger text files use a bounded prefix with an explicit truncation notice; binary files have an explicit explanation. New-version
downloads are limited to 25 MB and verify the recorded post-job hash and
metadata; a file edited since the result is refused rather than downloading a
different version as the job's output.

## Checkpoint and Undo

Every entry is recorded, including hidden files, directories, symlinks and
special files. Regular files carry relative path, byte size, mode, nanosecond
mtime and SHA-256. No ignore patterns are applied. Symlinks are recorded without
following them; special files and symlinks are not copied or restored.

Content copies are deduplicated by SHA-256 within each checkpoint. Files over
25 MB are listed as skipped. Copying stops at 500 MB or 20,000 regular-file
copies; remaining regular files still have hashes and metadata in the manifest.
If a directory cannot be enumerated or a file changes while it is read, the
checkpoint fails and execution does not start. The current implementation
requires POSIX directory-descriptor/no-follow access; platforms without that
facility refuse Jobs rather than using an unsafe path-based restore.

**Accept** keeps all workspace changes and deletes checkpoint content.
**Undo all** asks for confirmation, restores copied files and modes, removes
created regular files and empty created directories, and reports every refusal.
The original workspace directory identity and every path component must still
be safe. Symlink paths, skipped files, file-type conflicts, and files whose hash,
mode or mtime changed after the result are left alone. Directories containing
later files are not removed. Undo does not reverse external effects such as
sent messages, installed software, or changes outside the workspace.

Undo commits an intent before each filesystem operation, and commits its result
afterwards. After a backend restart, pending intents are reconciled against the
original and post-job versions; the scheduler resumes the same undo. Repeating
Undo returns the saved result. The **Undone** state means this attempt finished,
not that refused files were restored. Inspect the per-file outcomes.

Checkpoint content is deleted after Accept or a completed Undo, including a
partial undo with refusals. The scheduler also expires content after 30 days;
it must be running to perform cleanup. Result/manifest metadata stays in the
database for review. A checkpoint expired by age cannot be undone. Disk deletion
is not secure erasure. See [data map](DATA_MAP.md).

## Access and API

All routes use the server's authenticated owner/runtime. Chat-scoped paired
devices may list jobs and cards, start jobs, and approve, change or cancel plans.
Accept and Undo require the owner or the existing `files`/`manage` device scope.
Text diffs and downloads use the existing `files` scope. A managed phone pairing
already includes files. Autonomous assistant credentials cannot approve jobs.

- `POST /api/v1/jobs`: `thread_id`, `agent_id`, `goal`, `request_key`, optional
  `attachment_ids`, `work_item_id`, and `approval_mode`. Repeat the same
  owner/request key to recover a lost response without launching a second job.
- `GET /api/v1/jobs`: optional `thread_id`, `before_id`, bounded `limit`.
- `GET /api/v1/jobs/{id}`: plan, status, summary and checkpoint availability.
- `POST /api/v1/jobs/{id}/approve`, `/cancel`, `/accept`, `/undo`.
- `POST /api/v1/jobs/{id}/change`: bounded `correction` text.
- `GET /api/v1/jobs/{id}/files`: bounded `offset`, `limit`, `changes_only`.
- `GET /api/v1/jobs/{id}/files/{file_id}/diff` or `/download`: file IDs are
  resolved against the owned job; request paths never select filesystem paths.
