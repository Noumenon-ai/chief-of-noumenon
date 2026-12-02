"""How Claude and Codex are given the script routine tools (docs/SCRIPT_ROUTINES.md): one MCP server per bot
turn, only where a script could run, and never in a way that lets an engine's own approval setting matter."""
import hashlib
import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import delete, select

from app import script_routines_mcp_server
from app.db.models import Agent, Approval, ScriptRoutine
from app.services import agent_store, script_routine_tools
from app.services import script_routines_bridge as bridge
from app.services.local_claude_runner import build_args, mcp_config
from tests.services.test_codex_adapter import FakeCodex, codex, crt  # noqa: F401
from tests.services.thread_harness import cleanup, cli, events_of, finished, owner, rt, sessions  # noqa: F401

NAMES = ["script_routine_propose", "script_routine_list", "script_routine_read"]


@pytest.fixture(autouse=True)
async def clean_agents(sessions, owner):
    yield
    async with sessions() as db:
        await db.execute(delete(Agent).where(Agent.owner_id == owner))
        await db.commit()


@pytest.fixture
def a_place(monkeypatch):
    async def on(runtime, run, adapter):
        return run.agent_id is not None
    monkeypatch.setattr(bridge, "available", on)


async def test_codex_mounts_the_scripts_server_for_a_bot_and_is_told_not_to_ask(crt, sessions, owner, codex, a_place):
    async with sessions() as db:
        agent = await agent_store.create_agent(db, owner_id=owner, name="Analyst", provider="codex", memory_enabled=False,
                                               recall_enabled=False, approval_mode="approve_for_me")
    thread = await crt.create_thread(provider="codex", agent_id=agent.id)
    await crt.send_turn(thread.id, "set up a routine")
    await finished(sessions, thread.id)
    params = codex.received("thread/start")[0]["params"]
    server = params["config"]["mcp_servers"][script_routine_tools.SERVER]
    assert server["args"][:2] == ["-m", "app.script_routines_mcp_server"] and "--mailbox" in server["args"]
    assert server["enabled_tools"] == NAMES
    # Codex's own reviewer has nothing to decide: a call only stores a proposal, and only the owner approves a script.
    assert server["default_tools_approval_mode"] == "approve"
    assert script_routine_tools.TOOL_NOTE in params["developerInstructions"]

    plain = await crt.create_thread(provider="codex")
    await crt.send_turn(plain.id, "hi")
    await finished(sessions, plain.id)
    started = codex.received("thread/start")[-1]["params"]
    assert script_routine_tools.SERVER not in (started.get("config") or {}).get("mcp_servers", {})
    assert script_routine_tools.TOOL_NOTE not in (started.get("developerInstructions") or "")


async def test_without_an_isolated_place_no_engine_gets_the_tools_or_the_note(crt, sessions, owner, codex):
    """The default in the tests, as on a computer without the Linux sandbox: nothing is mounted and nothing is said."""
    async with sessions() as db:
        agent = await agent_store.create_agent(db, owner_id=owner, name="Analyst", provider="codex", memory_enabled=False, recall_enabled=False)
    thread = await crt.create_thread(provider="codex", agent_id=agent.id)
    await crt.send_turn(thread.id, "hi")
    await finished(sessions, thread.id)
    params = codex.received("thread/start")[0]["params"]
    assert script_routine_tools.SERVER not in params["config"]["mcp_servers"]
    assert script_routine_tools.TOOL_NOTE not in params["developerInstructions"]


def test_claude_is_given_the_scripts_server_beside_its_other_servers():
    launch = SimpleNamespace(command="python", args=["-m", "app.script_routines_mcp_server", "--mailbox", "/x"], env={})
    args = build_args(Path("/fake/claude"), "session", tools=True, mcp_servers={script_routine_tools.SERVER: launch})
    config = json.loads(args[args.index("--mcp-config") + 1])
    assert list(config["mcpServers"]) == [script_routine_tools.SERVER]
    assert config == json.loads(mcp_config({script_routine_tools.SERVER: launch}))
    assert "--strict-mcp-config" in args


async def test_claudes_own_permission_prompt_is_transport_only_for_a_script_call(rt, sessions, cli, owner, tmp_path, a_place):
    """The CLI asks about every MCP call. For a script call its answer is transport: nothing is stored by it, and a
    script longer than a reviewable tool input can still reach the mailbox, where the owner's card shows all of it."""
    script = "print('x')\n" * 6000
    async with sessions() as db:
        agent = await agent_store.create_agent(db, owner_id=owner, name="Analyst", provider="claude", approval_mode="ask",
                                               workspace_path=str(tmp_path), memory_enabled=False, recall_enabled=False)
    thread = await rt.create_thread(provider="claude", agent_id=agent.id)
    call = {"name": "Big", "schedule": {"kind": "manual"}, "script": script, "explanation": "Prints."}
    cli.script({"type": "tool", "tool_name": "mcp__scripts__script_routine_propose", "tool_input": call})
    await rt.send_turn(thread.id, "set up a routine")
    await finished(sessions, thread.id)
    reply = cli.log("reply")[0]["reply"]["response"]["response"]
    assert reply["behavior"] == "allow"
    # The fake CLI never reached the mailbox: this answer alone proposed, approved and stored nothing.
    async with sessions() as db:
        assert list(await db.scalars(select(Approval).where(Approval.thread_id == thread.id))) == []
        assert list(await db.scalars(select(ScriptRoutine).where(ScriptRoutine.owner_id == owner))) == []
    started = next(e.data for e in await events_of(sessions, thread.id) if e.type == "tool.started")
    digest = hashlib.sha256(script.encode()).hexdigest()
    assert started["input"]["script"] == f"[{len(script)} bytes of Python, sha256 {digest}]"


def test_the_shim_lists_exactly_the_three_tools_and_refuses_the_rest_itself(tmp_path):
    server = script_routines_mcp_server.Server(tmp_path / "missing-mailbox")
    listed = server.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/list"})["result"]["tools"]
    assert [tool["name"] for tool in listed] == NAMES
    for tool in listed:
        assert tool["inputSchema"]["additionalProperties"] is False
        assert tool["annotations"]["readOnlyHint"] == (tool["name"] in script_routine_tools.READS)
    # Refused before any request file is written: there is no tool to approve, run, edit, switch or delete.
    for name in ("script_routine_approve", "script_routine_run", "script_routine_enable", "script_routine_edit", "script_routine_delete"):
        assert "error" in server.call(name, {"routine_id": 1})
    assert "error" in server.call("script_routine_propose", "not arguments")
    assert server.call("script_routine_propose", {"name": "T", "script": "a" * (64 * 1024 + 1)})["code"] == "too_large"
    assert not (tmp_path / "missing-mailbox").exists()
    called = server.handle({"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "script_routine_run", "arguments": {}}})
    assert called["result"]["isError"] is True
    assert server.handle({"jsonrpc": "2.0", "id": 3, "method": "resources/list"})["error"]["code"] == -32601


GOOD = {"name": "N", "schedule": {"kind": "manual"}, "script": "print(1)", "explanation": "E"}


@pytest.mark.parametrize("name, args, ok", [
    ("script_routine_propose", GOOD, True), ("script_routine_propose", {**GOOD, "needs_network": True, "timeout_seconds": 300}, True),
    ("script_routine_propose", {**GOOD, "needs_network": "true"}, False), ("script_routine_propose", {**GOOD, "timeout_seconds": 301}, False),
    ("script_routine_propose", {**GOOD, "timeout_seconds": 0}, False), ("script_routine_propose", {**GOOD, "timeout_seconds": 60.0}, False),
    ("script_routine_propose", {**GOOD, "agent_id": 3}, False), ("script_routine_propose", {**GOOD, "approved": True}, False),
    ("script_routine_propose", {**GOOD, "schedule": "daily"}, False), ("script_routine_propose", {**GOOD, "script": 7}, False),
    ("script_routine_propose", {key: GOOD[key] for key in ("name", "schedule", "script")}, False),
    ("script_routine_list", {}, True), ("script_routine_list", {"all": True}, False),
    ("script_routine_read", {"routine_id": 2}, True), ("script_routine_read", {"routine_id": True}, False),
    ("script_routine_read", {"routine_id": 0}, False), ("script_routine_read", {"routine_id": "1"}, False),
    ("script_routine_read", {}, False), ("script_routine_run", {"routine_id": 1}, False), ("script_routine_read", [1], False),
])
def test_arguments_are_checked_by_shape_before_anything_else(name, args, ok):
    assert (script_routine_tools.validate(name, args) is None) == ok
