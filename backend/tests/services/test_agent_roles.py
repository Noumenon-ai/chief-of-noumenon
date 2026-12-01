"""Jobs exercise real planner/routine storage and the existing scripted CLI."""
import asyncio
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import delete, func, select
from app.core.config import settings
from app.db.models import Agent, AgentRole, Routine, RoutineRun, WorkItem, WorkItemRun, WorkItemEvent, WorkColumn, WorkBoard, Turn, Event, Notification
from app.schemas.agent_role import RoleConfig, RoleProgress
from app.services import agent_roles as roles, routine_service as routines, work_planner, work_execution, agent_store
from app.team import policy
from tests.services.thread_harness import cleanup, cli, owner, rt, sessions, wait_until, tools_on, pending_approval  # noqa: F401


@pytest.fixture(autouse=True)
async def job_cleanup(sessions, owner, cleanup, monkeypatch):
    monkeypatch.setattr(settings, "LOCAL_EXECUTION_ENABLED", True)
    yield
    async with sessions() as db:
        for role in (await db.scalars(select(AgentRole).where(AgentRole.owner_id == owner))).all():
            await roles.remove(db, owner, role.agent_id)
        await db.execute(delete(WorkItemEvent).where(WorkItemEvent.owner_id == owner))
        await db.execute(delete(WorkItemRun).where(WorkItemRun.owner_id == owner))
        await db.execute(delete(WorkItem).where(WorkItem.owner_id == owner))
        await db.execute(delete(WorkColumn).where(WorkColumn.board_id.in_(select(WorkBoard.id).where(WorkBoard.owner_id == owner))))
        await db.execute(delete(WorkBoard).where(WorkBoard.owner_id == owner))
        await db.execute(delete(Notification).where(Notification.owner_id == owner))
        await db.execute(delete(Agent).where(Agent.owner_id == owner))
        await db.commit()


@pytest.fixture
async def job(sessions, owner, tmp_path):
    async with sessions() as db:
        agent = Agent(owner_id=owner, name="Inbox", workspace_path=str(tmp_path))
        db.add(agent)
        await db.commit()
        return await roles.save(db, owner, agent.id, RoleConfig(title="Inbox manager", any_time=True).model_dump())


async def enqueue(sessions, owner, job, *, report=False):
    async with sessions() as db:
        await roles.set_state(db, owner, job.agent_id, "on", True)
        run = RoutineRun(routine_id=job.report_id if report else job.checkin_id, state="queued", trigger="schedule", scheduled_for=datetime.now(UTC))
        db.add(run)
        await db.commit()
        return run.id


async def add(sessions, owner, job, count):
    async with sessions() as db:
        items = []
        for n in range(count):
            item = await roles.add_todo(db, owner, job.agent_id, f"Task {n}")
            ready = await db.scalar(select(WorkColumn).where(WorkColumn.board_id == item.board_id, WorkColumn.key == "ready"))
            await work_planner.update_item(db, owner, item.id, item.revision, {"column_id": ready.id})
            items.append(item.id)
        return items


async def test_definition_exactly_two_paused_routines_and_sync(sessions, owner, job):
    async with sessions() as db:
        for _ in range(3):
            edited = await roles.save(db, owner, job.agent_id, RoleConfig(title="Changed", checkin_kind="weekdays", checkin_spec={"days":[1],"time":"10:00"}, report_frequency="weekly").model_dump())
            assert (edited.checkin_id, edited.report_id) == (job.checkin_id, job.report_id)
        rows = (await db.scalars(select(Routine).where(Routine.owner_id == owner))).all()
        assert len(rows) == 2
        assert all(r.paused and r.next_run_at is None and r.name.startswith("Changed") for r in rows)
        assert await routines.list_routines(db, owner) == []
        for rid in (job.checkin_id, job.report_id):
            with pytest.raises(routines.RoutineNotFound):
                await routines.run_now(db, owner, rid)
        await roles.remove(db, owner, job.agent_id)
        assert await db.scalar(select(func.count()).select_from(Routine).where(Routine.owner_id == owner)) == 0


async def test_switch_confirmation_and_pause_cancel_queue(sessions, owner, job):
    async with sessions() as db:
        with pytest.raises(HTTPException) as exc:
            await roles.set_state(db, owner, job.agent_id, "on")
        assert exc.value.status_code == 409
    run_id = await enqueue(sessions, owner, job)
    async with sessions() as db:
        for state in ("paused", "on", "off"):
            role = await roles.set_state(db, owner, job.agent_id, state, True)
            assert role.status == state
            for rid in (role.checkin_id, role.report_id):
                routine = await db.get(Routine, rid)
                assert routine.paused == (state != "on")
        assert (await db.get(RoutineRun, run_id)).state == "cancelled"


@pytest.mark.parametrize("instant,expected", [
    ("2026-11-30T13:59:00+00:00", False), ("2026-11-30T14:00:00+00:00", True),
    ("2026-11-30T22:00:00+00:00", False), ("2026-11-29T15:00:00+00:00", False),
    ("2026-07-06T13:00:00+00:00", True),
])
def test_timezone_days_and_window(instant, expected):
    config = RoleConfig(title="Job", timezone="America/New_York").model_dump()
    assert roles.working(config, datetime.fromisoformat(instant)) is expected


def test_overnight_day_boundary():
    config = RoleConfig(title="Job", timezone="Asia/Tokyo", days=[1], start="22:00", end="06:00").model_dump()
    assert roles.working(config, datetime(2026, 11, 30, 20, tzinfo=UTC))
    assert not roles.working(config, datetime(2026, 11, 30, 21, tzinfo=UTC))
    assert not roles.working(config, datetime(2026, 11, 29, 20, tzinfo=UTC))


async def test_outside_hours_never_creates_turn(sessions, owner, job, rt, cli):
    run_id = await enqueue(sessions, owner, job)
    async with sessions() as db:
        saved = await db.get(AgentRole, job.agent_id)
        saved.config = {**saved.config, "any_time": False, "days":[1], "start":"09:00", "end":"10:00"}
        await db.commit()
    scheduler = routines.RoutineScheduler(rt, clock=lambda: datetime(2026, 11, 29, 12, tzinfo=UTC))
    await scheduler._start(run_id)
    async with sessions() as db:
        run = await db.get(RoutineRun, run_id)
        assert run.state == "skipped" and run.thread_id is None
    assert cli.launches() == []


async def test_bounded_receipts_review_and_wrong_owner(sessions, owner, job, rt, cli):
    items = await add(sessions, owner, job, 5)
    run_id = await enqueue(sessions, owner, job)
    cli.script({"type":"hang"})
    scheduler = routines.RoutineScheduler(rt)
    await scheduler._start(run_id)
    async with sessions() as db:
        run = await db.get(RoutineRun, run_id)
        turn = await db.get(Turn, run.turn_id)
        active = SimpleNamespace(routine_run_id=run.id, turn_id=turn.id, thread_id=run.thread_id, agent_id=job.agent_id, owner_token=turn.owner_token)
        receipts = (await db.scalars(select(WorkItemRun).where(WorkItemRun.role_run_id == run.id))).all()
        assert len(receipts) == 3
        assert "standing duties" in run.prompt and str(items[0]) in run.prompt
        receipt = receipts[0]
        result = await roles.progress(db, owner, active, {"item_id":receipt.work_item_id,"status":"review","note":"Checked the result"})
        assert result["status"] == "review"
        item = await db.get(WorkItem, receipt.work_item_id)
        assert item.completed_at is None
        assert (await db.get(WorkColumn, item.column_id)).key == "review"
        assert (await work_execution.list_runs(db, owner, item.id))[0].thread_id == run.thread_id
        with pytest.raises(HTTPException):
            await roles.progress(db, "other-owner", active, {"item_id":item.id,"status":"review","note":"PRIVATE_MARKER"})
        with pytest.raises(HTTPException):
            await roles.progress(db, owner, active, {"item_id":items[-1],"status":"review","note":"Not reserved"})
    await rt.stop_turn(run.thread_id)
    await scheduler._follow(run_id)


@pytest.mark.parametrize("manual", [False, True])
async def test_report_database_counts_and_persistent_conversation(sessions, owner, job, rt, cli, manual):
    await add(sessions, owner, job, 4)
    scheduler = routines.RoutineScheduler(rt)
    for _ in range(2):
        if manual:
            async with sessions() as db:
                await roles.set_state(db, owner, job.agent_id, "paused")
                rid = (await roles.run_now(db, owner, job.agent_id, "report")).id
        else:
            rid = await enqueue(sessions, owner, job, report=True)
        await scheduler._start(rid)
        async def complete():
            await scheduler._follow(rid)
            async with sessions() as db:
                return (await db.get(RoutineRun, rid)).state == "completed"
        await wait_until(complete)
    async with sessions() as db:
        role = await db.get(AgentRole, job.agent_id)
        runs = (await db.scalars(select(RoutineRun).where(RoutineRun.routine_id == job.report_id))).all()
        assert len({r.thread_id for r in runs}) == 1
        assert all(r.outcome_details["role_report"]["counts"]["ready"] == 4 for r in runs)
        events = (await db.scalars(select(Event).where(Event.thread_id == role.report_thread_id, Event.type == "assistant.message"))).all()
        assert any("Next (Ready): 4" in e.data["text"] for e in events)
        assert await db.scalar(select(func.count()).select_from(Notification).where(Notification.run_id.in_([r.id for r in runs]))) == 2


async def test_restart_interrupted_never_replayed(sessions, owner, job, rt, cli):
    await add(sessions, owner, job, 1)
    rid = await enqueue(sessions, owner, job)
    scheduler = routines.RoutineScheduler(rt)
    await scheduler._claim(rid, datetime.now(UTC))
    recovered = await scheduler.recover()
    assert rid in recovered
    async with sessions() as db:
        assert (await db.get(RoutineRun, rid)).state == "interrupted"
        assert (await db.scalar(select(WorkItemRun).where(WorkItemRun.role_run_id == rid))) is not None
    await scheduler._start(rid)
    assert cli.launches() == []


async def test_delete_agent_removes_role_routines(sessions, owner, job):
    async with sessions() as db:
        await agent_store.delete_agent(db, job.agent_id)
        assert await db.get(AgentRole, job.agent_id) is None
        assert await db.get(Routine, job.checkin_id) is None
        assert await db.get(Routine, job.report_id) is None


def test_validation_presets_and_no_done_or_approval_authority():
    for title, duties in roles.PRESETS.values():
        config = RoleConfig(title=title, duties=duties)
        assert config.max_items == 3
    for data in ({"max_items":11}, {"title":" "}, {"timezone":"../../etc/passwd"}, {"duties":["x"*501]}, {"days":[9]}, {"checkin_spec":{"every_minutes":1}}):
        with pytest.raises(ValueError):
            RoleConfig.model_validate({"title":"Job", **data})
    with pytest.raises(ValidationError):
        RoleProgress(item_id=1, status="done", note="PRIVATE_MARKER")
    assert policy.automatic("mcp__team__approve", "ask", None, {}) == ("denied", "no_team")
    assert policy.automatic("mcp__team__job_progress", "plan", None, {}) == ("denied", "plan_mode")


async def test_real_mcp_progress_and_self_only_backlog(sessions, owner, job, rt, monkeypatch, tmp_path):
    import json
    import sys
    from app.services import local_claude_runner
    from tests.services.thread_harness import Cli, FAKE_CLI
    monkeypatch.setattr(settings, "LOCAL_TOOLS_ENABLED", True)
    fake = Cli(tmp_path / "role-plan.json")
    original = local_claude_runner.build_args
    monkeypatch.setattr(local_claude_runner, "resolve_claude_executable", lambda: tmp_path / "claude")
    def arguments(executable, session_id, tools=False, resume=False, approval_mode=None, **extra):
        actual = original(executable, session_id, tools=tools, resume=resume, approval_mode=approval_mode, **extra)
        if "--mcp-config" in actual:
            fake.plan.with_name("mcp.json").write_text(actual[actual.index("--mcp-config") + 1])
        return [sys.executable, str(FAKE_CLI), str(fake.plan), "resume" if resume else "new", session_id, "1" if tools else "0", approval_mode or "ask"]
    monkeypatch.setattr(local_claude_runner, "build_args", arguments)
    items = await add(sessions, owner, job, 1)
    scheduler = routines.RoutineScheduler(rt)
    for name, args, expected in [
        ("job_progress", {"item_id":items[0],"status":"review","note":"Verified the work"}, "review"),
        ("job_add_todo", {"title":"Proposed next task"}, "backlog"),
        ("job_add_todo", {"title":"Wrong bot", "agent_id":job.agent_id + 1000}, "self_only"),
    ]:
        fake.script({"type":"tool", "tool_name":"mcp__team__" + name, "tool_input":args})
        rid = await enqueue(sessions, owner, job)
        # Standing duties keep later check-ins meaningful after Review.
        async with sessions() as db:
            role = await db.get(AgentRole, job.agent_id)
            role.config = {**role.config, "duties":["Review new work"]}
            await db.commit()
        await scheduler._start(rid)
        async def settled():
            await scheduler._follow(rid)
            async with sessions() as db:
                return (await db.get(RoutineRun, rid)).state in ("completed", "failed")
        await wait_until(settled)
        results = fake.log("mcp_result")
        assert results, fake.log()
        assert expected in json.loads(results[-1]["content"]).values(), results[-1]


async def test_reports_are_not_blocked_by_owner_approval_wait(sessions, owner, job, rt):
    await add(sessions, owner, job, 1)
    rid = await enqueue(sessions, owner, job)
    await routines.RoutineScheduler(rt)._claim(rid, datetime.now(UTC))
    async with sessions() as db:
        run = await db.get(RoutineRun, rid)
        run.state = "needs_input"
        run.started_at = datetime.now(UTC)
        await db.commit()
    report_id = await enqueue(sessions, owner, job, report=True)
    scheduler = routines.RoutineScheduler(rt)
    claimed = await scheduler._claim(report_id, datetime.now(UTC))
    assert claimed is not None and claimed[0].state == "running"
    assert claimed[0].outcome_details["role_report"]["counts"]["approval_waiting"] == 1


async def test_priority_and_empty_checkin_without_model(sessions, owner, job, rt, cli):
    scheduler = routines.RoutineScheduler(rt)
    empty_id = await enqueue(sessions, owner, job)
    await scheduler._start(empty_id)
    async with sessions() as db:
        empty = await db.get(RoutineRun, empty_id)
        assert empty.state == "completed" and empty.outcome == "no_change" and empty.thread_id is None
    assert cli.launches() == []
    ids = await add(sessions, owner, job, 4)
    async with sessions() as db:
        item = await db.get(WorkItem, ids[-1])
        await work_planner.update_item(db, owner, item.id, item.revision, {"priority":"urgent"})
    rid = await enqueue(sessions, owner, job)
    await scheduler._claim(rid, datetime.now(UTC))
    async with sessions() as db:
        chosen = list(await db.scalars(select(WorkItemRun.work_item_id).where(WorkItemRun.role_run_id == rid)))
        assert len(chosen) == 3 and ids[-1] in chosen


def test_next_checkin_projects_working_hours():
    # The interval anchor must match this scenario, independent of the day the suite runs.
    config = RoleConfig(title="Job", timezone="America/New_York", checkin_spec={
        "every_minutes": 60, "anchor": "2026-11-29T12:00:00+00:00",
    }).model_dump()
    role = SimpleNamespace(status="on", config=config)
    routine = SimpleNamespace(paused=False, next_run_at=datetime(2026, 11, 29, 12, tzinfo=UTC),
                              schedule_kind="interval", schedule_spec=config["checkin_spec"], timezone=config["timezone"])
    upcoming = roles.next_work_at(role, routine)
    assert upcoming is not None and roles.working(config, upcoming)
    assert upcoming.astimezone(roles.schedules.zone(config["timezone"])).weekday() == 0
    assert upcoming == datetime(2026, 11, 30, 14, tzinfo=UTC)


async def test_running_checkin_stops_when_working_window_ends(sessions, owner, job, rt, cli):
    await add(sessions, owner, job, 1)
    rid = await enqueue(sessions, owner, job)
    async with sessions() as db:
        role = await db.get(AgentRole, job.agent_id)
        role.config = {**role.config, "any_time":False, "days":[1], "start":"09:00", "end":"10:00"}
        await db.commit()
    now = datetime(2026, 11, 30, 9, 59, tzinfo=UTC)
    scheduler = routines.RoutineScheduler(rt, clock=lambda: now)
    cli.script({"type":"hang"})
    await scheduler._start(rid)
    now = datetime(2026, 11, 30, 10, tzinfo=UTC)
    await scheduler._follow(rid)
    async with sessions() as db:
        run = await db.get(RoutineRun, rid)
        assert run.state == "cancelled" and "working hours" in run.error
        turn_id = run.turn_id
    async def stopped():
        async with sessions() as db:
            return (await db.get(Turn, turn_id)).status == "cancelled"
    await wait_until(stopped)


@pytest.mark.parametrize("status", ["on", "paused", "off"])
async def test_save_keeps_status_and_updates_schedules(sessions, owner, job, status):
    async with sessions() as db:
        await roles.set_state(db, owner, job.agent_id, status, True)
        changed = await roles.save(db, owner, job.agent_id, RoleConfig(title="Edited", checkin_spec={"every_minutes": 90}).model_dump())
        assert changed.status == status
        for rid in (changed.checkin_id, changed.report_id):
            routine = await db.get(Routine, rid)
            assert routine.paused == (status != "on")
            assert (routine.next_run_at is not None) == (status == "on")
            assert routine.name.startswith("Edited")


@pytest.mark.parametrize("status", ["on", "paused"])
@pytest.mark.parametrize("kind", ["checkin", "report"])
async def test_manual_role_runs_outside_hours_and_rejects_duplicate(sessions, owner, job, rt, cli, status, kind):
    await add(sessions, owner, job, 1)
    async with sessions() as db:
        await roles.save(db, owner, job.agent_id, RoleConfig(title="Manual job", checkin_kind="manual", checkin_spec={}, days=[1], start="09:00", end="10:00").model_dump())
        await roles.set_state(db, owner, job.agent_id, status, True)
        run = await roles.run_now(db, owner, job.agent_id, kind)
        rid = run.id
        assert run.trigger == "manual" and run.state == "queued"
        for other_kind in ("checkin", "report"):
            with pytest.raises(HTTPException, match="already has a run"):
                await roles.run_now(db, owner, job.agent_id, other_kind)
    cli.script({"type": "hang"})
    scheduler = routines.RoutineScheduler(rt, clock=lambda: datetime(2026, 11, 29, 12, tzinfo=UTC))
    await scheduler._start(rid)
    await scheduler._follow(rid)
    async with sessions() as db:
        run = await db.get(RoutineRun, rid)
        assert run.state == "running" and run.thread_id is not None
        if kind == "checkin":
            receipt = await db.scalar(select(WorkItemRun).where(WorkItemRun.role_run_id == rid))
            turn = await db.get(Turn, run.turn_id)
            active = SimpleNamespace(routine_run_id=rid, turn_id=turn.id, thread_id=run.thread_id, agent_id=job.agent_id, owner_token=turn.owner_token)
            result = await roles.progress(db, owner, active, {"item_id": receipt.work_item_id, "status": "review", "note": "Owner requested this check-in"})
            assert result["status"] == "review"
        else:
            assert run.outcome_details["role_report"]["counts"]["ready"] == 1
        with pytest.raises(HTTPException, match="already has a run"):
            await roles.run_now(db, owner, job.agent_id, kind)
    await rt.stop_turn(run.thread_id)
    await scheduler._follow(rid)


@pytest.mark.parametrize("kind", ["checkin", "report"])
async def test_manual_role_refuses_off_archived_and_wrong_owner(sessions, owner, job, kind):
    async with sessions() as db:
        with pytest.raises(HTTPException, match="Off"):
            await roles.run_now(db, owner, job.agent_id, kind)
        with pytest.raises(HTTPException) as exc:
            await roles.run_now(db, "different-owner", job.agent_id, kind)
        assert exc.value.status_code == 404
        await roles.set_state(db, owner, job.agent_id, "on", True)
        agent = await db.get(Agent, job.agent_id)
        agent.archived_at = datetime.now(UTC)
        await db.commit()
        with pytest.raises(HTTPException, match="Unarchive"):
            await roles.run_now(db, owner, job.agent_id, kind)


async def test_simultaneous_owner_actions_admit_only_one(sessions, owner, job):
    async with sessions() as db:
        await roles.set_state(db, owner, job.agent_id, "on", True)

    async def request(kind):
        async with sessions() as db:
            try:
                return await roles.run_now(db, owner, job.agent_id, kind)
            except HTTPException as exc:
                return exc

    results = await asyncio.gather(request("checkin"), request("report"))
    assert sum(isinstance(result, RoutineRun) for result in results) == 1
    refused = next(result for result in results if isinstance(result, HTTPException))
    assert refused.status_code == 409 and "already has a run" in str(refused.detail)


async def test_manual_paused_checkin_keeps_approval_and_notifications(sessions, owner, job, rt, cli, tools_on):
    await add(sessions, owner, job, 1)
    async with sessions() as db:
        await roles.set_state(db, owner, job.agent_id, "paused")
        rid = (await roles.run_now(db, owner, job.agent_id, "checkin")).id
    cli.script({"type": "tool", "tool_name": "Bash", "tool_input": {"command": "git status -s"}}, {"type": "chat"})
    scheduler = routines.RoutineScheduler(rt)
    await scheduler._start(rid)
    async with sessions() as db:
        run = await db.get(RoutineRun, rid)
    approval = await pending_approval(sessions, run.thread_id)
    await scheduler._follow(rid)
    async with sessions() as db:
        assert (await db.get(RoutineRun, rid)).state == "needs_input"
        assert await db.scalar(select(Notification.id).where(Notification.run_id == rid, Notification.kind == "routine_needs_input"))
        with pytest.raises(HTTPException, match="already has a run"):
            await roles.run_now(db, owner, job.agent_id, "report")
    assert await rt.answer_approval(approval.id, "deny")

    async def settled():
        await scheduler._follow(rid)
        async with sessions() as db:
            return (await db.get(RoutineRun, rid)).state == "completed"

    await wait_until(settled)
