"""Job settings use agents scope; job reading and adding tasks use chat scope."""
from typing import Annotated
from fastapi import APIRouter, Depends, Path
from sqlalchemy import case, select
from app.auth.routes import current_principal
from app.db.models import AgentRole, WorkColumn, WorkItem
from app.routers.threads import get_runtime
from app.schemas.agent_role import RoleConfig, RoleState, RoleTodo
from app.schemas.work_item import WorkResponse
from app.services import agent_roles as service, work_execution
from app.services.local_access_policy import require_local_access
from app.services.routine_service import get_scheduler

router = APIRouter(prefix="/roles", dependencies=[Depends(require_local_access)])
Identifier = Annotated[int, Path(gt=0, le=9223372036854775807)]


def manage(principal=Depends(current_principal)):
    if "assistant" in principal.scopes or not (principal.is_admin or "manage" in principal.scopes):
        raise service.error(403, "This action requires agents access")


@router.get("")
async def overview(rt=Depends(get_runtime)):
    async with rt.session() as db:
        roles = (await db.scalars(select(AgentRole).where(AgentRole.owner_id == rt.owner_id).order_by(AgentRole.agent_id))).all()
        return [await service.describe(db, role) for role in roles]


@router.get("/presets")
async def presets():
    return {name: RoleConfig(title=title, duties=duties).model_dump() for name, (title, duties) in service.PRESETS.items()}


@router.get("/{agent_id}")
async def get(agent_id: Identifier, rt=Depends(get_runtime)):
    async with rt.session() as db:
        await service.agent_for(db, rt.owner_id, agent_id)
        role = await db.get(AgentRole, agent_id)
        return await service.describe(db, role) if role else None


@router.put("/{agent_id}", dependencies=[Depends(manage)])
async def save(agent_id: Identifier, payload: RoleConfig, rt=Depends(get_runtime), sch=Depends(get_scheduler)):
    # Serialize against claim/send and stop before changing the definition.
    async with sch._lock:
        await service.stop_active(sch, agent_id)
        async with rt.session() as db:
            try:
                role = await service.save(db, rt.owner_id, agent_id, payload.model_dump())
            except ValueError as exc:
                raise service.error(422, str(exc)) from None
            result = await service.describe(db, role)
    sch.kick()
    return result


@router.post("/{agent_id}/status", dependencies=[Depends(manage)])
async def state(agent_id: Identifier, payload: RoleState, rt=Depends(get_runtime), sch=Depends(get_scheduler)):
    async with sch._lock:
        async with rt.session() as db:
            role = await service.set_state(db, rt.owner_id, agent_id, payload.status, payload.confirmed)
            result = await service.describe(db, role)
        if payload.status != "on":
            await service.stop_active(sch, agent_id)
    sch.kick()
    return result


async def run_role(agent_id, kind, rt, sch):
    async with sch._lock:
        async with rt.session() as db:
            run = await service.run_now(db, rt.owner_id, agent_id, kind)
            result = {"id": run.id, "routine_id": run.routine_id, "state": run.state}
    sch.kick()
    return result


@router.post("/{agent_id}/check-in", status_code=202, dependencies=[Depends(manage)])
async def check_in(agent_id: Identifier, rt=Depends(get_runtime), sch=Depends(get_scheduler)):
    return await run_role(agent_id, "checkin", rt, sch)


@router.post("/{agent_id}/report", status_code=202, dependencies=[Depends(manage)])
async def report(agent_id: Identifier, rt=Depends(get_runtime), sch=Depends(get_scheduler)):
    return await run_role(agent_id, "report", rt, sch)


@router.delete("/{agent_id}", status_code=204, dependencies=[Depends(manage)])
async def remove(agent_id: Identifier, rt=Depends(get_runtime), sch=Depends(get_scheduler)):
    async with sch._lock:
        await service.stop_active(sch, agent_id)
        async with rt.session() as db:
            await service.role_for(db, rt.owner_id, agent_id)
            await service.remove(db, rt.owner_id, agent_id)


@router.get("/{agent_id}/items")
async def items(agent_id: Identifier, rt=Depends(get_runtime)):
    async with rt.session() as db:
        await service.agent_for(db, rt.owner_id, agent_id)
        rows = (await db.execute(select(WorkItem, WorkColumn.key).join(WorkColumn).where(
            WorkItem.owner_id == rt.owner_id, WorkItem.agent_id == agent_id,
            WorkItem.archived.is_(False), WorkColumn.key != "done").order_by(WorkColumn.position, case((WorkItem.priority == "urgent", 0), (WorkItem.priority == "high", 1), (WorkItem.priority == "normal", 2), else_=3), WorkItem.position, WorkItem.id))).all()
        return [{**(await work_execution.with_status(db, rt.owner_id, [item]))[0].model_dump(), "column_key": key} for item, key in rows]


@router.post("/{agent_id}/items", response_model=WorkResponse, status_code=201)
async def add(agent_id: Identifier, payload: RoleTodo, rt=Depends(get_runtime)):
    async with rt.session() as db:
        return await service.add_todo(db, rt.owner_id, agent_id, payload.title)


from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class PriorityChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=1)
    priority: Literal["low", "normal", "high", "urgent"]


@router.patch("/{agent_id}/items/{item_id}", response_model=WorkResponse, dependencies=[Depends(manage)])
async def priority(agent_id: Identifier, item_id: Identifier, payload: PriorityChange, rt=Depends(get_runtime)):
    async with rt.session() as db:
        await service.role_for(db, rt.owner_id, agent_id)
        item = await work_execution.owned_item(db, rt.owner_id, item_id)
        if item.agent_id != agent_id:
            raise service.error(404, "Task not found")
        return await service.work_planner.update_item(db, rt.owner_id, item_id, payload.revision, {"priority": payload.priority})
