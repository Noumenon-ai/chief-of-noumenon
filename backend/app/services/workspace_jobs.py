"""Explicit human plan approval, checkpoint, turn, review and journaled undo.

Turns are linked in the same transaction that admits them. Recovery never
replays a planning or execution turn. Filesystem work runs off the event loop.
"""
import asyncio
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
import os

from fastapi import HTTPException
from sqlalchemy import select

from app.db.models import Agent, Thread, Turn, WorkItem, WorkspaceJob as Job, WorkspaceJobFile as File
from app.db.transactions import begin_write, release_snapshot
from app.services import attachments, job_checkpoints as cp
from app.services.engine_registry import capabilities_of
from app.services.routine_service import effective_approval_mode

ACTIVE = ("planning", "waiting_for_approval", "checkpointing", "running", "undoing")


async def filesystem(function, *args, **kwargs):
    """A cancelled request must not release its lock while IO still mutates."""
    task = asyncio.create_task(asyncio.to_thread(function, *args, **kwargs))
    cancelled = False
    while not task.done():
        try:
            await asyncio.shield(task)
        except asyncio.CancelledError:
            cancelled = True
    if cancelled:
        # Observe an IO exception before propagating cancellation; the durable
        # state remains pending and the scheduler will reconcile it.
        task.exception()
        raise asyncio.CancelledError
    return task.result()


def error(code, message, status=409):
    return HTTPException(status, detail={"error_code": code, "message": message})


def plan_supported(rt, provider):
    adapter = rt.adapters.get(provider)
    return adapter is not None and capabilities_of(adapter).plan


async def lock_workspace(db, owner, workspace):
    # Every turn locks its Thread before admission. Lock all existing threads
    # in stable order while acquiring a workspace job or starting undo, so a
    # concurrent ordinary turn cannot slip between the check and the claim.
    await db.execute(select(Thread.id).where(Thread.owner_id == owner,
        Thread.workspace_path == workspace).order_by(Thread.id).with_for_update())


async def owned(db, owner, job_id):
    job = await db.scalar(select(Job).where(Job.id == job_id, Job.owner_id == owner))
    if job is None:
        raise error("job_not_found", "Job not found.", 404)
    return job


@contextmanager
def locked(job_id):
    """Cross-process lock, released by the OS on a crash. Never wait in a request."""
    if not cp.supported():
        raise error("job_files_unavailable", "Safe checkpoint access is unavailable on this platform.")
    import fcntl
    root = cp.storage(job_id).parent
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd = os.open(root / f"{job_id}.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise error("job_busy", "This job is being updated. Try again in a moment.") from None
        yield
    finally:
        os.close(fd)


async def create(rt, payload, *, configuration_allowed):
    if not cp.supported():
        raise error("job_files_unavailable", "Safe checkpoint access is unavailable on this platform.")
    async with rt.session() as db:
        await begin_write(db)
        thread = await db.scalar(select(Thread).where(Thread.id == payload.thread_id, Thread.owner_id == rt.owner_id))
        if thread is None:
            raise error("thread_not_found", "Conversation not found.", 404)
        await lock_workspace(db, rt.owner_id, thread.workspace_path)
        existing = await db.scalar(select(Job).where(Job.owner_id == rt.owner_id, Job.request_key == payload.request_key))
        if existing:
            return existing
        agent = await db.get(Agent, payload.agent_id)
        if agent is None or agent.owner_id != rt.owner_id or agent.archived_at is not None or thread.agent_id not in (None, agent.id):
            raise error("job_agent_mismatch", "Choose this conversation's active agent.", 422)
        if thread.kind != "chat":
            raise error("job_thread_kind", "Start a job in an agent conversation.")
        if not plan_supported(rt, thread.provider):
            raise error("job_plan_unsupported", "This engine cannot enforce read-only plan mode. Choose an engine with plan support.", 422)
        if not thread.workspace_path:
            raise error("workspace_unavailable", "This conversation has no pinned workspace.")
        try:
            cp.validate_storage(thread.workspace_path)
            with cp.directory(thread.workspace_path):
                pass
        except (OSError, ValueError):
            raise error("workspace_unavailable", "The original workspace is unavailable or overlaps application data.") from None
        if await db.scalar(select(Turn.id).join(Thread, Turn.thread_id == Thread.id).where(
                Thread.owner_id == rt.owner_id, Thread.workspace_path == thread.workspace_path,
                Turn.status == "running").limit(1)):
            raise error("turn_running", "Stop the running answer before starting a job.")
        if await db.scalar(select(Job.id).where(Job.owner_id == rt.owner_id, Job.workspace == thread.workspace_path, Job.status.in_(ACTIVE)).limit(1)):
            raise error("job_active", "This workspace already has an active job. Review its plan or stop it first.")
        if payload.work_item_id:
            item = await db.get(WorkItem, payload.work_item_id)
            if item is None or item.owner_id != rt.owner_id or item.archived:
                raise error("task_unavailable", "Task not found or archived.", 404)
        try:
            await asyncio.to_thread(attachments.resolve_for_turn, thread.id, payload.attachment_ids)
        except attachments.AttachmentError as exc:
            raise error(exc.code, exc.message, exc.status) from None
        if thread.agent_id is None:
            thread.agent_id = agent.id
        job = Job(owner_id=rt.owner_id, request_key=payload.request_key, thread_id=thread.id, agent_id=agent.id,
                  work_item_id=payload.work_item_id, workspace=thread.workspace_path, goal=payload.goal,
                  attachments=payload.attachment_ids, approval_mode=payload.approval_mode, status="planning")
        db.add(job)
        await db.commit()
    await launch(rt, job, planning=True, configuration_allowed=configuration_allowed)
    return await get(rt, job.id)


async def get(rt, job_id):
    async with rt.session() as db:
        return await owned(db, rt.owner_id, job_id)


async def launch(rt, job, *, planning, configuration_allowed, correction=""):
    prompt = ("Return a concrete plan for this goal. Read only; do not change files or perform actions. "
              "Wait for the person's separate approval before execution.\n\n" + job.goal)
    if correction:
        prompt += "\n\nCorrection to the previous plan:\n" + correction
    if not planning:
        prompt = "Execute the approved plan below for this goal. Return a final summary of the work and any failures.\n\nGoal:\n" + job.goal + "\n\nApproved plan:\n" + job.plan
    try:
        async with rt.session() as db:
            agent = await db.get(Agent, job.agent_id)
        if agent is None or agent.archived_at is not None:
            raise error("agent_unavailable", "The job's agent is unavailable.")
        await rt.send_turn(job.thread_id, prompt, approval_mode="plan" if planning else effective_approval_mode(job.approval_mode, agent.approval_mode),
                           attachment_ids=job.attachments, workspace_job_id=job.id,
                           configuration_allowed=configuration_allowed, internal=True)
    except Exception:
        # Never expose a raw exception (it can contain prompt or filesystem data).
        async with rt.session() as db:
            saved = await owned(db, rt.owner_id, job.id)
            if saved.turn_id is None:
                saved.status = "failed" if planning else "ready_for_review"
                saved.error = "The turn could not start. Check the engine and conversation before starting another job."
                saved.finished_at = datetime.now(UTC) if planning else None
                await db.commit()
        if not planning:
            await settle(rt, job.id)


async def admit(db, thread, workspace_job_id):
    """Called under the thread row lock, before a turn exists."""
    active = list((await db.scalars(select(Job).where(Job.owner_id == thread.owner_id,
        Job.workspace == thread.workspace_path, Job.status.in_(ACTIVE)))).all())
    if workspace_job_id is None:
        if active:
            from app.services.thread_store import ThreadBusy
            raise ThreadBusy(thread.id)
        return None
    job = next((j for j in active if j.id == workspace_job_id and j.thread_id == thread.id), None)
    if job is None or job.status not in ("planning", "running") or job.turn_id is not None:
        from app.services.thread_store import ThreadBusy
        raise ThreadBusy(thread.id)
    return job


async def settle(rt, job_id):
    with locked(job_id):
        async with rt.session() as db:
            await begin_write(db)
            job = await owned(db, rt.owner_id, job_id)
            if job.status not in ("planning", "running", "ready_for_review"):
                return
            turn = await db.get(Turn, job.turn_id) if job.turn_id else None
            if turn and turn.status == "running":
                return
            if job.status == "planning":
                if turn is None:
                    return
                job.plan = turn.result
                job.status = "waiting_for_approval" if turn.status == "succeeded" and (turn.result or "").strip() else "failed"
                job.error = None if job.status == "waiting_for_approval" else "The planning turn did not return a completed plan."
            elif job.checkpoint_at and job.finished_at is None:
                await release_snapshot(db)
                try:
                    _, after = await filesystem(cp.snapshot, job.workspace, job.id, copy=False, identity=job.identity)
                except (OSError, ValueError):
                    # Keep running/review state so a later attempt can finish the
                    # manifest; never bless an incomplete post-job snapshot.
                    await begin_write(db)
                    job.error = "The result could not be read safely. Restore workspace access and retry."
                    await db.commit()
                    return
                await begin_write(db)
                job.summary = turn.result if turn else None
                job.outcome = turn.status if turn else "failed"
                job.error = None if turn and turn.status == "succeeded" else "The run failed, stopped or was interrupted. Review all changes."
                rows = {f.path: f for f in (await db.scalars(select(File).where(File.job_id == job.id))).all()}
                for path in rows.keys() | after.keys():
                    row = rows.get(path)
                    if row is None:
                        row = File(job_id=job.id, path=path)
                        db.add(row)
                    row.after = after.get(path)
                    row.change = cp.change(row.before, row.after)
                job.status = "ready_for_review"
                job.finished_at = datetime.now(UTC)
            await db.commit()
        rt.hub.notify(job.thread_id)


async def after_turn(rt, turn_id):
    async with rt.session() as db:
        job_id = await db.scalar(select(Job.id).where(Job.owner_id == rt.owner_id, Job.turn_id == turn_id))
    if job_id:
        await settle(rt, job_id)


async def act(rt, job_id, action, *, configuration_allowed=False, correction=""):
    await get(rt, job_id)
    planning = False
    launch_job = None
    with locked(job_id):
        async with rt.session() as db:
            await begin_write(db)
            job = await owned(db, rt.owner_id, job_id)
            if action in ("approve", "change", "cancel"):
                if job.status != "waiting_for_approval":
                    # Lost responses never launch a second execution turn.
                    if action == "approve" and job.status in ("running", "ready_for_review", "accepted", "undone"):
                        return job
                    if action == "cancel" and job.status == "cancelled":
                        return job
                    raise error("job_state", "This job is no longer waiting for plan approval.")
                if action == "cancel":
                    job.status = "cancelled"
                    job.finished_at = datetime.now(UTC)
                elif action == "change":
                    job.status, job.turn_id, job.error = "planning", None, None
                    planning, launch_job = True, job
                else:
                    thread = await db.get(Thread, job.thread_id)
                    if thread is None or thread.workspace_path != job.workspace or not plan_supported(rt, thread.provider):
                        raise error("job_plan_unsupported", "The conversation or its plan-capable engine is unavailable.")
                    # Persist a non-replayable checkpointing state before IO.
                    job.status, job.turn_id = "checkpointing", None
                    await db.commit()
                    try:
                        identity, manifest = await filesystem(cp.snapshot, job.workspace, job.id, copy=True)
                    except (OSError, ValueError):
                        job.status = "waiting_for_approval"
                        await db.commit()
                        await filesystem(cp.remove, job.id)
                        raise error("checkpoint_failed", "No work started: the complete workspace checkpoint could not be saved.") from None
                    job.identity, job.checkpoint_at = identity, datetime.now(UTC)
                    db.add_all([File(job_id=job.id, path=path, before=entry) for path, entry in manifest.items()])
                    job.status = "running"
                    launch_job = job
            elif action == "accept":
                if job.status != "accepted":
                    if job.status != "ready_for_review" or job.finished_at is None:
                        raise error("job_state", "Wait for the complete result before accepting it.")
                    job.status = "accepted"
            else:
                raise error("job_action", "Unknown job action.", 422)
            await db.commit()
        if action == "accept":
            await purge(rt, job.id)
    if launch_job:
        await launch(rt, launch_job, planning=planning, correction=correction, configuration_allowed=configuration_allowed)
    rt.hub.notify(job.thread_id)
    return await get(rt, job.id)


async def purge(rt, job_id):
    await filesystem(cp.remove, job_id)
    async with rt.session() as db:
        await begin_write(db)
        job = await owned(db, rt.owner_id, job_id)
        job.checkpoint_deleted_at = datetime.now(UTC)
        await db.commit()


async def undo(rt, job_id):
    await get(rt, job_id)
    with locked(job_id):
        async with rt.session() as db:
            await begin_write(db)
            job = await owned(db, rt.owner_id, job_id)
            if job.status == "undone":
                return job
            if job.status not in ("ready_for_review", "undoing") or job.finished_at is None:
                raise error("job_state", "Wait for the complete result before undoing it.")
            if job.checkpoint_deleted_at:
                raise error("checkpoint_expired", "This checkpoint has expired and can no longer be restored.")
            await lock_workspace(db, rt.owner_id, job.workspace)
            if await db.scalar(select(Job.id).where(Job.owner_id == rt.owner_id,
                    Job.workspace == job.workspace, Job.id != job.id, Job.status.in_(ACTIVE)).limit(1)):
                raise error("job_active", "Finish the other active job in this workspace before undoing this result.")
            if await db.scalar(select(Turn.id).join(Thread, Turn.thread_id == Thread.id).where(
                    Thread.owner_id == rt.owner_id, Thread.workspace_path == job.workspace, Turn.status == "running").limit(1)):
                raise error("turn_running", "Stop running answers in this workspace before undoing it.")
            job.status = "undoing"
            await db.commit()
            rows = list((await db.scalars(select(File).where(File.job_id == job.id, File.change.is_not(None)))).all())
        # Parents restored first; created directories removed last, deepest first.
        rows.sort(key=lambda r: (2 if r.before is None and (r.after or {}).get("kind") == "directory" else
                                 0 if (r.before or {}).get("kind") == "directory" else 1,
                                 -r.path.count("/") if r.before is None else r.path.count("/"), r.path))
        for row in rows:
            if row.undo and row.undo != "pending":
                continue
            resuming = row.undo == "pending"
            async with rt.session() as db:
                await begin_write(db)
                saved = await db.get(File, row.id)
                saved.undo = "pending"
                await db.commit()
            result = await filesystem(cp.restore, job, row, resuming=resuming)
            async with rt.session() as db:
                await begin_write(db)
                saved = await db.get(File, row.id)
                saved.undo = result
                await db.commit()
        async with rt.session() as db:
            await begin_write(db)
            job = await owned(db, rt.owner_id, job_id)
            job.status = "undone"
            await db.commit()
        await purge(rt, job_id)
    return await get(rt, job_id)


async def tick(rt):
    async with rt.session() as db:
        jobs = list((await db.scalars(select(Job).where(Job.owner_id == rt.owner_id,
            Job.checkpoint_deleted_at.is_(None)))).all())
    for job in jobs:
        try:
            if job.status == "undoing":
                await undo(rt, job.id)
            elif job.status in ("accepted", "undone") or (job.checkpoint_at and job.checkpoint_at < datetime.now(UTC) - timedelta(days=30)):
                with locked(job.id):
                    await purge(rt, job.id)
            elif job.turn_id and job.status in ("planning", "running"):
                await settle(rt, job.id)
            elif job.status == "ready_for_review" and job.finished_at is None:
                await settle(rt, job.id)
            elif not job.turn_id and job.status in ("planning", "checkpointing", "running") and job.created_at < datetime.now(UTC) - timedelta(minutes=5):
                with locked(job.id):
                    async with rt.session() as db:
                        await begin_write(db)
                        current = await owned(db, rt.owner_id, job.id)
                        if current.turn_id is None and current.status == job.status:
                            current.status = "ready_for_review" if current.checkpoint_at else "failed"
                            current.error = "Job preparation was interrupted. It will not run automatically."
                            await db.commit()
                if job.checkpoint_at:
                    await settle(rt, job.id)
                else:
                    with locked(job.id):
                        await filesystem(cp.remove, job.id)
        except HTTPException as exc:
            if exc.detail.get("error_code") != "job_busy":
                raise
