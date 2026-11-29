"""Person-only test actions. Identity and scopes come from the authenticated session."""
from typing import Annotated, Literal
from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from app.auth.routes import current_principal
from app.db.models import Agent, AgentTest
from app.routers.threads import get_runtime
from app.services import agent_tests as service
from app.services.local_access_policy import require_local_access

router = APIRouter(prefix='/agent-tests', dependencies=[Depends(require_local_access)])
Identifier = Annotated[int, Path(gt=0, le=9223372036854775807)]


class TestAction(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    sample: str | None = Field(default=None, min_length=1, max_length=2000)
    correction: str | None = Field(default=None, min_length=1, max_length=2000)


@router.get('/agent/{agent_id}')
async def status(agent_id: Identifier, rt=Depends(get_runtime)):
    async with rt.session() as db:
        agent = await db.get(Agent, agent_id)
        if not agent or agent.owner_id != rt.owner_id:
            raise HTTPException(404, 'Bot not found.')
        row = await db.scalar(select(AgentTest).where(AgentTest.agent_id == agent_id,
            AgentTest.owner_id == rt.owner_id, AgentTest.finished_at.is_not(None)).order_by(AgentTest.id.desc()).limit(1))
        return await service.describe(db, row) if row else None


@router.get('/{identifier}')
async def get(identifier: Identifier, rt=Depends(get_runtime)):
    try:
        return await service.get(rt, identifier)
    except LookupError:
        raise HTTPException(404, 'Test run not found.') from None


@router.post('/{identifier}/{action}')
async def act(identifier: Identifier, action: Literal['run', 'keep', 'change'], body: TestAction,
              principal=Depends(current_principal), rt=Depends(get_runtime)):
    if 'assistant' in principal.scopes or not (principal.is_admin or 'manage' in principal.scopes):
        raise HTTPException(403, 'This action requires agents access.')
    try:
        if action == 'run':
            if body.sample is not None and not body.sample.strip():
                raise ValueError('Enter a sample task.')
            return await service.start(rt, identifier, body.sample)
        return await service.act(rt, identifier, action, body.correction, configuration_allowed=principal.is_admin)
    except LookupError:
        raise HTTPException(404, 'Test run not found.') from None
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from None
