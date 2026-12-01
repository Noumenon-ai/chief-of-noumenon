"""Composio cards reuse exact agent grants and the existing connection service."""
from sqlalchemy import select
import pytest
from app.db.models import AgentTest, Event
from app.services import agent_store, agent_tests, chat_cards
from app.services.provider_adapter import TurnOutcome
from app.team import service, setup
from tests.services.test_composio_bridge import world, fake  # noqa: F401
from tests.services.thread_harness import sessions, owner, cleanup, wait_until  # noqa: F401


@pytest.mark.parametrize('integration', ['composio', 'connector'])
async def test_composio_card_requires_target_grant_and_reports_missing(world, sessions, monkeypatch, integration):
    from app.core.config import settings
    monkeypatch.setattr(settings, 'LOCAL_TOOLS_ENABLED', True)
    rt, engine, lead = world
    async with sessions() as db:
        await service.set_lead(db, rt.owner_id, lead.id)
        bot = await agent_store.create_agent(db, owner_id=rt.owner_id, name='New GitHub helper')
        await service.change_member(db, rt.owner_id, bot.id)
    thread = await rt.create_thread(agent_id=lead.id)
    async def handler(ctx, sink, gate):
        await chat_cards.suggest(rt, rt._runs[ctx.turn_id], 'suggest_connect', {'provider': 'github', 'agent_id': bot.id, 'integration': 'composio'})
        return TurnOutcome('succeeded', result='Connect GitHub')
    engine.handler = handler
    turn = await rt.send_turn(thread.id, 'Set up this bot')
    await wait_until(lambda: turn.id not in rt._runs)
    async with sessions() as db:
        card = (await db.scalar(select(Event).where(Event.thread_id == thread.id, Event.type == 'chat.card'))).data
        assert card['integration'] == 'composio' and card['agent_id'] == bot.id
        event = await db.scalar(select(Event).where(Event.thread_id == thread.id, Event.type == 'chat.card'))
        event.data = {**event.data, 'integration': integration}
        row = AgentTest(owner_id=rt.owner_id, agent_id=bot.id, lead_thread_id=thread.id, sample='Review issues', required_apps=['github'], revision=setup.revision(bot))
        db.add(row); await db.flush()
        assert await agent_tests.missing(db, row) == ['github']
        await db.commit()
    with pytest.raises(ValueError, match='save access'):
        await chat_cards.respond(rt, thread.id, card['id'], None, 'ca_1', admin=True, integration='composio')
    async with sessions() as db:
        await agent_store.update_agent(db, bot.id, connector_scopes={'github': 'read'}, connector_account_scopes={'github': ['other-account']})
        assert await agent_tests.missing(db, row) == ['github']
        await agent_store.update_agent(db, bot.id, connector_account_scopes={'github': ['ca_1']})
        assert await agent_tests.missing(db, row) == []
    async def continued(ctx, sink, gate):
        assert f'bot {bot.id}' in ctx.prompt
        return TurnOutcome('succeeded', result='Continue setup')
    engine.handler = continued
    await chat_cards.respond(rt, thread.id, card['id'], None, 'ca_1', admin=True, integration='composio')
    await wait_until(lambda: not rt._runs)


async def test_generic_composio_card_validates_catalog_and_blocks_escape_apps(world, sessions, monkeypatch):
    from app import composio_catalog
    from unittest.mock import AsyncMock
    rt, _, _ = world
    known = AsyncMock(return_value=True)
    monkeypatch.setattr(composio_catalog, 'is_known', known)
    async with sessions() as db:
        assert (await chat_cards.provider(db, rt.owner_id, 'slack', 'composio'))['service'] == 'slack'
        known.assert_awaited_once()
        known.return_value = False
        with pytest.raises(ValueError): await chat_cards.provider(db, rt.owner_id, 'unknown', 'composio')
        for app in ['../github', 'shell', 'x' * 201]:
            with pytest.raises(ValueError): await chat_cards.provider(db, rt.owner_id, app, 'composio')
