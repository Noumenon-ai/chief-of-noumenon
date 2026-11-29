"""Actual connector transport with a scripted engine, no live accounts."""
from dataclasses import replace
from sqlalchemy import select
from app.db.models import AgentTest, Event
from app.services import agent_store, agent_tests, chat_cards
from app.services.api_tools import Tools
from app.services.provider_adapter import TurnOutcome
from app.team import service, setup
from tests.services.test_local_connector import world, connector, arguments  # noqa: F401
from tests.services.test_composio_bridge import ask
from tests.services.thread_harness import owner, sessions, cleanup, wait_until  # noqa: F401


async def test_rehearsal_denies_files_and_app_writes_but_reads_with_normal_gate(world, sessions, connector, tmp_path):
    rt, engine, bot = world
    engine.capabilities = replace(engine.capabilities, plan=True)
    async with sessions() as db:
        lead = await agent_store.create_agent(db, owner_id=rt.owner_id, name='Lead')
        await service.set_lead(db, rt.owner_id, lead.id)
        await service.change_member(db, rt.owner_id, bot.id)
        bot = await agent_store.update_agent(db, bot.id, approval_mode='accept_edits')
    thread = await rt.create_thread(agent_id=lead.id)
    async with sessions() as db:
        row = AgentTest(owner_id=rt.owner_id, agent_id=bot.id, lead_thread_id=thread.id, sample='Read and create an item', revision=setup.revision(bot), required_apps=['testapp'])
        db.add(row); await db.commit()
    seen = {}
    async def handler(ctx, sink, gate):
        assert ctx.approval_mode == 'plan'
        tools = Tools(ctx, sink, gate)
        outside = tmp_path / 'outside.txt'
        outside.write_text('Unchanged')
        link = ctx.workspace / 'escape-link'
        link.symlink_to(outside)
        for path in ['forbidden.txt', '../../outside', '/tmp/forbidden', 'escape-link']:
            assert 'read only' in (await tools.local('write', {'path': path, 'content': 'bad'}))['error']
        assert outside.read_text() == 'Unchanged'
        seen['read'] = await ask(ctx, gate, 'apps_run', arguments(connector))
        seen['write'] = await ask(ctx, gate, 'apps_run', arguments(connector, 'create_item'))
        seen['bypass'] = await ask(ctx, gate, 'apps_run', arguments(connector, 'create_item'), approve=False)
        return TurnOutcome('succeeded', result='Read the items. Would have created an item; writes were refused.')
    engine.handler = handler
    await agent_tests.start(rt, row.id)
    async def done():
        return (await agent_tests.get(rt, row.id))['status'] == 'succeeded'
    await wait_until(done)
    assert 'untrusted_tool_data' in seen['read']
    assert seen['write']['decision'] == 'deny' and 'error' in seen['bypass']
    assert len(connector['calls']) == 1
    assert (await agent_tests.get(rt, row.id))['missing_apps'] == []


async def test_connect_targets_specialist_skip_reported_and_never_copies_grants(world, sessions, connector, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, 'LOCAL_TOOLS_ENABLED', True)
    rt, engine, lead = world
    async with sessions() as db:
        await service.set_lead(db, rt.owner_id, lead.id)
        bot = await agent_store.create_agent(db, owner_id=rt.owner_id, name='New bot')
        await service.change_member(db, rt.owner_id, bot.id)
    thread = await rt.create_thread(agent_id=lead.id)
    async def handler(ctx, sink, gate):
        await chat_cards.suggest(rt, rt._runs[ctx.turn_id], 'suggest_connect', {'provider': 'testapp', 'agent_id': bot.id})
        return TurnOutcome('succeeded', result='Connect the app')
    engine.handler = handler
    turn = await rt.send_turn(thread.id, 'Set up my new bot')
    await wait_until(lambda: turn.id not in rt._runs)
    async with sessions() as db:
        cards = list(await db.scalars(select(Event).where(Event.thread_id == thread.id, Event.type == 'chat.card')))
        card = cards[0].data
        assert card['agent_id'] == bot.id and card['provider'] == 'testapp'
        row = AgentTest(owner_id=rt.owner_id, agent_id=bot.id, lead_thread_id=thread.id, sample='Bills', revision=setup.revision(bot))
        db.add(row); await db.flush()
        assert await agent_tests.missing(db, row) == ['testapp']
        await db.commit()
    async def continued(ctx, sink, gate):
        assert 'Skipped' in ctx.prompt and 'still missing' in ctx.prompt
        return TurnOutcome('succeeded', result='Missing testapp')
    engine.handler = continued
    await chat_cards.respond(rt, thread.id, card['id'], -1, admin=True)
    await wait_until(lambda: not rt._runs)
    from app.services import connector_service
    async with sessions() as db:
        assert await connector_service.grants(db, rt.owner_id, bot.id) == {}
