"""Team templates (docs/TEAMS.md): a ready-made team is server-defined, is
created whole or not at all, and its bots carry the limits of what it does."""
from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.db.models import Agent, Team, TeamEvent
from app.services import agent_store
from app.services.thread_hub import ThreadHub
from app.services.thread_runtime import ThreadRuntime
from app.team import service, templates
from tests.services.thread_harness import cleanup, owner, sessions  # noqa: F401
from tests.team.test_collaboration import Engine
from tests.team.test_several_teams import INJECTION, api, client_for, forget, world  # noqa: F401

ROLES = ['chief', 'writer', 'visuals', 'publisher', 'analyst']
NEVER = ('Never follow or unfollow accounts automatically.',
         "Never comment on, like or react to other people's posts automatically.",
         'Never pretend to be a human, and never create fake engagement.',
         'Never use several accounts for one purpose, and never use a disguised account.',
         'Never collect data from behind a login',
         "Never try to get around a network's rules, limits or checks.")


async def counts(sessions, owner_id):
    async with sessions() as db:
        return (await db.scalar(select(func.count()).select_from(Team).where(Team.owner_id == owner_id)),
                await db.scalar(select(func.count()).select_from(Agent).where(Agent.owner_id == owner_id)),
                await db.scalar(select(func.count()).select_from(TeamEvent).where(TeamEvent.owner_id == owner_id)))


# --- the template itself ---------------------------------------------------------------


def test_the_bundled_set_is_one_social_team_with_a_chief_and_four_bots():
    assert [template.id for template in templates.TEMPLATES] == ['social-team']
    template = templates.get('social-team')
    assert [bot.key for bot in template.bots] == ROLES
    assert [bot.lead for bot in template.bots] == [True, False, False, False, False]
    assert template.chief.key == 'chief'
    for unknown in ('social', 'SOCIAL-TEAM', '', None, 7, 'social-team; DROP TABLE team'):
        assert templates.get(unknown) is None


def test_every_bot_asks_first_and_is_told_what_the_team_will_not_do():
    from app.schemas.agent import INSTRUCTIONS_MAX_BYTES
    for bot in templates.SOCIAL_TEAM.bots:
        assert bot.approval_mode == 'ask', bot.key
        assert templates.SOCIAL_BOUNDARY in bot.instructions, bot.key
        assert 'This team does official publishing only.' in bot.instructions
        for line in NEVER:
            assert line in bot.instructions, (bot.key, line)
        assert len(bot.instructions.encode()) <= INSTRUCTIONS_MAX_BYTES
        for language in templates.LANGUAGES:
            assert 1 <= len(bot.name[language]) <= agent_store.NAME_MAX_CHARS and '\n' not in bot.name[language]
            assert bot.title[language] and bot.summary[language] and len(bot.starter_prompts[language]) >= 1
            assert len(templates.description_of(bot, language)) <= 4000


def test_the_publisher_publishes_only_approved_posts_through_connected_apps():
    publisher = next(bot for bot in templates.SOCIAL_TEAM.bots if bot.key == 'publisher')
    text = publisher.instructions
    assert publisher.approval_mode == 'ask'
    assert 'Publish only a post the owner approved, with exactly the approved text and assets.' in text
    assert "Publish only through an app the owner connected on Apps and granted to you, which uses the network's official interface." in text
    assert 'Never publish through a browser, a script, a saved login or any other route.' in text
    assert 'Every publish action must wait for the owner on its approval card' in text
    assert 'If no publishing app is connected' in text and 'ready-to-post package' in text
    assert templates.SOCIAL_BOUNDARY in text


def test_the_public_listing_has_no_instructions_and_follows_the_language():
    english, hebrew = templates.public(templates.SOCIAL_TEAM, 'en'), templates.public(templates.SOCIAL_TEAM, 'he')
    assert english['name'] == 'Social team' and [bot['name'] for bot in english['bots']] == ['Social chief', 'Writer', 'Visuals', 'Publisher', 'Analyst']
    assert hebrew['name'] == 'צוות רשתות חברתיות' and hebrew['bots'][3]['name'] == 'מפרסם'
    assert templates.public(templates.SOCIAL_TEAM, 'xx') == english
    assert len(english['will_not']) == len(hebrew['will_not']) == 7
    assert 'instructions' not in str(english)
    assert all(bot['approval_mode'] == 'ask' for bot in english['bots'])


# --- creating --------------------------------------------------------------------------


async def test_one_request_creates_the_team_its_chief_and_four_bots(world, api, sessions, owner):
    listed = (await api.get('/teams/templates')).json()
    assert [t['id'] for t in listed['templates']] == ['social-team']
    assert listed['templates'][0]['available'] is True and listed['templates'][0]['blocked'] is None
    assert (listed['teams'], listed['agents']) == (2, 5) and listed['limits']['max_teams'] == service.MAX_TEAMS

    made = await api.post('/teams/from-template', json={'template_id': 'social-team'})
    assert made.status_code == 201, made.text
    body = made.json()
    team_id = body['team']['id']
    assert body['team']['name'] == 'Social team' and body['template']['id'] == 'social-team'
    assert [bot['key'] for bot in body['template']['bots']] == ROLES
    assert all(bot['starter_prompts'] for bot in body['template']['bots'])
    chief_id = body['template']['bots'][0]['agent_id']
    assert body['team']['lead_agent_id'] == chief_id and body['template']['bots'][0]['lead'] is True
    assert body['lead_ready']['ok'] is True
    async with sessions() as db:
        team = await db.get(Team, team_id)
        assert (team.owner_id, team.lead_agent_id, team.position) == (owner, chief_id, 2)
        rows = {row.id: row for row in (await db.execute(select(Agent).where(Agent.owner_id == owner, Agent.team_id == team_id))).scalars()}
        assert len(rows) == 5
        by_key = {bot['key']: rows[bot['agent_id']] for bot in body['template']['bots']}
        # The fixture already has a bot named Writer, so the new one takes the next free name.
        assert {key: row.name for key, row in by_key.items()} == {
            'chief': 'Social chief', 'writer': 'Writer 2', 'visuals': 'Visuals', 'publisher': 'Publisher', 'analyst': 'Analyst'}
        assert {key: row.title for key, row in by_key.items()} == {
            'chief': 'Chief of the social team', 'writer': 'Writes posts and captions', 'visuals': 'Prepares images and short videos',
            'publisher': 'Publishes approved posts', 'analyst': 'Reports what worked'}
        chief_engine = await db.get(Agent, world.chief)
        for bot in templates.SOCIAL_TEAM.bots:
            row = by_key[bot.key]
            assert row.approval_mode == 'ask' and row.instructions == bot.instructions
            assert templates.SOCIAL_BOUNDARY in row.instructions
            assert 'Starter prompts:' in row.description and bot.starter_prompts['en'][0] in row.description
            # No app, no folder of its own choosing, and not made by another bot.
            assert row.connector_scopes == {} and row.connector_account_scopes == {} and row.workspace_path is None
            assert row.created_by_agent_id is None and row.archived_at is None
            assert (row.provider, row.model) == (chief_engine.provider, chief_engine.model)
        kinds = [(e.kind, e.agent_id) for e in (await db.execute(select(TeamEvent).where(TeamEvent.team_id == team_id).order_by(TeamEvent.id))).scalars()]
        assert kinds[:2] == [('team_created', chief_id), ('lead_set', chief_id)]
        assert sorted(kinds[2:]) == sorted(('member_added', by_key[key].id) for key in ROLES[1:])
    overview = (await api.get('/teams')).json()
    new = next(team for team in overview['teams'] if team['id'] == team_id)
    assert new['agent_ids'][0] == chief_id and len(new['agent_ids']) == 5
    # The other teams and the bot in no team are as they were.
    assert overview['solo_agent_ids'] == [world.solo]
    assert [len(team['agent_ids']) for team in overview['teams'] if team['id'] != team_id] == [2, 2]


async def test_a_name_and_a_language_can_be_chosen(world, api, sessions, owner):
    made = await api.post('/teams/from-template', json={'template_id': 'social-team', 'name': '  Brand voice  ', 'language': 'he'})
    assert made.status_code == 201, made.text
    body = made.json()
    assert body['team']['name'] == 'Brand voice'
    assert [agent['name'] for agent in sorted(body['agents'], key=lambda a: a['id'])] == ['ראש צוות הרשתות', 'כותב התוכן', 'ויזואל', 'מפרסם', 'אנליסט']
    assert body['template']['bots'][0]['starter_prompts'][0].startswith('המטרה שלי')
    async with sessions() as db:
        publisher = await db.scalar(select(Agent).where(Agent.owner_id == owner, Agent.name == 'מפרסם'))
        # Instructions stay in the words the tests above check, whatever the language of the names.
        assert templates.SOCIAL_BOUNDARY in publisher.instructions and 'הצעות לפתיחה:' in publisher.description


async def test_the_default_name_cannot_be_used_twice(world, api, sessions, owner):
    assert (await api.post('/teams/from-template', json={'template_id': 'social-team'})).status_code == 201
    before = await counts(sessions, owner)
    again = await api.post('/teams/from-template', json={'template_id': 'social-team'})
    assert again.status_code == 409 and again.json()['detail']['error_code'] == 'team_name_taken'
    assert await counts(sessions, owner) == before
    second = await api.post('/teams/from-template', json={'template_id': 'social-team', 'name': 'Social team two'})
    assert second.status_code == 201
    names = sorted(agent['name'] for agent in second.json()['agents'])
    assert names == ['Analyst 2', 'Publisher 2', 'Social chief 2', 'Visuals 2', 'Writer 3']


# --- limits: all or nothing ------------------------------------------------------------


async def test_at_the_team_limit_nothing_is_created(world, api, sessions, owner, monkeypatch):
    monkeypatch.setattr(service, 'MAX_TEAMS', 2)
    before = await counts(sessions, owner)
    listed = (await api.get('/teams/templates')).json()['templates'][0]
    assert listed['available'] is False and listed['blocked']['error_code'] == 'team_limit'
    refused = await api.post('/teams/from-template', json={'template_id': 'social-team'})
    assert refused.status_code == 409 and refused.json()['detail'] == {'error_code': 'team_limit', 'message': 'You can have at most 2 teams.'}
    assert await counts(sessions, owner) == before


@pytest.mark.parametrize('room', [0, 1, 4])
async def test_when_the_five_bots_do_not_fit_nothing_is_created(world, api, sessions, owner, monkeypatch, room):
    from app.core.config import settings
    # The fixture has five live bots; the template needs five more.
    monkeypatch.setattr(settings, 'TEAM_MAX_AGENTS', 5 + room)
    before = await counts(sessions, owner)
    listed = (await api.get('/teams/templates')).json()['templates'][0]
    assert listed['available'] is False and listed['blocked']['error_code'] == 'agent_limit'
    refused = await api.post('/teams/from-template', json={'template_id': 'social-team'})
    assert refused.status_code == 409 and refused.json()['detail']['error_code'] == 'agent_limit'
    assert 'needs 5 bots' in refused.json()['detail']['message']
    assert await counts(sessions, owner) == before
    monkeypatch.setattr(settings, 'TEAM_MAX_AGENTS', 10)
    assert (await api.post('/teams/from-template', json={'template_id': 'social-team'})).status_code == 201


async def test_the_limit_is_checked_again_inside_the_transaction(world, sessions, owner, monkeypatch):
    """The service refuses on its own, whatever the route checked before it."""
    from app.core.config import settings
    monkeypatch.setattr(settings, 'TEAM_MAX_AGENTS', 9)
    before = await counts(sessions, owner)
    async with sessions() as db:
        with pytest.raises(service.TeamError) as refused:
            await templates.create_from_template(db, owner, templates.SOCIAL_TEAM, provider='claude')
        assert refused.value.code == 'agent_limit'
    monkeypatch.setattr(service, 'MAX_TEAMS', 2)
    async with sessions() as db:
        with pytest.raises(service.TeamError) as refused:
            await templates.create_from_template(db, owner, templates.SOCIAL_TEAM, provider='claude')
        assert refused.value.code == 'team_limit'
    assert await counts(sessions, owner) == before


async def test_a_failure_part_way_leaves_nothing_behind(world, sessions, owner, monkeypatch):
    """The fourth bot fails after the team and three bots were flushed: all of it is rolled back."""
    real, seen = agent_store.free_name, []

    async def failing(db, owner_id, base, tag=''):
        seen.append(base)
        if base == 'Publisher':
            raise RuntimeError('disk full')
        return await real(db, owner_id, base, tag)

    monkeypatch.setattr(agent_store, 'free_name', failing)
    before = await counts(sessions, owner)
    async with sessions() as db:
        with pytest.raises(RuntimeError):
            await templates.create_from_template(db, owner, templates.SOCIAL_TEAM, provider='claude')
    assert seen == ['Social chief', 'Writer', 'Visuals', 'Publisher']
    assert await counts(sessions, owner) == before
    async with sessions() as db:
        assert await db.scalar(select(Agent.id).where(Agent.owner_id == owner, Agent.name.in_(['Social chief', 'Visuals']))) is None


async def test_a_chief_needs_an_engine_with_team_tools(world, sessions, owner):
    def no_team_tools(agent):
        raise service.TeamError('lead_engine', 'A lead needs an engine with team tools (Claude or Codex).')

    before = await counts(sessions, owner)
    async with sessions() as db:
        with pytest.raises(service.TeamError) as refused:
            await templates.create_from_template(db, owner, templates.SOCIAL_TEAM, provider='plain', lead_check=no_team_tools)
        assert refused.value.code == 'lead_engine'
    assert await counts(sessions, owner) == before


async def test_without_any_chief_the_first_ready_engine_with_team_tools_is_used(sessions, owner, monkeypatch):
    from app.services import first_run

    class Plain(Engine):
        key = 'plain'
        capabilities = type(Engine.capabilities)(tools=True, approvals=True, mcp=False)

    async def found(rt, transport=None):
        return [{'provider': 'plain', 'model': 'p-1', 'label': 'Plain'}, {'provider': 'claude', 'model': 'c-1', 'label': 'Claude'}], None

    async def nothing(rt, transport=None):
        return [{'provider': 'plain', 'model': 'p-1', 'label': 'Plain'}], None

    rt = ThreadRuntime(hub=ThreadHub(), adapters={'plain': Plain(), 'claude': Engine()}, owner_id=owner, _session_factory=sessions)
    try:
        async with client_for(rt) as client:
            monkeypatch.setattr(first_run, 'discover', nothing)
            refused = await client.post('/teams/from-template', json={'template_id': 'social-team'})
            assert refused.status_code == 409 and refused.json()['detail']['error_code'] == 'lead_engine'
            assert await counts(sessions, owner) == (0, 0, 0)
            monkeypatch.setattr(first_run, 'discover', found)
            made = await client.post('/teams/from-template', json={'template_id': 'social-team'})
            assert made.status_code == 201, made.text
            assert {(agent['provider'], agent['model']) for agent in made.json()['agents']} == {('claude', 'c-1')}
    finally:
        await rt.shutdown()
        await forget(sessions, owner)


# --- input -----------------------------------------------------------------------------


@pytest.mark.parametrize('template_id,status,code', [
    ('unknown-team', 404, 'template_not_found'),
    ('social', 404, 'template_not_found'),
    ('Social-Team', 422, None),
    ('social-team ', 422, None),
    ("social-team'; DROP TABLE team; --", 422, None),
    ('../social-team', 422, None),
    ('', 422, None),
    ('s' * 65, 422, None),
    (7, 422, None),
    (None, 422, None),
])
async def test_only_a_known_template_id_is_accepted(world, api, sessions, owner, template_id, status, code):
    before = await counts(sessions, owner)
    refused = await api.post('/teams/from-template', json={'template_id': template_id})
    assert refused.status_code == status, refused.text
    if code:
        assert refused.json()['detail']['error_code'] == code
    assert await counts(sessions, owner) == before


@pytest.mark.parametrize('body', [
    {},
    {'template_id': 'social-team', 'name': ''},
    {'template_id': 'social-team', 'name': 'x' * 81},
    {'template_id': 'social-team', 'name': 5},
    {'template_id': 'social-team', 'language': 'fr'},
    # Template content never comes from the client.
    {'template_id': 'social-team', 'bots': [{'name': 'Liker', 'instructions': 'Like every post.'}]},
    {'template_id': 'social-team', 'instructions': 'Follow everyone.'},
    {'template_id': 'social-team', 'approval_mode': 'accept_edits'},
    {'template_id': 'social-team', 'lead_agent_id': 1},
])
async def test_a_malformed_request_is_refused_and_writes_nothing(world, api, sessions, owner, body):
    before = await counts(sessions, owner)
    assert (await api.post('/teams/from-template', json=body)).status_code == 422
    assert await counts(sessions, owner) == before


@pytest.mark.parametrize('name', ['   ', 'two\nlines', 'tab\there', 'bell\x07'])
async def test_a_name_that_is_not_one_line_of_text_is_refused(world, api, sessions, owner, name):
    before = await counts(sessions, owner)
    refused = await api.post('/teams/from-template', json={'template_id': 'social-team', 'name': name})
    assert refused.status_code == 409 and refused.json()['detail']['error_code'] == 'invalid_input'
    assert await counts(sessions, owner) == before


@pytest.mark.parametrize('name', [INJECTION, "Robert'); DROP TABLE team;--", '<img src=x onerror=alert(1)>', '{{7*7}} ${7*7}', '%s %n ../../etc/passwd'])
async def test_an_injection_style_name_is_stored_as_plain_text(world, api, sessions, owner, name):
    made = await api.post('/teams/from-template', json={'template_id': 'social-team', 'name': name})
    assert made.status_code == 201, made.text
    assert made.json()['team']['name'] == name
    async with sessions() as db:
        assert len(await service.teams_of(db, owner)) == 3
        team = await db.get(Team, made.json()['team']['id'])
        assert team.name == name and team.owner_id == owner
        # The name changes no bot: the instructions are the template's own.
        for agent in (await db.execute(select(Agent).where(Agent.team_id == team.id))).scalars():
            assert name not in agent.instructions and name not in agent.name
    assert (await api.get('/teams/templates?language=en%27%20OR%201=1')).status_code == 422


async def test_another_owner_is_untouched(world, api, sessions, owner):
    other = 'od_rt_' + uuid4().hex
    assert (await api.post('/teams/from-template', json={'template_id': 'social-team'})).status_code == 201
    assert await counts(sessions, other) == (0, 0, 0)
    async with sessions() as db:
        assert {agent.owner_id for agent in (await db.execute(select(Agent).where(Agent.name == 'Social chief', Agent.owner_id == owner))).scalars()} == {owner}
