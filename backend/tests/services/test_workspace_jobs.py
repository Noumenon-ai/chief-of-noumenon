import asyncio
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import delete, select

from app.db.models import Agent, Thread, Turn, WorkspaceJob as Job, WorkspaceJobFile as File
from app.schemas.workspace_job import JobCreate
from app.services import job_checkpoints as cp, workspace_jobs as jobs
from app.services.provider_adapter import Capabilities, ProviderStatus, TurnOutcome
from app.services.thread_store import ThreadBusy, list_all_events
from tests.services.thread_harness import cleanup, cli, owner, rt, sessions, finished, wait_until  # noqa: F401


@pytest.fixture(autouse=True)
async def job_cleanup(sessions, owner):
    yield
    async with sessions() as db:
        ids = select(Job.id).where(Job.owner_id == owner)
        await db.execute(delete(File).where(File.job_id.in_(ids)))
        await db.execute(delete(Job).where(Job.owner_id == owner))
        await db.execute(delete(Agent).where(Agent.owner_id == owner))
        await db.commit()


@pytest.fixture
async def conversation(rt, sessions, owner, tmp_path, cli):
    workspace = tmp_path / "work"
    workspace.mkdir()
    (workspace / "original").write_text("before")
    async with sessions() as db:
        agent = Agent(owner_id=owner, name="Job agent", workspace_path=str(workspace), memory_enabled=False)
        db.add(agent)
        await db.commit()
    return await rt.create_thread(agent_id=agent.id)


def payload(thread, **kwargs):
    return JobCreate(thread_id=thread.id, agent_id=thread.agent_id, goal="Update the files", request_key=uuid4().hex, **kwargs)


async def planned(rt, sessions, conversation):
    job = await jobs.create(rt, payload(conversation), configuration_allowed=True)
    async def waiting():
        return (await jobs.get(rt, job.id)).status == "waiting_for_approval"
    await wait_until(waiting)
    return await jobs.get(rt, job.id)


async def reviewed(rt, job):
    async def ready():
        return (await jobs.get(rt, job.id)).status == "ready_for_review"
    await wait_until(ready)
    return await jobs.get(rt, job.id)


class ScriptedEngine:
    key = "claude"
    capabilities = Capabilities(plan=True, tools=True, approvals=True)
    def new_session_id(self):
        return None
    async def status(self):
        return ProviderStatus(ready=True)
    async def run_turn(self, ctx, sink, gate):
        from app.services.api_tools import Tools
        if ctx.approval_mode == "plan":
            tools = Tools(ctx, sink, gate)
            refused = await tools.local("write", {"path": "forbidden", "content": "bad"})
            assert "read only" in refused["error"]
            handle = await gate.open(request_id="write", tool="api__write", input={"path": "forbidden", "content": "bad"}, summary="write", kind="tool")
            assert (await gate.decide(handle)).kind == "deny"
            return TurnOutcome("succeeded", result="Plan: update original and create output.")
        (ctx.workspace / "original").write_text("after")
        (ctx.workspace / "created").write_text("new")
        return TurnOutcome("succeeded", result="Updated original; created output.")


async def test_plan_write_refused_approve_checkpoint_result_undo(rt, sessions, conversation):
    rt.adapters["claude"] = ScriptedEngine()
    job = await planned(rt, sessions, conversation)
    assert not (Path(conversation.workspace_path) / "forbidden").exists()
    assert not cp.storage(job.id).exists()
    with pytest.raises(ThreadBusy):
        await rt.send_turn(conversation.id, "bypass plan")
    await jobs.act(rt, job.id, "approve", configuration_allowed=True)
    job = await reviewed(rt, job)
    async with sessions() as db:
        rows = (await db.scalars(select(File).where(File.job_id == job.id, File.change.is_not(None)))).all()
    assert {r.path: r.change for r in rows} == {"original": "changed", "created": "created"}
    assert (cp.storage(job.id) / next(r.before["sha256"] for r in rows if r.path == "original")).read_text() == "before"
    result = await jobs.undo(rt, job.id)
    assert result.status == "undone"
    assert (Path(job.workspace) / "original").read_text() == "before"
    assert not (Path(job.workspace) / "created").exists()
    assert not cp.storage(job.id).exists()
    assert (await jobs.undo(rt, job.id)).status == "undone"


async def test_change_cancel_duplicate_and_wrong_owner(rt, sessions, conversation):
    data = payload(conversation)
    first = await jobs.create(rt, data, configuration_allowed=False)
    repeated = await jobs.create(rt, data, configuration_allowed=False)
    assert first.id == repeated.id
    await finished(sessions, conversation.id)
    async def waiting():
        return (await jobs.get(rt, first.id)).status == "waiting_for_approval"
    await wait_until(waiting)
    await jobs.act(rt, first.id, "change", correction="Include tests")
    await finished(sessions, conversation.id, 2)
    await wait_until(waiting)
    cancelled = await jobs.act(rt, first.id, "cancel")
    assert cancelled.status == "cancelled"
    with pytest.raises(HTTPException):
        await jobs.act(rt, first.id, "approve")
    async with sessions() as db:
        with pytest.raises(HTTPException) as exc:
            await jobs.owned(db, "another-owner", first.id)
        assert exc.value.status_code == 404


async def test_no_plan_capability_refused(rt, conversation):
    rt.adapters["claude"].capabilities = Capabilities()
    with pytest.raises(HTTPException) as exc:
        await jobs.create(rt, payload(conversation), configuration_allowed=True)
    assert exc.value.detail["error_code"] == "job_plan_unsupported"


async def test_accept_cleanup_and_scheduled_expiry(rt, sessions, conversation):
    rt.adapters["claude"] = ScriptedEngine()
    job = await planned(rt, sessions, conversation)
    await jobs.act(rt, job.id, "approve")
    job = await reviewed(rt, job)
    await jobs.act(rt, job.id, "accept")
    assert not cp.storage(job.id).exists()
    assert (Path(job.workspace) / "original").read_text() == "after"
    job = await planned(rt, sessions, conversation)
    await jobs.act(rt, job.id, "approve")
    await reviewed(rt, job)
    async with sessions() as db:
        saved = await db.get(Job, job.id)
        saved.checkpoint_at = datetime.now(UTC) - timedelta(days=31)
        await db.commit()
    await jobs.tick(rt)
    assert not cp.storage(job.id).exists()
    with pytest.raises(HTTPException) as exc:
        await jobs.undo(rt, job.id)
    assert exc.value.detail["error_code"] == "checkpoint_expired"


async def test_restart_mid_undo_reconciles_intent_and_preserves_later_edit(rt, sessions, conversation, monkeypatch):
    rt.adapters["claude"] = ScriptedEngine()
    job = await planned(rt, sessions, conversation)
    await jobs.act(rt, job.id, "approve")
    await reviewed(rt, job)
    original = cp.restore
    def crash_after_write(*args, **kwargs):
        result = original(*args, **kwargs)
        assert result == "restored"
        raise RuntimeError("simulated process exit before progress commit")
    monkeypatch.setattr(cp, "restore", crash_after_write)
    with pytest.raises(RuntimeError):
        await jobs.undo(rt, job.id)
    assert (await jobs.get(rt, job.id)).status == "undoing"
    monkeypatch.setattr(cp, "restore", original)
    (Path(job.workspace) / "original").write_text("later edit")
    from app.services.thread_runtime import ThreadRuntime
    fresh = ThreadRuntime(adapters=rt.adapters, _session_factory=sessions, owner_id=rt.owner_id)
    try:
        await jobs.tick(fresh)
    finally:
        await fresh.shutdown()
    assert (await jobs.get(rt, job.id)).status == "undone"
    assert (Path(job.workspace) / "original").read_text() == "later edit"
    async with sessions() as db:
        rows = (await db.scalars(select(File).where(File.job_id == job.id))).all()
    assert {r.path: r.undo for r in rows} == {"original": "edited_after_job", "created": "restored"}


async def test_two_conversations_cannot_claim_same_workspace(rt, sessions, conversation):
    second = await rt.create_thread(agent_id=conversation.agent_id)
    results = await asyncio.gather(
        jobs.create(rt, payload(conversation), configuration_allowed=True),
        jobs.create(rt, payload(second), configuration_allowed=True), return_exceptions=True)
    assert sum(isinstance(result, HTTPException) and result.status_code == 409 for result in results) == 1
    started = next(result for result in results if isinstance(result, Job))
    await finished(sessions, started.thread_id)


async def test_failed_and_stopped_execution_still_has_result(rt, sessions, conversation):
    class FailedEngine(ScriptedEngine):
        status_to_return = "failed"
        async def run_turn(self, ctx, sink, gate):
            result = await super().run_turn(ctx, sink, gate)
            if ctx.approval_mode == "plan":
                return result
            return TurnOutcome(self.status_to_return, partial_text="Partial work")
    adapter = FailedEngine()
    rt.adapters["claude"] = adapter
    for outcome in ("failed", "cancelled"):
        adapter.status_to_return = outcome
        job = await planned(rt, sessions, conversation)
        await jobs.act(rt, job.id, "approve")
        job = await reviewed(rt, job)
        assert job.outcome == outcome
        assert job.error
        await jobs.undo(rt, job.id)


async def test_checkpoint_failure_never_launches_execution(rt, sessions, conversation, monkeypatch):
    job = await planned(rt, sessions, conversation)
    def failed(*args, **kwargs):
        raise OSError("disk full")
    monkeypatch.setattr(cp, "snapshot", failed)
    with pytest.raises(HTTPException) as exc:
        await jobs.act(rt, job.id, "approve")
    assert exc.value.detail["error_code"] == "checkpoint_failed"
    assert (await jobs.get(rt, job.id)).status == "waiting_for_approval"
    async with sessions() as db:
        turns = (await db.scalars(select(Turn).where(Turn.thread_id == conversation.id))).all()
    assert len(turns) == 1


async def test_unstarted_execution_retries_incomplete_result_without_replaying(rt, sessions, conversation, monkeypatch):
    job = await planned(rt, sessions, conversation)
    snapshot = cp.snapshot
    def unavailable_result(*args, **kwargs):
        if not kwargs["copy"]:
            raise OSError("workspace temporarily unavailable")
        return snapshot(*args, **kwargs)
    async def unavailable_engine(*args, **kwargs):
        raise RuntimeError("engine unavailable")
    monkeypatch.setattr(cp, "snapshot", unavailable_result)
    monkeypatch.setattr(rt, "send_turn", unavailable_engine)
    job = await jobs.act(rt, job.id, "approve")
    assert job.status == "ready_for_review"
    assert job.finished_at is None
    assert job.turn_id is None
    monkeypatch.setattr(cp, "snapshot", snapshot)
    await jobs.tick(rt)
    job = await jobs.get(rt, job.id)
    assert job.finished_at is not None
    assert job.outcome == "failed"
    async with sessions() as db:
        turns = (await db.scalars(select(Turn).where(Turn.thread_id == conversation.id))).all()
    assert len(turns) == 1


async def test_cancelled_undo_keeps_lock_until_file_operation_finishes(rt, sessions, conversation, monkeypatch):
    import threading
    rt.adapters["claude"] = ScriptedEngine()
    job = await planned(rt, sessions, conversation)
    await jobs.act(rt, job.id, "approve")
    await reviewed(rt, job)
    entered, release = threading.Event(), threading.Event()
    original = cp.restore
    def slow_restore(*args, **kwargs):
        entered.set()
        assert release.wait(5)
        return original(*args, **kwargs)
    monkeypatch.setattr(cp, "restore", slow_restore)
    pending = asyncio.create_task(jobs.undo(rt, job.id))
    try:
        await wait_until(entered.is_set)
        pending.cancel()
        await asyncio.sleep(0)
        assert not pending.done()
        with pytest.raises(HTTPException) as exc:
            with jobs.locked(job.id):
                pass
        assert exc.value.detail["error_code"] == "job_busy"
    finally:
        release.set()
        with pytest.raises(asyncio.CancelledError):
            await pending
    monkeypatch.setattr(cp, "restore", original)
    await jobs.undo(rt, job.id)
    assert (Path(job.workspace) / "original").read_text() == "before"


async def test_job_turn_display_metadata_preserves_engine_instructions(rt, sessions, conversation):
    prompts = []

    class CaptureEngine(ScriptedEngine):
        async def run_turn(self, ctx, sink, gate):
            prompts.append(ctx.prompt)
            return await super().run_turn(ctx, sink, gate)

    rt.adapters["claude"] = CaptureEngine()
    job = await planned(rt, sessions, conversation)
    await jobs.act(rt, job.id, "change", correction="Include tests")
    await finished(sessions, conversation.id, 2)

    async def waiting():
        return (await jobs.get(rt, job.id)).status == "waiting_for_approval"

    await wait_until(waiting)
    await jobs.act(rt, job.id, "approve", configuration_allowed=True)
    await reviewed(rt, job)
    async with sessions() as db:
        events = await list_all_events(db, conversation.id)
        thread = await db.get(Thread, conversation.id)
        assert thread.title == job.goal
        started = [e for e in events if e.type == "turn.started"]
        assert len(started) == 3
        for event, phase in zip(started, ["planning", "planning", "execution"], strict=True):
            assert event.data["workspace_job"] == {"id": job.id, "phase": phase, "goal": job.goal}
            turn = await db.get(Turn, event.turn_id)
            assert turn.prompt_text == event.data["prompt_text"]
        assert "Read only; do not change files" in started[0].data["prompt_text"]
        assert "Correction to the previous plan:\nInclude tests" in started[1].data["prompt_text"]
        assert "Execute the approved plan" in started[2].data["prompt_text"]
        assert job.plan in started[2].data["prompt_text"]
    assert len(prompts) == 3
    for event, prompt in zip(started, prompts, strict=True):
        assert event.data["prompt_text"] in prompt
