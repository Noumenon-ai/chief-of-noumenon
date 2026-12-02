"""Shared setup for the script routine tests: a box that records what it was asked to run and never
executes anything, a scheduler with a clock moved by hand, and small helpers."""
import asyncio
from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.core import script_sandbox
from app.db.models import ScriptRoutine, ScriptRoutineRun, ScriptRoutineVersion
from app.services import agent_store, script_routines

T0 = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
SCRIPT = "import pathlib\nprint(len(list(pathlib.Path('.').iterdir())))\n"
EVERY_30 = {"kind": "interval", "every_minutes": 30}


class Clock:
    def __init__(self, now: datetime = T0) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now

    def advance(self, **delta) -> datetime:
        self.now += timedelta(**delta)
        return self.now


def result(exit_code=0, stdout=b"", stderr=b"", *, timed_out=False, truncated=False, duration_ms=12):
    return script_sandbox.Result(exit_code=None if timed_out else exit_code, timed_out=timed_out, stdout=stdout, stderr=stderr,
                                 truncated=truncated, duration_ms=duration_ms)


class FakeBox:
    """Stands where the sandbox stands. It records each run it is asked for and returns a prepared result."""
    MECHANISM = "fake-box"

    def __init__(self) -> None:
        self.calls: list[dict] = []
        self.result = result()
        self.place = True
        self.hold: asyncio.Event | None = None

    async def availability(self, *, fresh: bool = False) -> dict:
        return {"available": self.place, "mechanism": self.MECHANISM if self.place else None,
                "reason": None if self.place else "bubblewrap is not installed."}

    async def run(self, script, workspace, *, timezone, network, timeout):
        if not self.place:
            raise script_sandbox.NoIsolatedPlace("bubblewrap is not installed.")
        self.calls.append({"script": script, "workspace": workspace, "timezone": timezone, "network": network, "timeout": timeout})
        if self.hold is not None:
            await self.hold.wait()
        return self.result


async def make_agent(sessions, owner, tmp_path, name="Analyst", mode="ask", **more):
    folder = tmp_path / ("bot-" + name.replace(" ", "-"))
    folder.mkdir(exist_ok=True)
    async with sessions() as db:
        return await agent_store.create_agent(db, owner_id=owner, name=name, provider="claude", approval_mode=mode,
                                              workspace_path=str(folder), memory_enabled=False, recall_enabled=False, **more)


def clean(**over):
    values = {"name": "Count files", "schedule": EVERY_30, "script": SCRIPT,
              "explanation": "Counts the files in my folder.", "default_timezone": "UTC", "now": T0}
    return script_routines.check_proposal(**{**values, **over})


async def propose(sessions, owner, agent, **over):
    async with sessions() as db:
        routine, version, change = await script_routines.propose(db, owner, agent.id, clean(**over), turn_id=1, thread_id=None)
    return routine, version, change


async def approve(sessions, owner, routine_id, *, now=T0):
    async with sessions() as db:
        proposal = await script_routines._version(db, routine_id, "proposed")
        return await script_routines.approve(db, owner, routine_id, sha256=proposal.sha256,
                                             needs_network=bool(proposal.needs_network), now=now)


async def approved(sessions, owner, agent, **over):
    routine, _, _ = await propose(sessions, owner, agent, **over)
    return await approve(sessions, owner, routine.id)


async def switched_on(sessions, owner, agent, runner, **over):
    """Approved, tested once and switched on: the state in which the schedule runs it."""
    routine = await approved(sessions, owner, agent, **over)
    await runner.run(routine.id, "test")
    runner.sandbox.calls.clear()
    async with sessions() as db:
        return await script_routines.set_enabled(db, owner, routine.id, True, now=runner.clock())


async def row(sessions, routine_id):
    async with sessions() as db:
        return await db.get(ScriptRoutine, routine_id)


async def run_rows(sessions, routine_id):
    async with sessions() as db:
        return list(await db.scalars(select(ScriptRoutineRun).where(ScriptRoutineRun.routine_id == routine_id).order_by(ScriptRoutineRun.id)))


async def version_rows(sessions, routine_id):
    async with sessions() as db:
        return list(await db.scalars(select(ScriptRoutineVersion).where(ScriptRoutineVersion.routine_id == routine_id)
                                     .order_by(ScriptRoutineVersion.id)))


async def settle(runner):
    """Wait for the runs the scheduler started in the background."""
    while runner.tasks:
        await asyncio.gather(*list(runner.tasks), return_exceptions=True)
