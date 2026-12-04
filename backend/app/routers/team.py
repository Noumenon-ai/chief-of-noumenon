"""Manage a team and inspect its durable jobs."""
from typing import Annotated, Literal
from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy import select
from app.db.models import Agent, Team, TeamEvent, AgentJob, AgentJobEvent, Approval, Thread, Turn
from app.db.transactions import begin_write
from app.services.local_access_policy import require_local_access
from app.routers.threads import get_runtime
from app.team import service, jobs, setup, templates
from app.services.engine_registry import capabilities_of
from app.core.config import settings
from app.core import app_settings

router = APIRouter(prefix='/team', tags=['Team'], dependencies=[Depends(require_local_access)])
# Several teams: list, create, rename and delete. The routes above it under
# /team keep working for existing clients and mean the first team unless the
# request names one with `team_id`, which is always checked against ownership.
teams_router = APIRouter(prefix='/teams', tags=['Team'], dependencies=[Depends(require_local_access)])

Identifier = Annotated[int, Path(gt=0, le=9223372036854775807)]
# The team an owner request names. Never trusted: every use resolves it with the owner id.
ChosenTeam = Annotated[int | None, Query(alias='team_id', gt=0, le=9223372036854775807)]


class LeadRequest(BaseModel):
    agent_id: int
    name: str = Field(default='My team', min_length=1, max_length=80)
    team_id: int | None = Field(default=None, gt=0, le=9223372036854775807)


class MemberRequest(BaseModel):
    agent_id: int


class MemberUpdate(BaseModel):
    delegation_enabled: bool


class TeamUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class TeamCreate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    name: str = Field(min_length=1, max_length=service.NAME_LIMIT)
    lead_agent_id: int = Field(gt=0, le=9223372036854775807)


class TeamFromTemplate(BaseModel):
    """The client names a bundled template; it never sends template content."""
    model_config = ConfigDict(extra='forbid')
    template_id: str = Field(min_length=1, max_length=64, pattern=r'^[a-z0-9]+(?:-[a-z0-9]+)*$')
    # Omitted: the template's own team name in the chosen language.
    name: str | None = Field(default=None, min_length=1, max_length=service.NAME_LIMIT)
    language: Literal['en', 'he'] = 'en'


def error(exc):
    return HTTPException(status_code=404 if exc.code.endswith('not_found') else 409,
                         detail={'error_code': exc.code, 'message': str(exc)})


def limits():
    return {'max_teams': service.MAX_TEAMS, 'max_agents': settings.TEAM_MAX_AGENTS, 'max_depth': settings.TEAM_MAX_DEPTH,
            'max_parallel': settings.TEAM_MAX_PARALLEL}


async def describe(rt, team_id=None):
    """One team as the owner sees it: the named one, else the first team."""
    async with rt.session() as db:
        try:
            team = await service.selected_team(db, rt.owner_id, team_id)
        except service.TeamError as exc:
            raise error(exc) from None
        if not team:
            return {'enabled': bool(app_settings.get('TEAM_ENABLED')), 'team': None, 'agents': [], 'limits': {'max_agents': settings.TEAM_MAX_AGENTS, 'max_depth': settings.TEAM_MAX_DEPTH}, 'lead_ready': {'ok': False, 'reason': 'Choose a team lead.'}}
        rows = list((await db.execute(select(Agent).where(Agent.owner_id == rt.owner_id, Agent.team_id == team.id, Agent.archived_at.is_(None)).order_by(Agent.id))).scalars())
        output = []
        for agent in rows:
            from app.schemas.agent import AgentResponse
            data = AgentResponse.model_validate(agent).model_dump()
            running = await db.scalar(select(Turn.id).join(Thread, Thread.id == Turn.thread_id).where(Thread.agent_id == agent.id, Turn.status == 'running').limit(1))
            waiting = await db.scalar(select(Approval.id).join(Thread, Thread.id == Approval.thread_id).where(Thread.agent_id == agent.id, Approval.status == 'pending').limit(1))
            data.update(is_lead=team.lead_agent_id == agent.id, state='waiting_on_you' if waiting else 'working' if running else 'idle', instructions_reviewed=agent.created_by_agent_id is None or agent.instructions_reviewed_at is not None)
            output.append(data)
        lead = next((a for a in rows if a.id == team.lead_agent_id), None)
        available = bool(lead and lead_engine_ok(rt, lead))
        return {'enabled': bool(app_settings.get('TEAM_ENABLED')), 'team': {'id': team.id, 'name': team.name, 'lead_agent_id': team.lead_agent_id, 'position': team.position}, 'agents': output,
                'limits': limits(),
                'lead_ready': {'ok': available, 'reason': None if available else 'This lead needs an engine with team tools (Claude or Codex).'}}


@router.get('')
async def get_team(team_id: ChosenTeam = None, rt=Depends(get_runtime)):
    return await describe(rt, team_id)


def lead_engine_ok(rt, agent):
    adapter = rt.adapters.get(agent.provider) if agent else None
    return bool(adapter and capabilities_of(adapter).mcp)


def require_lead_engine(rt):
    def check(agent):
        if not lead_engine_ok(rt, agent):
            raise service.TeamError('lead_engine', 'A lead needs an engine with team tools (Claude or Codex).')
    return check


@router.post('/lead')
async def lead(payload: LeadRequest, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            candidate = await db.get(Agent, payload.agent_id)
            if candidate is not None and not lead_engine_ok(rt, candidate):
                raise service.TeamError('lead_engine', 'A lead needs an engine with team tools (Claude or Codex).')
            team = await service.set_lead(db, rt.owner_id, payload.agent_id, payload.name, team_id=payload.team_id)
    except service.TeamError as exc:
        raise error(exc) from None
    return await describe(rt, team.id)


@router.delete('/lead')
async def clear_lead(agent_id: int = Query(...), team_id: ChosenTeam = None, rt=Depends(get_runtime)):
    async with rt.session() as db:
        await begin_write(db)
        try:
            # Without a named team, the team is the one this bot leads.
            team = (await service.require_team(db, rt.owner_id, team_id, lock=True) if team_id is not None
                    else await service.team_of_agent(db, rt.owner_id, agent_id, lock=True) or await service.first_team(db, rt.owner_id, lock=True))
        except service.TeamError as exc:
            raise error(exc) from None
        if team is None or team.lead_agent_id != agent_id:
            raise HTTPException(409, detail={'error_code': 'changed_since', 'message': 'The lead changed. Refresh the team.'})
        team.lead_agent_id = None
        team.updated_at = service.now()
        service.audit(db, team, 'lead_removed', agent_id=agent_id)
        await db.commit()
    return await describe(rt, team.id)


@router.patch('')
async def update_team(payload: TeamUpdate, team_id: ChosenTeam = None, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            team = await service.selected_team(db, rt.owner_id, team_id)
            if not team:
                raise HTTPException(404, 'Team not found')
            await service.rename_team(db, rt.owner_id, team.id, payload.name)
    except service.TeamError as exc:
        raise error(exc) from None
    return await describe(rt, team.id)


@router.post('/members')
async def add_member(payload: MemberRequest, team_id: ChosenTeam = None, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            agent = await service.change_member(db, rt.owner_id, payload.agent_id, team_id=team_id)
    except service.TeamError as exc:
        raise error(exc) from None
    return await describe(rt, agent.team_id)


@router.patch('/members/{agent_id}')
async def patch_member(agent_id: int, payload: MemberUpdate, team_id: ChosenTeam = None, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            agent = await service.change_member(db, rt.owner_id, agent_id, team_id=team_id, delegation_enabled=payload.delegation_enabled)
    except service.TeamError as exc:
        raise error(exc) from None
    return await describe(rt, agent.team_id)


@router.delete('/members/{agent_id}')
async def remove_member(agent_id: int, team_id: ChosenTeam = None, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            before = await db.get(Agent, agent_id)
            left = before.team_id if before is not None and before.owner_id == rt.owner_id else None
            await service.change_member(db, rt.owner_id, agent_id, team_id=team_id, remove=True)
    except service.TeamError as exc:
        raise error(exc) from None
    return await describe(rt, team_id if team_id is not None else left)


# --- several teams --------------------------------------------------------------------


async def overview(rt):
    """Every team of the owner with its bots and how much is waiting for the
    person, and the bots that are in no team."""
    from app.team import needs_you
    async with rt.session() as db:
        teams = await service.teams_of(db, rt.owner_id)
        agents = list((await db.execute(select(Agent).where(Agent.owner_id == rt.owner_id, Agent.archived_at.is_(None)).order_by(Agent.id))).scalars())
        waiting = await needs_you.waiting(db, rt.owner_id)
    known = {team.id for team in teams}
    by_team = {team.id: [a for a in agents if a.team_id == team.id] for team in teams}
    output = []
    for team in teams:
        members = by_team[team.id]
        lead = next((a for a in members if a.id == team.lead_agent_id), None)
        ready = bool(lead and lead_engine_ok(rt, lead))
        output.append({'id': team.id, 'name': team.name, 'lead_agent_id': team.lead_agent_id, 'position': team.position,
                       # The chief first, then the specialists in a stable order.
                       'agent_ids': [a.id for a in sorted(members, key=lambda a: (a.id != team.lead_agent_id, a.id))],
                       'waiting': sum(1 for item in waiting if item.team_id == team.id),
                       'waiting_agent_ids': sorted({item.agent_id for item in waiting if item.team_id == team.id and item.agent_id is not None}),
                       'lead_ready': {'ok': ready, 'reason': None if ready else ('Choose a team lead.' if lead is None else 'This lead needs an engine with team tools (Claude or Codex).')}})
    solo = [a.id for a in agents if a.team_id not in known]
    return {'enabled': bool(app_settings.get('TEAM_ENABLED')), 'limits': limits(), 'teams': output,
            'solo_agent_ids': solo,
            'solo_waiting': sum(1 for item in waiting if item.team_id is None and item.agent_id in solo),
            'solo_waiting_agent_ids': sorted({item.agent_id for item in waiting if item.team_id is None and item.agent_id in solo})}


@teams_router.get('')
async def list_teams(rt=Depends(get_runtime)):
    return await overview(rt)


@teams_router.get('/attention')
async def teams_attention(rt=Depends(get_runtime)):
    """One list of what is waiting for the person in every team, each row
    labelled with its team name (None for a bot in no team)."""
    from app.team import needs_you
    async with rt.session() as db:
        items = await needs_you.waiting(db, rt.owner_id)
    items.sort(key=lambda i: (needs_you.KIND_ORDER[i.kind], -i.at.timestamp(), i.key))
    return {'items': [{**item.public(), 'agent_id': item.agent_id} for item in items[:100]], 'total': len(items)}


@teams_router.post('', status_code=201)
async def create_team(payload: TeamCreate, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            team = await service.create_team(db, rt.owner_id, payload.name, payload.lead_agent_id, lead_check=require_lead_engine(rt))
    except service.TeamError as exc:
        raise error(exc) from None
    return await describe(rt, team.id)


# --- team templates --------------------------------------------------------------------


async def template_engine(rt):
    """The engine a template's bots start on: the one a chief of the owner already
    uses, else the first ready engine that has team tools. Nothing is created without one."""
    async with rt.session() as db:
        for team in await service.teams_of(db, rt.owner_id):
            lead = await db.get(Agent, team.lead_agent_id) if team.lead_agent_id is not None else None
            if lead is not None and lead.owner_id == rt.owner_id and lead.archived_at is None and lead_engine_ok(rt, lead):
                return lead.provider, lead.model
    from app.services import first_run
    choices, _ = await first_run.discover(rt)
    for choice in choices:
        adapter = rt.adapters.get(choice['provider'])
        if adapter is not None and capabilities_of(adapter).mcp:
            return choice['provider'], choice['model']
    raise service.TeamError('lead_engine', 'A chief needs an engine with team tools (Claude or Codex). Set one up in Settings, then try again.')


@teams_router.get('/templates')
async def list_team_templates(language: Literal['en', 'he'] = 'en', rt=Depends(get_runtime)):
    """The bundled team templates, and whether each fits under the owner's limits now."""
    async with rt.session() as db:
        teams, live = await templates.room(db, rt.owner_id)
    output = []
    for template in templates.TEMPLATES:
        refusal = templates.blocked(template, teams, live)
        output.append({**templates.public(template, language), 'available': refusal is None,
                       'blocked': None if refusal is None else {'error_code': refusal[0], 'message': refusal[1]}})
    return {'templates': output, 'limits': limits(), 'teams': teams, 'agents': live}


@teams_router.post('/from-template', status_code=201)
async def create_team_from_template(payload: TeamFromTemplate, rt=Depends(get_runtime)):
    template = templates.get(payload.template_id)
    if template is None:
        raise HTTPException(404, detail={'error_code': 'template_not_found', 'message': 'No team template with that id.'})
    try:
        async with rt.session() as db:
            # Refuse a full account before looking for an engine; the same check runs again under the lock.
            refusal = templates.blocked(template, *await templates.room(db, rt.owner_id))
            if refusal:
                raise service.TeamError(*refusal)
        provider, model = await template_engine(rt)
        async with rt.session() as db:
            team, made = await templates.create_from_template(db, rt.owner_id, template, payload.name, payload.language,
                                                              provider=provider, model=model, lead_check=require_lead_engine(rt))
    except service.TeamError as exc:
        raise error(exc) from None
    return {**await describe(rt, team.id),
            'template': {'id': template.id, 'bots': [{'key': bot.key, 'agent_id': agent.id, 'lead': bot.lead,
                                                      'starter_prompts': list(bot.starter_prompts[payload.language])} for bot, agent in made]}}


@teams_router.get('/{team_id}')
async def read_team(team_id: Identifier, rt=Depends(get_runtime)):
    return await describe(rt, team_id)


@teams_router.patch('/{team_id}')
async def rename_team(team_id: Identifier, payload: TeamUpdate, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            await service.rename_team(db, rt.owner_id, team_id, payload.name)
    except service.TeamError as exc:
        raise error(exc) from None
    return await describe(rt, team_id)


@teams_router.delete('/{team_id}', status_code=204)
async def delete_team(team_id: Identifier, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            await service.delete_team(db, rt.owner_id, team_id)
    except service.TeamError as exc:
        raise error(exc) from None
    return Response(status_code=204)


async def chosen(rt, db, team_id):
    """The id of the owner's own team named by the request, or None for all teams."""
    if team_id is None:
        return None
    try:
        return (await service.require_team(db, rt.owner_id, team_id)).id
    except service.TeamError as exc:
        raise error(exc) from None


@router.post('/agents/{agent_id}/undo-create')
async def undo_create(agent_id: int, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            return {'removed': await service.undo_create(db, rt.owner_id, agent_id)}
    except service.TeamError as exc:
        raise error(exc) from None


@router.get('/agents/{agent_id}/undo-state')
async def undo_state(agent_id: int, rt=Depends(get_runtime)):
    async with rt.session() as db:
        return {'available': await service.undo_available(db, rt.owner_id, agent_id)}


@router.get('/setup')
async def list_setup(limit: int = Query(20, ge=1, le=100), team_id: ChosenTeam = None, rt=Depends(get_runtime)):
    """Recent team changes the lead made, newest first, with whether Undo still applies."""
    from app.db.models import TeamSetupRequest
    async with rt.session() as db:
        query = select(TeamSetupRequest).where(TeamSetupRequest.owner_id == rt.owner_id)
        only = await chosen(rt, db, team_id)
        if only is not None:
            query = query.where(TeamSetupRequest.team_id == only)
        rows = list((await db.execute(query.order_by(TeamSetupRequest.id.desc()).limit(limit))).scalars())
        return [{'request_id': r.request_id, 'kind': r.kind, 'state': r.state, 'results': r.result.get('results', []), 'thread_id': r.thread_id,
                 'undo_available': (await setup.undo_status(db, r))['available'], 'created_at': r.created_at} for r in rows]


@router.get('/setup/{request_id}')
async def setup_receipt(request_id: str, rt=Depends(get_runtime)):
    async with rt.session() as db:
        row = await setup.existing(db, rt.owner_id, request_id)
        if row is None:
            raise HTTPException(404, 'Team change not found')
        status = await setup.undo_status(db, row)
        return {**row.result, 'request_id': row.request_id, 'state': row.state,
                'undo_available': status['available'], 'undo_reason': status['reason']}


@router.post('/setup/{request_id}/undo')
async def undo_setup(request_id: str, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            return await setup.undo(db, rt.owner_id, request_id)
    except service.TeamError as exc:
        raise error(exc) from None


async def owned_job(rt, db, job_id, team_id=None):
    only = await chosen(rt, db, team_id)
    job = await db.get(AgentJob, job_id)
    if job is not None and only is not None:
        job = await db.scalar(select(AgentJob).where(AgentJob.id == job_id, service.job_in_team(only)))
    # A job of another owner, or outside the named team, is answered like a missing one.
    if job is None or job.owner_id != rt.owner_id:
        raise HTTPException(404, 'Job not found')
    return job


@router.get('/jobs')
async def list_jobs(root_id: int | None = None, thread_id: int | None = None, status: str | None = None,
                    limit: int = Query(100, ge=1, le=500), team_id: ChosenTeam = None, rt=Depends(get_runtime)):
    async with rt.session() as db:
        query = select(AgentJob).where(AgentJob.owner_id == rt.owner_id, AgentJob.kind != 'root')
        only = await chosen(rt, db, team_id)
        if only is not None:
            query = query.where(service.job_in_team(only))
        if root_id is not None:
            query = query.where((AgentJob.root_id == root_id) | (AgentJob.id == root_id))
        if thread_id is not None:
            query = query.where(AgentJob.requester_thread_id == thread_id)
        if status:
            query = query.where(AgentJob.status == status)
        rows = list((await db.execute(query.order_by(AgentJob.id.desc()).limit(limit))).scalars())
        return [{**jobs.public(row), 'brief': row.brief[:400], 'result': None} for row in rows]


@router.get('/jobs/{job_id}')
async def job_detail(job_id: int, team_id: ChosenTeam = None, rt=Depends(get_runtime)):
    async with rt.session() as db:
        job = await owned_job(rt, db, job_id, team_id)
        children = list((await db.execute(select(AgentJob).where(AgentJob.parent_id == job_id).order_by(AgentJob.id))).scalars())
        events = list((await db.execute(select(AgentJobEvent).where(AgentJobEvent.job_id == job_id).order_by(AgentJobEvent.id))).scalars())
        approvals = list((await db.execute(select(Approval).where(Approval.turn_id == job.assignee_turn_id, Approval.status == 'pending'))).scalars()) if job.assignee_turn_id else []
        from app.schemas.thread import ApprovalResponse
        usage = (await db.get(Turn, job.assignee_turn_id)).usage if job.assignee_turn_id else None
        return {**jobs.public(job), 'children': [jobs.public(c) for c in children],
                'events': [{'kind': e.kind, 'at': e.at, 'detail': e.detail} for e in events],
                'approvals': [ApprovalResponse.model_validate(a) for a in approvals], 'usage': usage}


@router.post('/jobs/{job_id}/cancel', status_code=202)
async def cancel_job(job_id: int, team_id: ChosenTeam = None, rt=Depends(get_runtime)):
    async with rt.session() as db:
        await owned_job(rt, db, job_id, team_id)
    await rt.team_jobs.cancel(job_id)
    return {'cancelled': True}


@router.get('/activity')
async def activity(limit: int = Query(100, ge=1, le=500), team_id: ChosenTeam = None, rt=Depends(get_runtime)):
    async with rt.session() as db:
        query = select(TeamEvent).where(TeamEvent.owner_id == rt.owner_id)
        only = await chosen(rt, db, team_id)
        if only is not None:
            query = query.where(TeamEvent.team_id == only)
        rows = list((await db.execute(query.order_by(TeamEvent.id.desc()).limit(limit))).scalars())
        return [{'id': e.id, 'team_id': e.team_id, 'kind': e.kind, 'agent_id': e.agent_id, 'job_id': e.job_id, 'thread_id': e.thread_id, 'data': e.data, 'created_at': e.created_at} for e in rows]
