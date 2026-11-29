import pytest
from fastapi import FastAPI
from httpx import AsyncClient, ASGITransport
from sqlalchemy import delete

from app.auth import store as auth_store
from app.auth.middleware import AuthMiddleware
from app.core.config import settings
from app.db.models import Agent, WorkspaceJob as Job, WorkspaceJobFile as File
from app.routers.router import router
from app.routers.threads import get_runtime
from tests.services.thread_harness import cleanup, cli, owner, rt, sessions, wait_until  # noqa: F401
from tests.auth.test_auth_api import auth_settings, factory, set_owner  # noqa: F401


@pytest.fixture
async def api(rt, sessions, owner, factory, monkeypatch, tmp_path, cli):
    monkeypatch.setattr(settings, "LOCAL_EXECUTION_ENABLED", True)
    await set_owner(factory)
    app = FastAPI()
    app.include_router(router)
    app.add_middleware(AuthMiddleware, session_factory=factory)
    app.dependency_overrides[get_runtime] = lambda: rt
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    async with sessions() as db:
        agent = Agent(owner_id=owner, name="Writer", workspace_path=str(workspace), memory_enabled=False)
        db.add(agent)
        await db.commit()
    thread = await rt.create_thread(agent_id=agent.id)
    async with AsyncClient(transport=ASGITransport(app, client=("203.0.113.7", 40000)), base_url="http://dots.example.com") as client:
        yield client, thread
    async with sessions() as db:
        await db.execute(delete(File))
        await db.execute(delete(Job).where(Job.owner_id == owner))
        await db.execute(delete(Agent).where(Agent.owner_id == owner))
        await db.commit()


async def bearer(factory, scope):
    async with factory() as db:
        token, _ = await auth_store.create_session(db, kind="device", scopes=auth_store.scopes_for(scope), label="Jobs test")
        return {"Authorization": "Bearer " + token}


async def test_no_auth_and_wrong_scope(api, factory):
    client, thread = api
    for method, path in [("GET", "/jobs"), ("POST", "/jobs"), ("POST", "/jobs/1/approve"), ("POST", "/jobs/1/undo"), ("POST", "/jobs/1/accept"), ("GET", "/jobs/1/files/1/download")]:
        assert (await client.request(method, "/api/v1" + path, json={} if method == "POST" else None)).status_code == 401
    headers = await bearer(factory, "chat")
    for path in ("/jobs/1/undo", "/jobs/1/accept"):
        assert (await client.post("/api/v1" + path, headers=headers)).status_code == 403
    assert (await client.get("/api/v1/jobs/1/files/1/download", headers=headers)).status_code == 403


async def test_chat_plan_approval_and_validation(api, factory, rt):
    from tests.services.test_workspace_jobs import ScriptedEngine
    rt.adapters["claude"] = ScriptedEngine()
    client, thread = api
    headers = await bearer(factory, "chat")
    data = dict(thread_id=thread.id, agent_id=thread.agent_id, goal="Create result", request_key="job-request-key-0001")
    response = await client.post("/api/v1/jobs", json=data, headers=headers)
    assert response.status_code == 201, response.text
    job = response.json()
    async def ready():
        response = await client.get(f'/api/v1/jobs/{job["id"]}', headers=headers)
        return response.json()["status"] == "waiting_for_approval"
    await wait_until(ready)
    assert not job["can_review"]
    result = await client.post(f'/api/v1/jobs/{job["id"]}/approve', headers=headers)
    assert result.status_code == 200, result.text
    for change in ({"goal": "x" * 20001}, {"workspace": "../../outside"}, {"owner_id": "foreign"}, {"attachment_ids": ["../secret"]}, {"thread_id": 999999999999999999}):
        response = await client.post("/api/v1/jobs", json={**data, "request_key": "different-request-key", **change}, headers=headers)
        assert response.status_code in (404, 409, 422), response.text
    for scope in ("files", "manage"):
        allowed = await bearer(factory, scope)
        response = await client.post("/api/v1/jobs/999999/accept", headers=allowed)
        assert response.status_code == 404, response.text
