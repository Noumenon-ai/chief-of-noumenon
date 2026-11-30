"""Scripted turns exercise rehearsal admission, read-only gates and owner review."""
import asyncio
from dataclasses import replace
from sqlalchemy import select, func
import pytest
from app.db.models import Agent, AgentTest, Event, Routine, Thread, Turn
from app.services import agent_store, agent_tests, chat_cards, thread_store
from app.services.provider_adapter import TurnOutcome
from app.services.thread_store import ThreadBusy
from app.team import setup, policy, service
from tests.team.test_collaboration import harness  # noqa: F401
from tests.services.thread_harness import sessions, owner, cleanup, wait_until  # noqa: F401


async def offered(harness, sessions, **kwargs):
    rt, engine, lead, worker = harness
    engine.capabilities = replace(engine.capabilities, plan=True)
    thread = await rt.create_thread(agent_id=lead.id)
    seen = {}
    async def offer(ctx, sink, gate):
        seen.update(await agent_tests.offer(rt, rt._runs[ctx.turn_id], worker.id, 'Summarize bills', **kwargs))
        return TurnOutcome('succeeded', result='Test offered')
    engine.handlers[thread.id] = offer
    turn = await rt.send_turn(thread.id, 'Set up a bills bot')
    await wait_until(lambda: turn.id not in rt._runs)
    assert 'test_id' in seen
    return seen['test_id'], thread


async def completed(rt, identifier):
    async def done():
        row = await agent_tests.get(rt, identifier)
        return row if row['status'] not in ('offered', 'starting', 'running') else None
    return await wait_until(done)


async def test_plan_one_turn_keep_and_routine_remains_paused(harness, sessions):
    rt, engine, lead, worker = harness
    async with sessions() as db:
        await agent_store.update_agent(db, worker.id, approval_mode='accept_edits')
        routine = Routine(owner_id=rt.owner_id, agent_id=worker.id, name='Bills', prompt='Bills', timezone='UTC', schedule_kind='interval', schedule_spec={'minutes': 60}, paused=True)
        db.add(routine); await db.commit()
    identifier, source = await offered(harness, sessions)
    first, second = await asyncio.gather(agent_tests.start(rt, identifier), agent_tests.start(rt, identifier))
    assert first['thread_id'] == second['thread_id'] != source.id
    result = await completed(rt, identifier)
    ctx = next(c for c in engine.contexts if c.thread_id == result['thread_id'])
    assert ctx.approval_mode == 'plan' and ctx.team.configuration_allowed is False
    assert ctx.resume is False
    with pytest.raises(ThreadBusy):
        await rt.send_turn(result['thread_id'], 'Now write', approval_mode='accept_edits')
    with pytest.raises(ValueError):
        await agent_tests.act(rt, identifier, 'unknown')
    kept = await agent_tests.act(rt, identifier, 'keep')
    assert kept['status'] == 'kept'
    assert (await agent_tests.act(rt, identifier, 'keep'))['status'] == 'kept'
    async with sessions() as db:
        assert (await db.get(Routine, routine.id)).paused
        assert await db.scalar(select(func.count()).select_from(Turn).where(Turn.thread_id == result['thread_id'])) == 1
        cards = list(await db.scalars(select(Event).where(Event.thread_id == source.id, Event.type == 'chat.card').order_by(Event.seq)))
        assert [e.data['kind'] for e in cards] == ['bot_test', 'bot_test_result']


async def test_change_updates_same_bot_and_can_test_again(harness, sessions):
    rt, engine, lead, worker = harness
    identifier, source = await offered(harness, sessions)
    await agent_tests.start(rt, identifier)
    await completed(rt, identifier)
    seen = {}
    async def correct(ctx, sink, gate):
        assert f'id {worker.id}' in ctx.prompt
        async with sessions() as db:
            agent = await db.get(Agent, worker.id)
            revision = setup.revision(agent)
        seen['change'] = await setup.call(rt, rt._runs[ctx.turn_id], 'propose_team_setup', {'operations': [
            {'op': 'update', 'agent_id': worker.id, 'expected_revision': revision, 'fields': {'instructions': 'Group bills by due date.'}}]})
        seen['offer'] = await agent_tests.offer(rt, rt._runs[ctx.turn_id], worker.id, 'Group bills by due date')
        return TurnOutcome('succeeded', result='Updated the same bot')
    engine.handlers[source.id] = correct
    async with sessions() as db:
        before = await db.scalar(select(func.count()).select_from(Agent).where(Agent.owner_id == rt.owner_id))
    await agent_tests.act(rt, identifier, 'change', 'Group by due date', configuration_allowed=True)
    await wait_until(lambda: 'offer' in seen)
    async with sessions() as db:
        assert (await db.get(Agent, worker.id)).instructions == 'Group bills by due date.'
        assert await db.scalar(select(func.count()).select_from(Agent).where(Agent.owner_id == rt.owner_id)) == before
    assert seen['offer']['test_id'] != identifier
    await agent_tests.start(rt, seen['offer']['test_id'])
    assert (await completed(rt, seen['offer']['test_id']))['status'] == 'succeeded'


async def test_stale_failed_and_other_owner_cannot_keep(harness, sessions):
    rt, engine, lead, worker = harness
    identifier, source = await offered(harness, sessions)
    with pytest.raises(ValueError): await agent_tests.act(rt, identifier, 'keep')
    await agent_tests.start(rt, identifier)
    await completed(rt, identifier)
    async with sessions() as db:
        await agent_store.update_agent(db, worker.id, instructions='Changed')
        with pytest.raises(LookupError): await agent_tests.owned(db, 'other-owner', identifier)
    with pytest.raises(ValueError, match='current bot'): await agent_tests.act(rt, identifier, 'keep')
    # Existing owner deletion cascades stored test state, retaining conversations.
    from app.services.agent_removal import remove_agent
    await remove_agent(rt, worker.id)
    async with sessions() as db:
        assert await db.get(AgentTest, identifier) is None
        assert await db.get(Thread, source.id) is not None


@pytest.mark.parametrize('name', ['create_agent', 'propose_team_setup'])
def test_manage_scope_is_narrow_and_cannot_keep_or_activate(name):
    team = policy.TurnTeam(1, 1, True, True, origin='managed', configuration_allowed=False, agent_setup_allowed=True)
    assert policy.automatic('mcp__team__' + name, 'ask', team, {})[0] == 'allowed'
    assert policy.automatic('mcp__team__' + name, 'plan', team, {})[0] == 'denied'
    for forbidden in ['keep', 'keep_bot', 'manage_routine', 'propose_bot_deletion', 'create_room', 'propose_profile']:
        assert policy.automatic('mcp__team__' + forbidden, 'ask', team, {})[0] == 'denied'


async def test_manage_creation_uses_existing_path_without_extra_powers(harness, sessions):
    rt, engine, lead, worker = harness
    thread = await rt.create_thread(agent_id=lead.id)
    seen = {}
    async def create(ctx, sink, gate):
        run = rt._runs[ctx.turn_id]
        seen['result'] = await setup.call(rt, run, 'create_agent', {'name': 'Phone helper', 'instructions': 'Read bills'})
        with pytest.raises(ValueError):
            await setup.call(rt, run, 'create_agent', {'name': 'Shared', 'instructions': 'Read', 'share_workspace': True})
        return TurnOutcome('succeeded', result='Created')
    engine.handlers[thread.id] = create
    turn = await rt.send_turn(thread.id, 'Make a bot', configuration_allowed=False, agent_setup_allowed=True)
    await wait_until(lambda: turn.id not in rt._runs)
    assert seen['result']['state'] == 'applied'
    async with sessions() as db:
        bot = await db.get(Agent, seen['result']['agent_id'])
        assert bot.approval_mode == 'ask' and not bot.connector_account_scopes
        assert await db.scalar(select(AgentTest.id).where(AgentTest.agent_id == bot.id))


async def test_unsupported_engine_and_failed_turn_cannot_be_kept(harness, sessions, monkeypatch):
    rt, engine, lead, worker = harness
    identifier, source = await offered(harness, sessions)
    engine.capabilities = replace(engine.capabilities, plan=False)
    with pytest.raises(ValueError, match='read-only'):
        await agent_tests.start(rt, identifier)
    assert (await agent_tests.get(rt, identifier))['status'] == 'offered'
    engine.capabilities = replace(engine.capabilities, plan=True)
    async def fail(ctx, sink, gate):
        return TurnOutcome('failed', error='Scripted test failure') if ctx.approval_mode == 'plan' else TurnOutcome('succeeded', result='Failure noted')
    monkeypatch.setattr(engine, 'run_turn', fail)
    await agent_tests.start(rt, identifier)
    assert (await completed(rt, identifier))['status'] == 'failed'
    with pytest.raises(ValueError): await agent_tests.act(rt, identifier, 'keep')
    await agent_tests.tick(rt)
    await agent_tests.tick(rt)
    async with sessions() as db:
        cards = list(await db.scalars(select(Event).where(Event.thread_id == source.id, Event.type == 'chat.card')))
        assert sum(e.data['kind'] == 'bot_test_result' for e in cards) == 1
    await rt.shutdown()
    assert not rt._runs and not rt.notices.tasks
    async with sessions() as db:
        turns = list(await db.scalars(select(Turn).join(Thread).where(Thread.owner_id == rt.owner_id)))
        assert turns and all(t.status != 'running' and t.finished_at is not None for t in turns)


@pytest.mark.parametrize('notice_task', [False, True])
async def test_shutdown_settles_a_turn_committed_during_admission(harness, sessions, monkeypatch, notice_task):
    rt, engine, lead, worker = harness
    thread = await rt.create_thread(agent_id=lead.id, kind='team_notices')
    admitted, release, stopping = asyncio.Event(), asyncio.Event(), asyncio.Event()
    original_start = thread_store.start_turn
    original_close = rt.codex_account.close

    async def paused_start(*args, **kwargs):
        turn = await original_start(*args, **kwargs)
        admitted.set()
        await release.wait()
        return turn

    async def closing():
        stopping.set()
        await original_close()

    monkeypatch.setattr(thread_store, 'start_turn', paused_start)
    monkeypatch.setattr(rt.codex_account, 'close', closing)
    admission = rt.send_turn(thread.id, 'Failure noted', team_origin='harness', internal=True)
    if notice_task:
        rt.notices.spawn(admission)
        task = next(iter(rt.notices.tasks))
    else:
        task = asyncio.create_task(admission)
    shutdown = None
    try:
        await asyncio.wait_for(admitted.wait(), 5)
        # The row is committed, but the runtime has not registered its run yet.
        assert not rt._runs
        shutdown = asyncio.create_task(rt.shutdown())
        await asyncio.wait_for(stopping.wait(), 5)
        release.set()
        await asyncio.wait_for(shutdown, 5)
        assert task.done() and not rt._runs and not rt.notices.tasks
        async with sessions() as db:
            turn = await db.scalar(select(Turn).where(Turn.thread_id == thread.id))
            assert turn.status in ('succeeded', 'interrupted')
            assert turn.finished_at is not None
            assert await thread_store.running_turn_id(db, thread.id) is None
    finally:
        release.set()
        await task
        if shutdown is not None:
            await shutdown
        await rt.shutdown()


async def test_busy_lead_keeps_correction_retryable(harness, sessions):
    rt, engine, lead, worker = harness
    identifier, source = await offered(harness, sessions)
    await agent_tests.start(rt, identifier)
    await completed(rt, identifier)
    del engine.handlers[source.id]
    turn = await rt.send_turn(source.id, 'BLOCK')
    with pytest.raises(ValueError, match='Wait for the lead'):
        await agent_tests.act(rt, identifier, 'change', 'Correction', configuration_allowed=True)
    assert (await agent_tests.get(rt, identifier))['status'] == 'succeeded'
    assert turn.id in rt._runs
    await rt.shutdown()
