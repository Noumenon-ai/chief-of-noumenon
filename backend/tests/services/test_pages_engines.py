"""How Claude and Codex are given the page tools (docs/PAGES.md): one MCP server per bot turn, and never
in a way that lets the engine's own approval setting decide a write."""
import hashlib
import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import delete, select

from app import pages_mcp_server
from app.core.config import settings
from app.db.models import Agent, Approval, Page
from app.services import agent_store, page_tools
from app.services.local_claude_runner import build_args, mcp_config
from tests.services.test_codex_adapter import FakeCodex, codex, crt  # noqa: F401
from tests.services.thread_harness import cleanup, cli, events_of, finished, owner, rt, sessions  # noqa: F401


@pytest.fixture(autouse=True)
async def clean_agents(sessions, owner):
    yield
    async with sessions() as db:
        await db.execute(delete(Agent).where(Agent.owner_id == owner))
        await db.commit()


async def test_codex_mounts_the_pages_server_for_a_bot_and_is_told_not_to_ask(crt, sessions, owner, codex):
    async with sessions() as db:
        agent = await agent_store.create_agent(db, owner_id=owner, name="Analyst", provider="codex", memory_enabled=False,
                                               recall_enabled=False, approval_mode="approve_for_me")
    thread = await crt.create_thread(provider="codex", agent_id=agent.id)
    await crt.send_turn(thread.id, "make a page")
    await finished(sessions, thread.id)
    params = codex.received("thread/start")[0]["params"]
    server = params["config"]["mcp_servers"][page_tools.SERVER]
    assert server["args"][:2] == ["-m", "app.pages_mcp_server"] and "--mailbox" in server["args"]
    assert server["enabled_tools"] == ["page_create", "page_update", "page_list", "page_read"]
    # Codex is told not to ask: the backend mailbox opens its own question for every call, whatever mode
    # this engine runs in (here: its own reviewer, "approve for me"), so no reviewer can answer for the person.
    assert server["default_tools_approval_mode"] == "approve"
    assert page_tools.TOOL_NOTE in params["developerInstructions"]

    plain = await crt.create_thread(provider="codex")
    await crt.send_turn(plain.id, "hi")
    await finished(sessions, plain.id)
    started = codex.received("thread/start")[-1]["params"]
    assert page_tools.SERVER not in (started.get("config") or {}).get("mcp_servers", {})
    assert page_tools.TOOL_NOTE not in (started.get("developerInstructions") or "")


def test_claude_is_given_the_pages_server_beside_its_other_servers():
    launch = SimpleNamespace(command="python", args=["-m", "app.pages_mcp_server", "--mailbox", "/x"], env={})
    args = build_args(Path("/fake/claude"), "session", tools=True, mcp_servers={page_tools.SERVER: launch})
    config = json.loads(args[args.index("--mcp-config") + 1])
    assert list(config["mcpServers"]) == [page_tools.SERVER]
    assert config == json.loads(mcp_config({page_tools.SERVER: launch}))
    assert "--strict-mcp-config" in args


async def test_claudes_own_permission_prompt_is_transport_only_for_a_page_call(rt, sessions, cli, owner, tmp_path, monkeypatch):
    """The CLI asks about every MCP call. For a page call the answer is transport: the question the person
    sees is opened by the mailbox (test_pages_bridge.py), so a page larger than a reviewable input can pass."""
    html = "<p>" + "x" * 60000 + "</p>"
    async with sessions() as db:
        agent = await agent_store.create_agent(db, owner_id=owner, name="Analyst", provider="claude", approval_mode="ask",
                                               workspace_path=str(tmp_path), memory_enabled=False, recall_enabled=False)
    thread = await rt.create_thread(provider="claude", agent_id=agent.id)
    cli.script({"type": "tool", "tool_name": "mcp__pages__page_create", "tool_input": {"title": "Big", "html": html}})
    await rt.send_turn(thread.id, "make a page")
    await finished(sessions, thread.id)
    reply = cli.log("reply")[0]["reply"]["response"]["response"]
    assert reply["behavior"] == "allow"
    # The fake CLI never reached the mailbox, so nothing was asked, approved or saved by this answer alone.
    async with sessions() as db:
        assert list(await db.scalars(select(Approval).where(Approval.thread_id == thread.id))) == []
        assert list(await db.scalars(select(Page).where(Page.owner_id == owner))) == []
    started = next(e.data for e in await events_of(sessions, thread.id) if e.type == "tool.started")
    digest = hashlib.sha256(html.encode()).hexdigest()
    assert started["input"] == {"title": "Big", "html": f"[{len(html)} bytes of HTML, sha256 {digest}]"}

    # A plain chat has no page tools: the same call is refused as too large, as any other tool's would be.
    monkeypatch.setattr(settings, "LOCAL_TOOLS_ENABLED", True)
    plain = await rt.create_thread(provider="claude")
    await rt.send_turn(plain.id, "make a page")
    await finished(sessions, plain.id)
    refused = cli.log("reply")[-1]["reply"]["response"]["response"]
    assert refused["behavior"] == "deny" and "too large" in refused["message"]


def test_the_shim_lists_exactly_the_four_page_tools_and_refuses_the_rest_itself(tmp_path):
    server = pages_mcp_server.Server(tmp_path / "missing-mailbox")
    listed = server.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/list"})["result"]["tools"]
    assert [tool["name"] for tool in listed] == ["page_create", "page_update", "page_list", "page_read"]
    for tool in listed:
        assert tool["inputSchema"]["additionalProperties"] is False
        assert tool["annotations"]["readOnlyHint"] == (tool["name"] in page_tools.READS)
        assert not {"agent_id", "owner_id", "url", "path", "public", "share"} & set(tool["inputSchema"]["properties"])
    # Refused before any request file is written.
    assert "error" in server.call("page_delete", {"page_id": 1})
    assert "error" in server.call("page_share", {"page_id": 1})
    assert "error" in server.call("page_create", "not arguments")
    assert server.call("page_create", {"title": "T", "html": "a" * (512 * 1024 + 1)})["code"] == "too_large"
    assert not (tmp_path / "missing-mailbox").exists()
    called = server.handle({"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "page_delete", "arguments": {}}})
    assert called["result"]["isError"] is True
    assert server.handle({"jsonrpc": "2.0", "id": 3, "method": "resources/list"})["error"]["code"] == -32601


@pytest.mark.parametrize("name, args, ok", [
    ("page_create", {"title": "T", "html": "<p>"}, True), ("page_create", {"title": "T"}, False),
    ("page_create", {"title": "T", "html": "<p>", "agent_id": 3}, False), ("page_create", {"title": 3, "html": "<p>"}, False),
    ("page_update", {"page_id": 1, "html": "<p>"}, True), ("page_update", {"page_id": 1, "html": "<p>", "title": "N"}, True),
    ("page_update", {"page_id": True, "html": "<p>"}, False), ("page_update", {"page_id": 0, "html": "<p>"}, False),
    ("page_update", {"page_id": 1.0, "html": "<p>"}, False), ("page_update", {"page_id": "1", "html": "<p>"}, False),
    ("page_list", {}, True), ("page_list", {"all": True}, False), ("page_read", {"page_id": 2, "offset": 0}, True),
    ("page_read", {"page_id": 2, "offset": -1}, False), ("page_read", {}, False), ("page_share", {"page_id": 1}, False),
    ("page_read", [1], False),
])
def test_arguments_are_checked_by_shape_before_anything_else(name, args, ok):
    assert (page_tools.validate(name, args) is None) == ok
