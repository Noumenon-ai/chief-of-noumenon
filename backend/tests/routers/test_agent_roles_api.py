from types import SimpleNamespace
from uuid import uuid4
import pytest
from sqlalchemy import delete
from app.core.config import settings
from app.db.models import Agent, AgentRole, WorkItem, WorkItemEvent, WorkColumn, WorkBoard
from app.routers.threads import get_runtime
from app.services import agent_roles
from app.services.routine_service import RoutineScheduler, get_scheduler
from tests.auth.test_auth_api import app, factory, auth_settings, client, login, pairing_code, set_owner  # noqa: F401


@pytest.mark.parametrize("scope", ["chat", "files", "manage", "assistant"])
async def test_scopes_owner_input_and_paused_presets(app, factory, monkeypatch, scope):
    monkeypatch.setattr(settings, "LOCAL_EXECUTION_ENABLED", True)
    await set_owner(factory)
    owner = uuid4().hex
    rt = SimpleNamespace(session=factory, owner_id=owner)
    sch = RoutineScheduler(rt)
    monkeypatch.setattr(sch, "kick", lambda: None)
    app.dependency_overrides[get_runtime] = lambda: rt
    app.dependency_overrides[get_scheduler] = lambda: sch
    async with factory() as db:
        agent = Agent(owner_id=owner, name="Builder")
        other = Agent(owner_id=owner + "-other", name="Other")
        db.add_all([agent, other])
        await db.commit()
    try:
        async with client(app) as anonymous:
            for method, path in [("GET", "/roles"), ("PUT", f"/roles/{agent.id}"), ("POST", f"/roles/{agent.id}/status"), ("POST", f"/roles/{agent.id}/check-in"), ("POST", f"/roles/{agent.id}/report")]:
                assert (await anonymous.request(method, "/api/v1" + path, json={})).status_code == 401
        async with client(app) as owner_client, client(app) as device:
            session = await login(owner_client)
            code = await pairing_code(owner_client, session["csrf_token"], scope=scope)
            credential = (await device.post("/api/v1/auth/pair", json={"code":code})).json()["token"]
            device.headers["Authorization"] = "Bearer " + credential
            data = {"title":"Builder", "duties":["Review assigned work"]}
            response = await device.put(f"/api/v1/roles/{agent.id}", json=data)
            assert response.status_code == (200 if scope == "manage" else 403), response.text
            for action in ("check-in", "report"):
                response_run = await device.post(f"/api/v1/roles/{agent.id}/{action}")
                assert response_run.status_code == (409 if scope == "manage" else 403), response_run.text
            if scope == "assistant":
                assert (await device.get("/api/v1/roles")).status_code == 403
                async with factory() as db:
                    await agent_roles.save(db, owner, agent.id, data)
                board = (await device.get("/api/v1/planner/board")).json()
                done = next(c for c in board["columns"] if c["key"] == "done")
                assert (await device.post("/api/v1/planner/items", json={"board_id":board["id"], "column_id":done["id"], "agent_id":agent.id, "title":"Cannot bypass job tools"})).status_code == 403
                assert (await device.post("/api/v1/threads/1/approvals/PRIVATE_MARKER", json={"decision":"allow"})).status_code == 403
                return
            assert (await device.get(f"/api/v1/roles/{other.id}")).status_code == 404
            assert (await device.get(f"/api/v1/roles/{agent.id}/items")).status_code == 200
            if scope == "manage":
                assert response.json()["status"] == "off"
                assert response.json()["next_checkin"] is None
                assert (await device.post(f"/api/v1/roles/{agent.id}/status", json={"status":"on"})).status_code == 409
                for body in [{**data,"owner_id":"../other"}, {**data,"title":"x"*61}, {**data,"timezone":"../../etc/passwd"}, {**data,"max_items":10000}, {**data,"connected_apps":["gmail"]}]:
                    assert (await device.put(f"/api/v1/roles/{agent.id}", json=body)).status_code == 422
                assert (await device.put(f"/api/v1/roles/{other.id}", json=data)).status_code == 404
                for action in ("check-in", "report"):
                    assert (await device.post(f"/api/v1/roles/{other.id}/{action}")).status_code == 404
                    assert (await device.post(f"/api/v1/roles/{agent.id}/status", json={"status":"on", "confirmed":True})).status_code == 200
                    edited = await device.put(f"/api/v1/roles/{agent.id}", json={**data, "title":"Edited"})
                    assert edited.json()["status"] == "on"
                    started = await device.post(f"/api/v1/roles/{agent.id}/{action}")
                    assert started.status_code == 202 and started.json()["state"] == "queued"
                    duplicate = await device.post(f"/api/v1/roles/{agent.id}/{action}")
                    assert duplicate.status_code == 409 and "already has a run" in duplicate.text
                    assert (await device.post(f"/api/v1/roles/{agent.id}/status", json={"status":"off"})).status_code == 200
            else:
                assert (await device.post(f"/api/v1/roles/{agent.id}/status", json={"status":"on","confirmed":True})).status_code == 403
            assert (await device.get("/api/v1/roles/999999999999999999999999")).status_code == 422
            presets = (await device.get("/api/v1/roles/presets")).json()
            assert set(presets) == {"Inbox","Calendar","Research","Builder"}
            assert all("status" not in p and "connected_apps" not in p for p in presets.values())
            async with factory() as db:
                if scope != "manage":
                    await agent_roles.save(db, owner, agent.id, data)
            response = await device.post(f"/api/v1/roles/{agent.id}/items", json={"title":"../../PRIVATE_MARKER; SELECT * FROM agent"})
            assert response.status_code == 201
            async with factory() as db:
                item = await db.get(WorkItem, response.json()["id"])
                assert (await db.get(WorkColumn, item.column_id)).key == "backlog"
                assert item.agent_id == agent.id
            assert (await device.post(f"/api/v1/roles/{agent.id}/items", json={"title":"x"*201})).status_code == 422
    finally:
        async with factory() as db:
            await agent_roles.remove(db, owner, agent.id)
            await db.execute(delete(WorkItemEvent).where(WorkItemEvent.owner_id == owner))
            await db.execute(delete(WorkItem).where(WorkItem.owner_id == owner))
            from sqlalchemy import select
            await db.execute(delete(WorkColumn).where(WorkColumn.board_id.in_(select(WorkBoard.id).where(WorkBoard.owner_id == owner))))
            await db.execute(delete(WorkBoard).where(WorkBoard.owner_id == owner))
            await db.execute(delete(Agent).where(Agent.id.in_((agent.id, other.id))))
            await db.commit()
