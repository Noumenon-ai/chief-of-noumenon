"""Team ownership, membership and model-created specialists.

Writers lock the team row, commit before returning and never copy private agent notes.
"""
from datetime import UTC, datetime
from sqlalchemy import and_, or_, select, func
from app.db.models import Agent, Thread, Team, TeamEvent, AgentJob
from app.db.transactions import begin_write
from app.services import agent_memory


def now():
    return datetime.now(UTC)


class TeamError(ValueError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


MAX_TEAMS = 12
NAME_LIMIT = 80


async def teams_of(db, owner_id, *, lock=False):
    """Every team of this owner in display order. With `lock`, the rows are held
    for the transaction: writers that count or reorder teams serialize on them."""
    query = select(Team).where(Team.owner_id == owner_id).order_by(Team.position, Team.id)
    return list((await db.execute(query.with_for_update() if lock else query)).scalars())


async def first_team(db, owner_id, *, lock=False):
    """The owner's oldest team: what a request that names no team means."""
    query = select(Team).where(Team.owner_id == owner_id).order_by(Team.position, Team.id).limit(1)
    return (await db.execute(query.with_for_update() if lock else query)).scalar_one_or_none()


async def team_by_id(db, owner_id, team_id, *, lock=False):
    """One team, only when this owner has it. Never widens on a foreign or made-up id."""
    if type(team_id) is not int:
        return None
    query = select(Team).where(Team.id == team_id, Team.owner_id == owner_id)
    return (await db.execute(query.with_for_update() if lock else query)).scalar_one_or_none()


async def require_team(db, owner_id, team_id, *, lock=False):
    team = await team_by_id(db, owner_id, team_id, lock=lock)
    if team is None:
        raise TeamError('team_not_found', 'No team with that id.')
    return team


async def selected_team(db, owner_id, team_id=None, *, lock=False):
    """The team an owner request names (checked against ownership), else the first team."""
    if team_id is None:
        return await first_team(db, owner_id, lock=lock)
    return await require_team(db, owner_id, team_id, lock=lock)


async def team_of_agent(db, owner_id, agent_id, *, lock=False):
    """The team the acting bot is in, read from the bot's own row on the server.
    This is the only team a bot's tools may touch."""
    agent = await db.get(Agent, agent_id, populate_existing=True)
    if agent is None or agent.owner_id != owner_id or agent.archived_at is not None or agent.team_id is None:
        return None
    return await team_by_id(db, owner_id, agent.team_id, lock=lock)


async def lead_ids(db, owner_id):
    return {team.lead_agent_id for team in await teams_of(db, owner_id) if team.lead_agent_id is not None}


async def team_names(db, owner_id):
    return {team.id: team.name for team in await teams_of(db, owner_id)}


def job_in_team(team_id):
    """The filter for one team's jobs. A job records its team when it is handed
    out; a row from before that was recorded counts for the team both of its bots
    are in now."""
    members = select(Agent.id).where(Agent.team_id == team_id)
    return or_(AgentJob.team_id == team_id,
               and_(AgentJob.team_id.is_(None), AgentJob.requester_agent_id.in_(members), AgentJob.assignee_agent_id.in_(members)))


def audit(db, team, kind, *, agent_id=None, thread_id=None, job_id=None, data=None):
    db.add(TeamEvent(owner_id=team.owner_id, team_id=team.id, kind=kind, agent_id=agent_id,
                     thread_id=thread_id, job_id=job_id, data=data or {}))


async def member(db, owner, agent_id, *, team_id=None):
    agent = await db.get(Agent, agent_id)
    if agent is None or agent.owner_id != owner or agent.archived_at is not None:
        raise TeamError('agent_not_found', 'No live agent with that id.')
    if team_id is not None and agent.team_id != team_id:
        raise TeamError('unreachable_agent', 'That agent is outside this team.')
    return agent


def team_name(value):
    """A team name is one bounded line of plain text; it is data everywhere it is shown."""
    if isinstance(value, str):
        value = value.strip()
    return clean_line(value, NAME_LIMIT, 'Team name')


async def create_team(db, owner, name, lead_agent_id, *, lead_check=None):
    """A new team led by a live bot that is in no team yet."""
    name = team_name(name)
    if type(lead_agent_id) is not int:
        raise TeamError('invalid_input', 'Choose a bot to lead the team.')
    await begin_write(db)
    existing = await teams_of(db, owner, lock=True)
    if len(existing) >= MAX_TEAMS:
        raise TeamError('team_limit', f'You can have at most {MAX_TEAMS} teams.')
    if any(team.name.casefold() == name.casefold() for team in existing):
        raise TeamError('team_name_taken', 'A team already uses that name.')
    agent = await db.get(Agent, lead_agent_id, with_for_update=True, populate_existing=True)
    if agent is None or agent.owner_id != owner or agent.archived_at is not None:
        raise TeamError('agent_not_found', 'No live agent with that id.')
    if agent.team_id is not None:
        raise TeamError('other_team', 'This bot already belongs to a team. A bot can be in one team only.')
    if lead_check is not None:
        lead_check(agent)
    team = Team(owner_id=owner, name=name, lead_agent_id=agent.id,
                position=max((team.position for team in existing), default=-1) + 1)
    db.add(team)
    await db.flush()
    agent.team_id = team.id
    audit(db, team, 'team_created', agent_id=agent.id)
    audit(db, team, 'lead_set', agent_id=agent.id)
    await db.commit()
    return team


async def rename_team(db, owner, team_id, name):
    name = team_name(name)
    await begin_write(db)
    existing = await teams_of(db, owner, lock=True)
    team = next((row for row in existing if row.id == team_id), None)
    if team is None:
        raise TeamError('team_not_found', 'No team with that id.')
    if any(row.id != team.id and row.name.casefold() == name.casefold() for row in existing):
        raise TeamError('team_name_taken', 'A team already uses that name.')
    if team.name != name:
        team.name, team.updated_at = name, now()
        audit(db, team, 'team_renamed')
    await db.commit()
    return team


async def delete_team(db, owner, team_id):
    """Only an empty team goes: no bots in it, no work in flight and no rooms.
    Its history rows (events, receipts, finished jobs) stay for the record."""
    from app.db.models import Room
    await begin_write(db)
    existing = await teams_of(db, owner, lock=True)
    team = next((row for row in existing if row.id == team_id), None)
    if team is None:
        raise TeamError('team_not_found', 'No team with that id.')
    members = await db.scalar(select(func.count()).select_from(Agent).where(Agent.owner_id == owner, Agent.team_id == team.id))
    if members:
        raise TeamError('team_not_empty', 'This team still has bots. Move or remove them first, then delete the team.')
    live = await db.scalar(select(AgentJob.id).where(AgentJob.owner_id == owner, job_in_team(team.id),
                                                     AgentJob.status.in_(('queued', 'running', 'needs_input', 'waiting', 'resume'))).limit(1))
    if live:
        raise TeamError('team_busy', 'This team still has running work. Wait for it or stop it, then delete the team.')
    if await db.scalar(select(Room.id).where(Room.owner_id == owner, Room.team_id == team.id).limit(1)):
        raise TeamError('team_has_rooms', 'This team still has rooms. Delete them first, then delete the team.')
    db.add(TeamEvent(owner_id=owner, team_id=team.id, kind='team_deleted', data={'name': team.name}))
    await db.delete(team)
    await db.commit()


async def set_lead(db, owner, agent_id, name='My team', *, team_id=None, commit=True):
    """Make `agent_id` the lead of a team. The team is the one named by the owner's
    request, else the bot's own team, else the first team; with no team at all the
    first team is created."""
    await begin_write(db)
    agent = await member(db, owner, agent_id)
    if team_id is not None:
        team = await require_team(db, owner, team_id, lock=True)
    elif agent.team_id is not None:
        team = await team_by_id(db, owner, agent.team_id, lock=True)
    else:
        team = await first_team(db, owner, lock=True)
    if team is None:
        team = Team(owner_id=owner, name=name.strip() or 'My team')
        db.add(team)
        await db.flush()
    if agent.team_id is not None and agent.team_id != team.id:
        raise TeamError('other_team', 'This agent already belongs to another team.')
    if team.lead_agent_id != agent.id:
        team.lead_agent_id = agent.id
        team.updated_at = now()
        agent.team_id = team.id
        audit(db, team, 'lead_set', agent_id=agent.id)
    if commit:
        await db.commit()
    return team


async def change_member(db, owner, agent_id, *, team_id=None, remove=False, delegation_enabled=None):
    await begin_write(db)
    agent = await member(db, owner, agent_id)
    if team_id is not None:
        team = await require_team(db, owner, team_id, lock=True)
    elif agent.team_id is not None:
        team = await team_by_id(db, owner, agent.team_id, lock=True)
    else:
        team = await first_team(db, owner, lock=True)
    if team is None:
        raise TeamError('no_team', 'Choose a team lead first.')
    if remove:
        if agent.team_id != team.id:
            raise TeamError('unreachable_agent', 'This agent is outside this team.')
        if team.lead_agent_id == agent.id:
            others = await db.scalar(select(func.count()).select_from(Agent).where(
                Agent.owner_id == owner, Agent.team_id == team.id, Agent.id != agent.id))
            if others:
                raise TeamError('lead_required', 'Choose another lead before removing this one.')
            # The last bot of a team may leave: the team is then empty and can be deleted.
            team.lead_agent_id, team.updated_at = None, now()
            audit(db, team, 'lead_removed', agent_id=agent.id)
        agent.team_id = None
        audit(db, team, 'member_removed', agent_id=agent.id)
    else:
        if agent.team_id not in (None, team.id):
            raise TeamError('other_team', 'This agent belongs to another team.')
        if agent.team_id is None:
            agent.team_id = team.id
            audit(db, team, 'member_added', agent_id=agent.id)
        if delegation_enabled is not None:
            agent.delegation_enabled = delegation_enabled
    await db.commit()
    return agent


def clean_line(value, limit, label):
    if not isinstance(value, str) or not value.strip() or len(value) > limit or any(ord(c) < 32 for c in value):
        raise TeamError('invalid_input', f'{label} must be one line, at most {limit} characters.')
    return agent_memory.redact_secrets(value.strip())[0]


async def create_specialist(db, owner, caller_id, turn_id, arguments):
    from app.team import setup
    if set(arguments) - {'name', 'title', 'instructions', 'share_workspace'}:
        raise TeamError('invalid_input', 'Unrecognised specialist settings.')
    result = await setup.propose(db, owner, caller_id, turn_id, None,
                                 {'operations': [{'op': 'create', **arguments}]}, check_engine=lambda provider, model: None)
    return await db.get(Agent, result['results'][0]['agent_id'])


async def _used(db, agent):
    used = await db.scalar(select(Thread.id).where(Thread.agent_id == agent.id).limit(1))
    return bool(used or await db.scalar(select(AgentJob.id).where(AgentJob.assignee_agent_id == agent.id).limit(1)))


async def undo_available(db, owner, agent_id):
    """Undo of a lead-made specialist holds until the specialist is first used."""
    agent = await db.get(Agent, agent_id)
    if agent is None or agent.owner_id != owner or agent.archived_at is not None or agent.created_by_agent_id is None:
        return False
    return not await _used(db, agent)


async def undo_create(db, owner, agent_id):
    await begin_write(db)
    agent = await member(db, owner, agent_id)
    if agent.created_by_agent_id is None:
        raise TeamError('not_created_by_lead', 'This agent was added by the person.')
    if await _used(db, agent):
        raise TeamError('agent_used', 'This specialist has already been used. Archive it from Agents instead.')
    team = await db.get(Team, agent.team_id)
    await db.delete(agent)
    if team:
        audit(db, team, 'agent_create_undone', agent_id=agent_id, data={'removed': 'deleted'})
    await db.commit()
    return 'deleted'
