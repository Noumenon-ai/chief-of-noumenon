"""The owner's side of script routines (docs/SCRIPT_ROUTINES.md).

This is where a script becomes runnable, and the only place. Approving, rejecting, editing, testing,
running, switching on or off and deleting all need the owner's signed-in admin session: a paired chat
device may look but not decide (app/auth/policy.py lists only the reads, and every handler below checks
again), and an assistant or browser-extension credential reaches none of it. Bots never use these
routes: they can only propose (app/services/script_routines_bridge.py), and no approval mode, saved
rule or grant of the conversation gate applies here.

Scripts, explanations and run output are untrusted text. They leave only inside JSON bodies.
"""
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from pydantic import BaseModel, ConfigDict, Field

from app.auth.routes import current_principal
from app.routers.threads import get_runtime
from app.services import routine_service, script_routines
from app.services.local_access_policy import require_local_access


def _data_only(response: Response) -> None:
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/script-routines", tags=["Script routines"],
                   dependencies=[Depends(require_local_access), Depends(_data_only)])
Identifier = Annotated[int, Path(gt=0, le=script_routines.MAX_ID)]
STATUS = {"not_found": 404, "too_large": 413, "rate_limited": 429, "busy": 409, "no_proposal": 409, "proposal_changed": 409,
          "nothing_changed": 409, "not_approved": 409, "needs_test": 409, "agent_missing": 409, "no_isolated_place": 409,
          "confirmation_required": 422}


class ScheduleView(BaseModel):
    kind: str
    spec: dict[str, Any]
    timezone: str
    summary: str
    next_runs: list[datetime]


class RunSummary(BaseModel):
    id: int
    routine_id: int
    trigger: str
    state: str
    sha256: str | None
    mechanism: str | None
    started_at: datetime
    duration_ms: int | None
    exit_code: int | None
    truncated: bool
    woke_bot: bool
    thread_id: int | None
    notices: int
    error: str | None


class RunDetail(RunSummary):
    output: str


class VersionView(BaseModel):
    id: int
    name: str
    schedule: ScheduleView
    needs_network: bool
    timeout_seconds: int
    script: str
    sha256: str
    size_bytes: int
    line_count: int
    explanation: str
    created_by: str
    thread_id: int | None
    created_at: datetime
    approved_at: datetime | None


class Summary(BaseModel):
    id: int
    agent_id: int
    name: str
    schedule: ScheduleView
    needs_network: bool
    timeout_seconds: int
    status: str
    approved_sha256: str | None
    tested: bool
    enabled: bool
    paused_reason: str | None
    next_run_at: datetime | None
    last_run_at: datetime | None
    has_proposal: bool
    proposal_sha256: str | None
    last_run: RunSummary | None
    run_count: int
    wake_count: int
    consecutive_failures: int
    created_at: datetime
    updated_at: datetime


class Detail(Summary):
    approved: VersionView | None
    proposal: VersionView | None
    limits: dict[str, int]


class Availability(BaseModel):
    available: bool
    mechanism: str | None
    reason: str | None


class ApproveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    # What the owner's card showed: the digest of the script they read and whether it asks for network.
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    needs_network: bool


class ScriptRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    script: str = Field(min_length=1)
    # The owner confirmed that saving approves exactly this text.
    confirm: bool


class EnabledRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    enabled: bool


class Started(BaseModel):
    run_id: int


class Rejected(BaseModel):
    removed: bool


def _refusal(exc: script_routines.ScriptRoutineError) -> HTTPException:
    return HTTPException(STATUS.get(exc.code, 422), detail={"error_code": exc.code, "message": str(exc)})


def _owner_only(principal=Depends(current_principal)):
    if not principal.is_admin:
        raise HTTPException(403, detail={"error_code": "scope_denied",
                                         "message": "Deciding about a script routine needs the owner's own session on the computer."})
    return principal


def _limited(rt) -> None:
    if not script_routines.owner_changes.hit(rt.owner_id):
        raise _refusal(script_routines.ScriptRoutineError("rate_limited", "Too many changes in a minute. Wait a moment."))


def _runner(sch):
    return script_routines.runner_for(sch)


@router.get("", response_model=list[Summary])
async def list_script_routines(agent_id: Annotated[int | None, Query(gt=0, le=script_routines.MAX_ID)] = None, rt=Depends(get_runtime)):
    async with rt.session() as db:
        return await script_routines.list_routines(db, rt.owner_id, agent_id)


@router.get("/availability", response_model=Availability)
async def availability(sch=Depends(routine_service.get_scheduler)):
    """Whether this computer has an isolated place to run an approved script."""
    return await _runner(sch).available()


@router.get("/{routine_id}", response_model=Detail)
async def read_script_routine(routine_id: Identifier, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            return await script_routines.detail(db, rt.owner_id, routine_id)
    except script_routines.ScriptRoutineError as exc:
        raise _refusal(exc) from None


@router.get("/{routine_id}/runs", response_model=list[RunDetail])
async def list_runs(routine_id: Identifier, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            return [script_routines.run_view(run) for run in await script_routines.runs(db, rt.owner_id, routine_id)]
    except script_routines.ScriptRoutineError as exc:
        raise _refusal(exc) from None


@router.get("/{routine_id}/runs/{run_id}", response_model=RunDetail)
async def read_run(routine_id: Identifier, run_id: Identifier, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            return script_routines.run_view(await script_routines.get_run(db, rt.owner_id, routine_id, run_id))
    except script_routines.ScriptRoutineError as exc:
        raise _refusal(exc) from None


@router.post("/{routine_id}/proposal/approve", response_model=Detail)
async def approve_proposal(routine_id: Identifier, body: ApproveRequest, rt=Depends(get_runtime), _=Depends(_owner_only)):
    """The owner's own answer on the card. Admin session only: no device, bot, mode, rule or grant reaches it."""
    _limited(rt)
    try:
        async with rt.session() as db:
            await script_routines.approve(db, rt.owner_id, routine_id, sha256=body.sha256, needs_network=body.needs_network)
            return await script_routines.detail(db, rt.owner_id, routine_id)
    except script_routines.ScriptRoutineError as exc:
        raise _refusal(exc) from None


@router.post("/{routine_id}/proposal/reject", response_model=Rejected)
async def reject_proposal(routine_id: Identifier, rt=Depends(get_runtime), _=Depends(_owner_only)):
    _limited(rt)
    try:
        async with rt.session() as db:
            return Rejected(removed=await script_routines.reject(db, rt.owner_id, routine_id))
    except script_routines.ScriptRoutineError as exc:
        raise _refusal(exc) from None


@router.put("/{routine_id}/script", response_model=Detail)
async def edit_script(routine_id: Identifier, body: ScriptRequest, rt=Depends(get_runtime), _=Depends(_owner_only)):
    """The owner's own edit. Saving approves exactly this text, so the request must say the owner confirmed that."""
    _limited(rt)
    if body.confirm is not True:
        raise _refusal(script_routines.ScriptRoutineError("confirmation_required", "Confirm that saving approves this exact script."))
    try:
        async with rt.session() as db:
            await script_routines.owner_edit(db, rt.owner_id, routine_id, body.script)
            return await script_routines.detail(db, rt.owner_id, routine_id)
    except script_routines.ScriptRoutineError as exc:
        raise _refusal(exc) from None


@router.put("/{routine_id}/enabled", response_model=Detail)
async def set_enabled(routine_id: Identifier, body: EnabledRequest, rt=Depends(get_runtime), sch=Depends(routine_service.get_scheduler),
                      _=Depends(_owner_only)):
    """The one switch: on (after a test run) or off. Turning it on also resumes a paused routine."""
    _limited(rt)
    try:
        if body.enabled:
            place = await _runner(sch).available()
            if not place["available"]:
                raise script_routines.ScriptRoutineError("no_isolated_place", f"{script_routines.script_sandbox.NO_PLACE} {place['reason'] or ''}".strip())
        async with rt.session() as db:
            await script_routines.set_enabled(db, rt.owner_id, routine_id, body.enabled)
            return await script_routines.detail(db, rt.owner_id, routine_id)
    except script_routines.ScriptRoutineError as exc:
        raise _refusal(exc) from None


async def _start(routine_id: int, trigger: str, rt, sch) -> Started:
    _limited(rt)
    runner = _runner(sch)
    try:
        async with rt.session() as db:
            await script_routines._get(db, rt.owner_id, routine_id)
        run_id = await runner.begin(routine_id, trigger)
    except script_routines.ScriptRoutineError as exc:
        raise _refusal(exc) from None
    runner.spawn(run_id)
    return Started(run_id=run_id)


@router.post("/{routine_id}/test-run", response_model=Started, status_code=202)
async def test_run(routine_id: Identifier, rt=Depends(get_runtime), sch=Depends(routine_service.get_scheduler), _=Depends(_owner_only)):
    """Run the approved script once for the owner to look at. No bot turn and no notice follow, whatever it prints."""
    return await _start(routine_id, "test", rt, sch)


@router.post("/{routine_id}/run", response_model=Started, status_code=202)
async def run_now(routine_id: Identifier, rt=Depends(get_runtime), sch=Depends(routine_service.get_scheduler), _=Depends(_owner_only)):
    return await _start(routine_id, "manual", rt, sch)


@router.delete("/{routine_id}", status_code=204)
async def delete_script_routine(routine_id: Identifier, rt=Depends(get_runtime), _=Depends(_owner_only)):
    _limited(rt)
    try:
        async with rt.session() as db:
            await script_routines.remove(db, rt.owner_id, routine_id)
    except script_routines.ScriptRoutineError as exc:
        raise _refusal(exc) from None
