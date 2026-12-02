"""The handed browser tab on the real backend process (docs/EXTENSION.md): the real
auth middleware and CORS stack, the real Claude adapter driving the fake `claude`
CLI, the real MCP shim and mailbox, and the real approval gate. An HTTP client
sending what the Chrome extension sends plays the extension and its tab."""

import json
import sys
import threading
import time

import httpx
import pytest

from tests.e2e.backend import Backend, Owner, wait_for

pytestmark = pytest.mark.skipif(sys.platform == "win32", reason="POSIX fake engines")

EXTENSION_ORIGIN = "chrome-extension://" + "abcdefghijklmnop" * 2
SITE = "https://shop.example"
ELEMENTS = [
    {"ref": "aaaaaaaa", "mark": "0000000a", "role": "button", "name": "Buy now", "sensitive": False, "editable": False},
    {"ref": "bbbbbbbb", "mark": "0000000b", "role": "textbox", "name": "Search", "sensitive": False, "editable": True},
]


@pytest.fixture
def backend(tmp_path):
    b = Backend(tmp_path / "srv")
    b.start()
    yield b
    b.stop()


class Extension:
    """What the extension's service worker does, over the same HTTP routes."""

    def __init__(self, backend: Backend, token: str, handoff_id: str) -> None:
        self.http = httpx.Client(base_url=backend.url, timeout=30,
                                 headers={"Authorization": "Bearer " + token, "Origin": EXTENSION_ORIGIN})
        self.id = handoff_id
        self.commands: list[dict] = []
        self.live = True
        self.reason = None
        self.thread = threading.Thread(target=self.pump, daemon=True)
        self.thread.start()

    def pump(self) -> None:
        while self.live:
            answer = self.http.get(f"/api/v1/browser-tab/extension/handoffs/{self.id}/next", params={"wait": 1}).json()
            if not answer.get("live"):
                self.live, self.reason = False, answer.get("reason")
                return
            command = answer["command"]
            if command is None:
                continue
            self.commands.append(command)
            data = {"title": "Shop", "elements": ELEMENTS, "password_visible": False} if command["operation"] == "snapshot" else {}
            self.http.post(f"/api/v1/browser-tab/extension/handoffs/{self.id}/results",
                           json={"command_id": command["id"], "ok": True, "origin": SITE, "data": data})

    def close(self) -> None:
        self.live = False
        self.thread.join(timeout=10)
        self.http.close()


def turn(backend: Backend, owner: Owner, thread_id: int, name: str, arguments: dict) -> None:
    backend.script({"type": "tool", "tool_name": "mcp__handed_tab__" + name, "tool_input": arguments})
    response = owner.post(f"/api/v1/threads/{thread_id}/turns", json={"prompt_text": "use the tab"})
    assert response.status_code == 202, response.text


def idle(owner: Owner, thread_id: int) -> bool:
    return owner.get(f"/api/v1/threads/{thread_id}").json()["active_turn_id"] is None


def test_a_handed_tab_from_pairing_to_an_approved_click(backend):
    owner = Owner(backend)
    owner.setup()
    agent = owner.post("/api/v1/agents", json={"name": "Shopper", "provider": "claude", "approval_mode": "accept_edits"}).json()
    code = owner.post("/api/v1/auth/pairing-codes", json={"scope": "browser_tab", "label": "Chrome"}).json()["code"]

    with httpx.Client(base_url=backend.url, timeout=30, headers={"Origin": EXTENSION_ORIGIN}) as fresh:
        paired = fresh.post("/api/v1/auth/pair", json={"code": code, "label": "Chrome extension", "cookie": False})
        assert paired.status_code == 200, paired.text
        assert paired.json()["session"]["scopes"] == ["browser_tab"]
        token = paired.json()["token"]
        headers = {"Authorization": "Bearer " + token}
        # The credential is the hand-off and nothing else, on the real server.
        for path in ("/api/v1/agents", "/api/v1/threads", "/api/v1/auth/devices", "/api/v1/settings", "/api/v1/auth/session"):
            assert fresh.get(path, headers=headers).status_code == 403, path
        bots = fresh.get("/api/v1/browser-tab/extension/bots", headers=headers).json()["bots"]
        assert {"id": agent["id"], "name": "Shopper"} in bots
        created = fresh.post("/api/v1/browser-tab/extension/handoffs", headers=headers,
                             json={"agent_id": agent["id"], "tab_id": 12, "title": "Shop", "origin": SITE})
        assert created.status_code == 201, created.text
        handoff_id = created.json()["handoff"]["id"]

    extension = Extension(backend, token, handoff_id)
    try:
        live = owner.get("/api/v1/browser-tab/handoffs").json()["live"]
        assert [(h["agent_id"], h["title"], h["origin"]) for h in live] == [(agent["id"], "Shop", SITE)]
        thread = owner.post("/api/v1/threads", json={"agent_id": agent["id"]}).json()

        # Reading needs no card.
        turn(backend, owner, thread["id"], "tab_snapshot", {})
        wait_for(lambda: idle(owner, thread["id"]), what="the snapshot turn")
        snapshot = json.loads(backend.cli_log("mcp_result")[-1]["content"])
        assert '[aaaaaaaa] button "Buy now"' in snapshot["untrusted_page_data"]
        assert owner.get(f"/api/v1/threads/{thread['id']}/approvals", params={"status": "pending"}).json() == []
        # The engine's own permission prompt was answered as transport only.
        assert backend.cli_log("reply")[-1]["reply"]["response"]["response"]["behavior"] == "allow"

        # A click waits for the person, even though this bot accepts edits.
        turn(backend, owner, thread["id"], "tab_click", {"ref": "aaaaaaaa"})
        approval = wait_for(lambda: (owner.get(f"/api/v1/threads/{thread['id']}/approvals", params={"status": "pending"}).json() or [None])[0],
                            what="the click's approval")
        assert approval["tool"] == "mcp__handed_tab__tab_click"
        assert approval["summary"] == 'Click button "Buy now" on shop.example'
        assert approval["input"] == {"site": SITE, "element": 'button "Buy now"'}
        time.sleep(1.0)
        assert [c["operation"] for c in extension.commands] == ["snapshot"]
        answered = owner.post(f"/api/v1/threads/{thread['id']}/approvals/{approval['id']}", json={"decision": "allow", "remember": True})
        assert answered.status_code == 200, answered.text
        wait_for(lambda: idle(owner, thread["id"]), what="the click turn")
        assert [c["operation"] for c in extension.commands] == ["snapshot", "click"]
        assert extension.commands[1]["arguments"] == {"ref": "aaaaaaaa", "mark": "0000000a"}
        assert json.loads(backend.cli_log("mcp_result")[-1]["content"])["result"].startswith("Done.")
        assert owner.get("/api/v1/approval-rules").json() == []

        # The same click again asks again (the ref is void after an action, so look first).
        turn(backend, owner, thread["id"], "tab_snapshot", {})
        wait_for(lambda: idle(owner, thread["id"]), what="the second snapshot")
        turn(backend, owner, thread["id"], "tab_click", {"ref": "aaaaaaaa"})
        again = wait_for(lambda: (owner.get(f"/api/v1/threads/{thread['id']}/approvals", params={"status": "pending"}).json() or [None])[0],
                         what="the second click's approval")
        assert again["id"] != approval["id"]
        assert owner.post(f"/api/v1/threads/{thread['id']}/approvals/{again['id']}", json={"decision": "deny"}).status_code == 200
        wait_for(lambda: idle(owner, thread["id"]), what="the denied turn")
        assert [c["operation"] for c in extension.commands] == ["snapshot", "click", "snapshot"]

        # Take it back from Chief: the extension is told, and the next turn has no tab tools at all.
        taken = owner.post(f"/api/v1/browser-tab/handoffs/{handoff_id}/end")
        assert taken.status_code == 200 and taken.json()["reason"] == "taken_back"
        wait_for(lambda: not extension.live, what="the extension to hear the hand-off ended")
        assert extension.reason == "taken_back"
        (backend.plan.parent / "mcp.json").unlink()
        turn(backend, owner, thread["id"], "tab_snapshot", {})
        wait_for(lambda: idle(owner, thread["id"]), what="the turn without a tab")
        assert not (backend.plan.parent / "mcp.json").exists() or \
            "handed_tab" not in json.loads((backend.plan.parent / "mcp.json").read_text())["mcpServers"]
        assert [c["operation"] for c in extension.commands] == ["snapshot", "click", "snapshot"]
        listing = owner.get("/api/v1/browser-tab/handoffs").json()
        assert listing["live"] == [] and listing["recent"][0]["reason"] == "taken_back"
    finally:
        extension.close()
        owner.close()
