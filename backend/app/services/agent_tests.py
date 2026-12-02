"""Rehearsals use ordinary conversations and approval gates, with immutable plan mode.

Only HTTP person actions start or keep a test. Suggestions confer no authority.
Admission links the turn transactionally; recovery settles but never replays it.
"""
from datetime import UTC, datetime, timedelta
from sqlalchemy import select
from app.db.models import Agent, AgentTest, Event, Routine, Thread, Turn
from app.db.transactions import begin_write
from app.services import agent_memory, chat_cards, connector_service, thread_store
from app.services.engine_registry import capabilities_of
from app.team import service, setup


async def target(db, owner, thread_id, agent_id):
    thread = await db.get(Thread, thread_id)
    # The team is the one led by the bot this conversation belongs to.
    team = await service.team_of_agent(db, owner, thread.agent_id, lock=True) if thread and thread.owner_id == owner and thread.agent_id else None
    if not thread or thread.owner_id != owner or thread.kind != 'chat' or not team or team.lead_agent_id != thread.agent_id:
        raise ValueError('Open the current lead conversation to set up a bot.')
    agent = await db.get(Agent, agent_id, with_for_update=True, populate_existing=True)
    if agent is None or agent.owner_id != owner or agent.archived_at is not None or agent.team_id != team.id:
        raise ValueError('Choose a live specialist in this team.')
    if agent.id == team.lead_agent_id:
        raise ValueError('Choose a specialist, not the lead.')
    return agent


async def offer(rt, run, agent_id, sample, required_apps=()):
    if getattr(run.ctx, 'team', None) is None:
        raise ValueError('Only the current team lead can offer a bot test.')
    if not isinstance(sample, str) or not sample.strip() or len(sample) > 2000:
        raise ValueError('Supply a sample task of at most 2000 characters.')
    async with rt.session() as db:
        await begin_write(db)
        await setup._authorizer(rt, run, agent_setup=True)(db)
        agent = await target(db, rt.owner_id, run.thread_id, agent_id)
        row = await db.scalar(select(AgentTest).where(AgentTest.agent_id == agent_id,
            AgentTest.lead_thread_id == run.thread_id, AgentTest.status == 'offered').order_by(AgentTest.id.desc()))
        if row is None:
            row = AgentTest(owner_id=rt.owner_id, agent_id=agent.id, lead_thread_id=run.thread_id,
                            sample=sample, required_apps=list(required_apps), revision=setup.revision(agent))
            db.add(row)
            await db.flush()
            await chat_cards.add(db, run.thread_id, {'kind': 'bot_test', 'test_id': row.id, 'agent_id': agent.id}, run.turn_id)
        else:
            row.sample, row.required_apps = sample, list(required_apps)
        await db.commit()
    rt.hub.notify(run.thread_id)
    return {'shown': True, 'test_id': row.id, 'message': 'Test run offered. Only the person can start it or keep the bot. End this turn.'}


async def owned(db, owner, identifier, *, lock=False):
    query = select(AgentTest).where(AgentTest.id == identifier, AgentTest.owner_id == owner)
    row = await db.scalar(query.with_for_update() if lock else query)
    if row is None:
        raise LookupError('Test run not found.')
    return row


async def missing(db, row):
    cards = (await db.scalars(select(Event).where(Event.thread_id == row.lead_thread_id, Event.type == 'chat.card').order_by(Event.seq.desc()).limit(1000))).all()
    required = list(dict.fromkeys([*row.required_apps, *(e.data['provider'] for e in cards if e.data.get('kind') == 'connect' and e.data.get('agent_id') == row.agent_id)]))
    if not required:
        return []
    grants = await connector_service.grants(db, row.owner_id, row.agent_id)
    try:
        async with await connector_service.client(db, row.owner_id) as client:
            accounts = await client.request('GET', '/api/connections')
    except connector_service.ConnectorError:
        accounts = []
    available = {c['service'] for c in accounts if c['id'] in grants and c.get('status') in ('active', 'added')}
    from app.services import composio_service, composio_bridge
    agent = await db.get(Agent, row.agent_id)
    if agent and agent.connector_account_scopes:
        try:
            accounts = await composio_service.accounts(db, row.owner_id, composio_bridge.make_client)
            available.update(c.toolkit for c in accounts if c.status == 'ACTIVE'
                             and (agent.connector_scopes or {}).get(c.toolkit) in ('read', 'write')
                             and c.id in agent.connector_account_scopes.get(c.toolkit, []))
        except composio_service.UserError:
            pass
    return [app for app in required if app not in available]


async def start(rt, identifier, sample=None):
    # A per-owner lock covers thread creation and admission; database row locks
    # protect state transitions across processes as well.
    async with connector_service.dispatch_lock(rt.owner_id, 'agent-tests'):
        async with rt.session() as db:
            await begin_write(db)
            row = await owned(db, rt.owner_id, identifier, lock=True)
            if row.status != 'offered':
                return await describe(db, row)
            agent = await target(db, rt.owner_id, row.lead_thread_id, row.agent_id)
            adapter = rt.adapters.get(agent.provider)
            if adapter is None or not capabilities_of(adapter).plan:
                raise ValueError('This engine cannot enforce read-only plan mode.')
            if sample is not None:
                row.sample = agent_memory.redact_secrets(sample)[0]
            row.missing_apps = await missing(db, row)
            row.revision = setup.revision(agent)
            thread = await rt.create_thread(agent_id=agent.id, db=db)
            row.thread_id, row.status = thread.id, 'starting'
            row.created_at = datetime.now(UTC)
            await db.commit()
        try:
            await rt.send_turn(thread.id, 'Test this task using reads only. Explain your answer and what you would have done. '
                               'Do not change files, connected apps or settings. Missing apps: ' + ', '.join(row.missing_apps) + '\n\n' + row.sample,
                               approval_mode='plan', configuration_allowed=False, internal=True, agent_test_id=row.id)
        except Exception:
            async with rt.session() as db:
                await begin_write(db)
                saved = await owned(db, rt.owner_id, identifier, lock=True)
                if saved.turn_id is None:
                    saved.status = 'failed'
                    saved.finished_at = datetime.now(UTC)
                    await db.commit()
            raise ValueError('The test could not start. Check the engine, then offer another test.') from None
    return await get(rt, identifier)


async def admit(db, thread, identifier):
    row = await db.scalar(select(AgentTest).where(AgentTest.thread_id == thread.id).with_for_update())
    if row is None and identifier is None:
        return None
    if row is None or row.id != identifier or row.owner_id != thread.owner_id or row.status != 'starting' or row.turn_id is not None:
        raise thread_store.ThreadBusy(thread.id)
    row.status = 'running'
    return row


async def settle(rt, identifier):
    async with rt.session() as db:
        await begin_write(db)
        row = await owned(db, rt.owner_id, identifier, lock=True)
        if row.status not in ('starting', 'running'):
            return
        turn = await db.get(Turn, row.turn_id) if row.turn_id else None
        if turn and turn.status == 'running':
            return
        if turn is None and row.created_at > datetime.now(UTC) - timedelta(minutes=5):
            return
        row.status = 'succeeded' if turn and turn.status == 'succeeded' and (turn.result or '').strip() else 'failed'
        row.finished_at = turn.finished_at if turn else datetime.now(UTC)
        await chat_cards.add(db, row.lead_thread_id, {'kind': 'bot_test_result', 'test_id': row.id, 'agent_id': row.agent_id})
        await db.commit()
    rt.hub.notify(row.lead_thread_id)


async def after_turn(rt, turn_id):
    async with rt.session() as db:
        identifier = await db.scalar(select(AgentTest.id).where(AgentTest.owner_id == rt.owner_id, AgentTest.turn_id == turn_id))
    if identifier:
        await settle(rt, identifier)


async def tick(rt):
    async with rt.session() as db:
        ids = list(await db.scalars(select(AgentTest.id).where(AgentTest.owner_id == rt.owner_id, AgentTest.status.in_(('starting', 'running')))))
    for identifier in ids:
        await settle(rt, identifier)


async def describe(db, row):
    turn = await db.get(Turn, row.turn_id) if row.turn_id else None
    agent = await db.get(Agent, row.agent_id)
    routines = list(await db.scalars(select(Routine.id).where(Routine.owner_id == row.owner_id, Routine.agent_id == row.agent_id, Routine.paused.is_(True))))
    return {key: getattr(row, key) for key in ('id', 'agent_id', 'lead_thread_id', 'thread_id', 'sample', 'status', 'missing_apps', 'finished_at')} | {
        'name': agent.name if agent else '', 'answer': (turn.result or '')[:32000] if turn else '',
        'routine_ids': routines, 'current': bool(agent and setup.revision(agent) == row.revision)}


async def get(rt, identifier):
    await settle(rt, identifier)
    async with rt.session() as db:
        return await describe(db, await owned(db, rt.owner_id, identifier))


async def act(rt, identifier, action, correction=None, *, configuration_allowed=False):
    async with connector_service.dispatch_lock(rt.owner_id, 'agent-tests'):
        async with rt.session() as db:
            await begin_write(db)
            row = await owned(db, rt.owner_id, identifier, lock=True)
            agent = await target(db, rt.owner_id, row.lead_thread_id, row.agent_id)
            if action == 'keep':
                if row.status == 'kept':
                    return await describe(db, row)
                if row.status != 'succeeded' or setup.revision(agent) != row.revision:
                    raise ValueError('Run a successful test of the current bot before keeping it.')
                row.status = 'kept'
            elif action == 'change':
                if row.status == 'changed':
                    return await describe(db, row)
                if row.status not in ('succeeded', 'failed', 'kept'):
                    raise ValueError('Wait for the test to finish.')
                if not correction or not correction.strip():
                    raise ValueError('Describe what to change.')
                # Admission changes the state in the same transaction as the turn.
                # A busy lead leaves this review retryable.
            else:
                raise ValueError('Unknown test action.')
            await db.commit()
        if action == 'change':
            try:
                await rt.send_turn(
                    row.lead_thread_id,
                    f'Update the existing bot with id {row.agent_id}; do not create another bot. '
                    'Read its current revision, apply this correction, then offer_bot_test again:\n' + correction,
                    agent_test_change_id=row.id, configuration_allowed=configuration_allowed,
                    agent_setup_allowed=not configuration_allowed,
                )
            except thread_store.ThreadBusy:
                raise ValueError('Wait for the lead to finish, then send the correction again.') from None
    return await get(rt, identifier)


async def admit_change(db, thread, identifier):
    if identifier is None:
        return
    row = await owned(db, thread.owner_id, identifier, lock=True)
    if row.lead_thread_id != thread.id or row.status not in ('succeeded', 'failed', 'kept'):
        raise thread_store.ThreadBusy(thread.id)
    row.status = 'changed'
