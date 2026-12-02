"""How Claude and Codex are given the handed-tab tools (docs/EXTENSION.md): only while a tab is
handed to the turn's bot, and never in a way that lets the engine's own approval setting decide."""
import json
from pathlib import Path

import pytest

from app.services import agent_store, browser_tab
from app.services.local_claude_runner import build_args, mcp_config
from tests.services.test_codex_adapter import FakeCodex, codex, crt  # noqa: F401
from tests.services.thread_harness import cleanup, finished, owner, sessions  # noqa: F401


@pytest.fixture(autouse=True)
def clean_registry():
    browser_tab.registry.clear()
    yield
    browser_tab.registry.clear()


async def test_codex_mounts_the_tab_server_only_while_a_tab_is_handed_to_that_bot(crt, sessions, owner, codex):
    async with sessions() as db:
        agent = await agent_store.create_agent(db, owner_id=owner, name="Shopper", provider="codex", memory_enabled=False,
                                               recall_enabled=False, approval_mode="approve_for_me")
        other = await agent_store.create_agent(db, owner_id=owner, name="Other", provider="codex", memory_enabled=False,
                                               recall_enabled=False)
    thread = await crt.create_thread(provider="codex", agent_id=agent.id)
    await crt.send_turn(thread.id, "hi")
    await finished(sessions, thread.id)
    first = codex.received("thread/start")[0]["params"]
    assert browser_tab.SERVER not in (first.get("config") or {}).get("mcp_servers", {})

    handoff = browser_tab.registry.register(owner_id=owner, session_id=1, agent_id=agent.id, agent_name="Shopper",
                                            tab_id=3, title="Shop", origin="https://shop.example")
    await crt.send_turn(thread.id, "use the tab")
    await finished(sessions, thread.id, count=2)
    params = codex.received("thread/resume")[0]["params"]
    server = params["config"]["mcp_servers"][browser_tab.SERVER]
    assert server["args"][-1] == "--handed-tab" and "--mailbox" in server["args"]
    assert server["enabled_tools"] == list(browser_tab.TOOL_NAMES)
    # Codex is told not to ask: the backend mailbox asks the person itself, for every click and keystroke,
    # whatever mode this engine runs in (here: its own reviewer, "approve for me").
    assert server["default_tools_approval_mode"] == "approve"
    assert browser_tab.TOOL_NOTE in params["developerInstructions"]

    stranger = await crt.create_thread(provider="codex", agent_id=other.id)
    await crt.send_turn(stranger.id, "hi")
    await finished(sessions, stranger.id)
    started = codex.received("thread/start")[-1]["params"]
    assert browser_tab.SERVER not in (started.get("config") or {}).get("mcp_servers", {})

    browser_tab.registry.end(handoff.id, "taken_back")
    await crt.send_turn(thread.id, "again")
    await finished(sessions, thread.id, count=3)
    after = codex.received("thread/resume")[-1]["params"]
    assert browser_tab.SERVER not in (after.get("config") or {}).get("mcp_servers", {})
    assert browser_tab.TOOL_NOTE not in after.get("developerInstructions", "")


def test_the_shim_lists_exactly_the_six_tab_tools():
    from app import composio_mcp_server
    from app.services.browser_tab import definitions
    server = composio_mcp_server.Server("/nonexistent-mailbox", {})
    server.tools = definitions()
    server.names = {tool["name"] for tool in server.tools}
    listed = server.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/list"})["result"]["tools"]
    assert [tool["name"] for tool in listed] == ["tab_snapshot", "tab_read", "tab_click", "tab_fill", "tab_type", "tab_press"]
    for tool in listed:
        assert tool["inputSchema"]["additionalProperties"] is False
        assert tool["annotations"]["readOnlyHint"] == (tool["name"] in browser_tab.READS)
        assert not {"url", "selector", "script", "code", "expression"} & set(tool["inputSchema"]["properties"])
    # A tool outside the six is refused by the shim itself, before any request is written.
    assert "error" in server.call("tab_eval", {"code": "1"})
    assert "error" in server.call("tab_click", "not arguments")


def test_claude_is_given_the_tab_server_beside_its_other_servers():
    from types import SimpleNamespace
    launch = SimpleNamespace(command="python", args=["-m", "app.composio_mcp_server", "--mailbox", "/x", "--apps", "", "--handed-tab"], env={})
    args = build_args(Path("/fake/claude"), "session", tools=True, mcp_servers={browser_tab.SERVER: launch})
    config = json.loads(args[args.index("--mcp-config") + 1])
    assert list(config["mcpServers"]) == [browser_tab.SERVER]
    assert config == json.loads(mcp_config({browser_tab.SERVER: launch}))
    assert "--strict-mcp-config" in args
