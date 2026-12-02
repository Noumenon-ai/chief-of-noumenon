"""Who may read and change teams (docs/TEAMS.md, docs/AUTH.md): nobody without
a session, a chat device reads them, only the owner changes them."""

import pytest

from tests.auth.test_auth_api import (  # noqa: F401
    app,
    auth_settings,
    client,
    error_code,
    factory,
    login,
    pairing_code,
    set_owner,
)

CHANGES = [("POST", "/api/v1/teams", {"name": "Instagram", "lead_agent_id": 1}),
           ("PATCH", "/api/v1/teams/1", {"name": "Renamed"}),
           ("DELETE", "/api/v1/teams/1", None),
           ("POST", "/api/v1/team/lead", {"agent_id": 1, "team_id": 1}),
           ("POST", "/api/v1/team/members?team_id=1", {"agent_id": 1})]
READS = ["/api/v1/teams", "/api/v1/teams/attention", "/api/v1/teams/1", "/api/v1/team?team_id=1",
         "/api/v1/team/jobs?team_id=1", "/api/v1/rooms?team_id=1"]


async def test_without_a_session_no_team_route_answers(app, factory):
    async with client(app) as stranger:
        for path in READS:
            response = await stranger.get(path)
            assert response.status_code == 401 and error_code(response) == "auth_required", path
        for method, path, body in CHANGES:
            response = await stranger.request(method, path, json=body)
            assert response.status_code == 401 and error_code(response) == "auth_required", path


@pytest.mark.parametrize("method,path,body", CHANGES)
async def test_a_chat_device_cannot_change_teams(app, factory, method, path, body):
    await set_owner(factory)
    async with client(app) as owner:
        code = await pairing_code(owner, (await login(owner))["csrf_token"], scope="chat")
    async with client(app, peer=("198.51.100.40", 1)) as phone:
        token = (await phone.post("/api/v1/auth/pair", json={"code": code})).json()["token"]
        denied = await phone.request(method, path, json=body, headers={"Authorization": f"Bearer {token}"})
        assert denied.status_code == 403 and error_code(denied) == "scope_denied"


async def test_a_chat_device_reads_the_teams_but_not_the_waiting_list(app, factory):
    from app.auth.policy import required_scope

    assert required_scope("GET", "/api/v1/teams") == "chat"
    assert required_scope("GET", "/api/v1/teams/1") == "chat"
    await set_owner(factory)
    async with client(app) as owner:
        code = await pairing_code(owner, (await login(owner))["csrf_token"], scope="chat")
    async with client(app, peer=("198.51.100.40", 1)) as phone:
        token = (await phone.post("/api/v1/auth/pair", json={"code": code})).json()["token"]
        denied = await phone.get("/api/v1/teams/attention", headers={"Authorization": f"Bearer {token}"})
        assert denied.status_code == 403 and error_code(denied) == "scope_denied"
