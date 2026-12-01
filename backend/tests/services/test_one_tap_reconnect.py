"""Reconnect identities come from provider account status, never arbitrary error prose."""
from types import SimpleNamespace
from unittest.mock import AsyncMock
import pytest
from app.services import chat_cards, composio_service, composio_bridge
from app.services.composio_client import Account
from tests.services.test_chat_cards import rt, new_card  # noqa: F401
from tests.services.test_chief_day import sessions  # noqa: F401


def account(identifier='ca_1', status='EXPIRED'):
    return Account(identifier, 'gmail', 'Work', status, None, None)


def test_expired_account_is_exact_and_grant_scoped():
    result = composio_service.expired_account([account()], 'gmail', ['ca_1'])
    assert result['account_id'] == 'ca_1' and result['integration'] == 'composio'
    assert result['code'] == 'sign_in_expired'
    assert composio_service.expired_account([account()], 'gmail', []) is None
    assert composio_service.expired_account([account()], 'github', ['ca_1']) is None
    assert composio_service.expired_account([account(), account('ca_2')], 'gmail') is None
    assert composio_service.expired_account([account(status='ACTIVE')], 'gmail') is None


@pytest.mark.parametrize('integration,connection_id', [('composio', 'ca_2'), ('connector', 'ca_1')])
async def test_reconnect_card_cannot_switch_account_or_route(rt, integration, connection_id):
    thread, card = await new_card(rt, 'connect', provider='gmail', name='Gmail', integration='composio', reconnect_account_id='ca_1')
    with pytest.raises(ValueError, match='same account'):
        await chat_cards.respond(rt, thread.id, card['id'], None, connection_id, admin=True, integration=integration)
    rt.send_turn.assert_not_called()


async def test_card_cannot_grant_across_owner_boundary(rt):
    from app.db.models import Agent
    async with rt.session() as db:
        other = Agent(owner_id='another_owner', name='Other', provider='claude', workspace_path=rt.agent.workspace_path)
        db.add(other); await db.commit()
    thread, card = await new_card(rt, 'connect', provider='gmail', name='Gmail', agent_id=other.id)
    with pytest.raises(LookupError, match='Bot not found'):
        await chat_cards.respond(rt, thread.id, card['id'], None, 'ca_1', admin=True, integration='composio')
    rt.send_turn.assert_not_called()


async def test_composio_failure_offers_one_bound_reconnect_card(tmp_path):
    result = composio_service.expired_account([account()], 'gmail', ['ca_1'])
    bridge = object.__new__(composio_bridge.ComposioBridge)
    bridge._execute_checked = AsyncMock(return_value=result)
    bridge.reconnect_offered = set()
    emit = AsyncMock()
    bridge.run = SimpleNamespace(agent_id=7, ctx=SimpleNamespace(chat_cards_allowed=True), recorder=SimpleNamespace(emit=emit))
    for _ in range(2):
        assert await bridge._execute_with_receipt('gmail_search', {}) == result
    emit.assert_awaited_once()
    card = emit.call_args.args[1]
    assert (card['integration'], card['reconnect_account_id'], card['agent_id']) == ('composio', 'ca_1', 7)


async def test_expired_tool_account_uses_real_client_fake_transport(rt):
    import httpx
    from app import composio_tools
    from app.services.composio_client import ComposioClient
    calls = []
    def handler(request):
        calls.append(request.url.path)
        assert request.method == 'GET' and request.url.path.endswith('/connected_accounts')
        return httpx.Response(200, json={'items': [{'id': 'ca_1', 'user_id': 'u1', 'toolkit': {'slug': 'gmail'}, 'alias': 'Work', 'status': 'EXPIRED'}]})
    async with rt.session() as db:
        await composio_service._save(db, rt.owner_id, {'api_key': 'ak_PRIVATE_MARKER', 'user_id': 'u1', 'session_id': None})
        reply = await composio_service.run_tool(db, rt.owner_id, lambda key: ComposioClient(key, transport=httpx.MockTransport(handler)),
            composio_tools.BY_NAME['gmail_get_profile'], {}, 'Work', allowed_account_ids=['ca_1'])
    assert reply['code'] == 'sign_in_expired' and reply['account_id'] == 'ca_1'
    assert len(calls) == 1
