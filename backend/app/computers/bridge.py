"""Turn mailbox: Docker, screen state and one-use permits stay in the backend.

The child only sees tool schemas and a mailbox. A forged mailbox request cannot
authorize itself: a delivered, unspent approval for the exact input is required.
"""
import asyncio
from datetime import timedelta
from pathlib import Path
import sys
from types import SimpleNamespace

from sqlalchemy import select, update

from app.computers import grants, mcp_server, policy
from app.db.models import Approval, Turn
from app.db.transactions import begin_write
from app.services.connector_bridge import ConnectorBridge
from app.services.thread_store import utcnow


class ComputerBridge(ConnectorBridge):
    # Allow JSON escaping of the gate's 50,000 reviewable Unicode characters.
    max_request_bytes = 1_000_000

    def __init__(self, runtime, run, binding):
        super().__init__(runtime, run, {})
        self.binding = binding
        args = binding.launch.args
        def option(name, default=None):
            return args[args.index(name) + 1] if name in args else default
        self.local = None
        self.egress = None
        self._local_permit = None
        if binding.provider == "local-browser":
            from app.computers.local_browser import LocalBrowser
            from app.computers.local_browser_server import LocalServer
            from app.computers import local_browser_guard as guard, local_browser_egress, screen
            caps = guard.limits(hosted=False)
            state, profiles = Path(option("--state")), Path(option("--profiles"))
            self.local = LocalBrowser(profiles, option("--agent"), registry=profiles / ".running", state_dir=state,
                                      max_browsers=caps.browsers, idle_seconds=caps.idle_seconds or 1800,
                                      held=lambda folder: screen.held(folder) or screen.watched(folder))
            self.server = LocalServer(binding.grants_dir, state, self.local, max_tabs=caps.tabs,
                                      url_check=local_browser_egress.check_url)
        else:
            self.server = mcp_server.Server(
                binding.name, option("--user"), binding.grants_dir,
                Path(option("--state")), option("--docker"), binding.kind,
                option("--turn-id", ""), int(option("--max-screen-actions", "300")),
                binding.browser_enabled,
            )
        self.lock = asyncio.Lock()

    @property
    def launch(self):
        return SimpleNamespace(command=sys.executable, args=[
            *(["--computer-mailbox"] if getattr(sys, "frozen", False) else ["-m", "app.computers.mailbox"]), "--mailbox", str(self.folder),
            "--kind", self.binding.kind,
            *(["--browser"] if self.binding.browser_enabled else []),
        ], env={"PYTHONPATH": str(Path(__file__).resolve().parents[2]),
                "PYTHONDONTWRITEBYTECODE": "1"})

    async def list_tools_now(self):
        return self.server.handle({"id": 1, "method": "tools/list"})["result"]["tools"] + ([mcp_server.HANDOFF_TOOL] if self.binding.kind == "desktop" else [])

    async def consume_approval(self, name, args):
        async with self.runtime.session() as db:
            await begin_write(db)
            turn = await db.get(Turn, self.run.turn_id)
            if (turn is None or turn.status != "running" or turn.owner_token != self.run.owner_token
                    or self.run.ctx.aborted):
                await db.rollback()
                return False
            rows = await db.scalars(select(Approval).where(
                Approval.turn_id == turn.id, Approval.tool == policy.COMPUTER_TOOL_PREFIX + name,
                Approval.status == "allowed", Approval.delivered_at.is_not(None),
                Approval.consumed_at.is_(None), Approval.decided_at >= utcnow() - timedelta(minutes=15),
            ).order_by(Approval.created_at))
            for row in rows:
                stored = row.input
                if self.local is not None and row.kind == "browser_site":
                    stored = {k: v for k, v in stored.items() if k != "_browser_origin"}
                if grants.canonical(stored) != grants.canonical(args):
                    continue
                # Both credentials are backend-only; failure spends neither a
                # different input nor a different turn's approval.
                permit = grants.consume_metadata(self.binding.grants_dir, name, args)
                if permit is None:
                    break
                if self.local is not None:
                    from app.computers.local_browser_approval import INPUTS
                    if name in INPUTS and permit.get("origin") != row.input.get("_browser_origin"):
                        break
                    self._local_permit = permit
                result = await db.execute(update(Approval).where(
                    Approval.id == row.id, Approval.consumed_at.is_(None),
                ).values(consumed_at=utcnow()))
                await db.commit()
                return result.rowcount == 1
            await db.rollback()
            return False

    async def execute(self, name, args):
        async with self.lock:
            if self.run.ctx.draft_only or self.run.ctx.media_review_only:
                return mcp_server._text(mcp_server.NOT_APPROVED, error=True)
            if self.local is None and policy.automatic(policy.COMPUTER_TOOL_PREFIX + name, self.run.ctx.approval_mode) == ("denied", "plan_mode"):
                return mcp_server._text("Plan mode is read only. Nothing was run.", error=True)
            if not await self.consume_approval(name, args):
                return mcp_server._text(mcp_server.NOT_APPROVED, error=True)
            if name == "request_handoff":
                self.server.screen.needs_observation = True
                return mcp_server._text("The person finished the hand-off. Take a fresh observation before acting. No takeover input is returned.")
            if getattr(self.run, "handoff_waiting", False):
                return mcp_server._text("Waiting for the person to finish the hand-off. Nothing was run.", error=True)
            # The permit was atomically spent above. Only this private backend
            # method bypasses the standalone server's filesystem permit check.
            if self.local is not None:
                from app.computers.local_browser_server import _ThreadedGate
                from app.computers.local_browser_approval import INPUTS
                if self.run.ctx.approval_mode == "plan" and name in INPUTS:
                    return mcp_server._text("Plan mode is read only.", error=True)
                if self.egress is None:
                    self.egress = _ThreadedGate()
                    self.local.proxy_server = await asyncio.to_thread(self.egress.start)
                call = asyncio.create_task(asyncio.to_thread(self.server.call, name, args, _permit=self._local_permit))
                try:
                    return await asyncio.shield(call)
                except asyncio.CancelledError:
                    # A cancelled to_thread await does not stop its thread. Keep
                    # cleanup behind the request so it cannot recreate a cleared profile.
                    await call
                    raise
            return await asyncio.to_thread(self.server.call, name, args, _approved=True)

    async def close(self):
        await super().close()
        if self.local is not None:
            await asyncio.to_thread(self.local.release)
        if self.egress is not None:
            await asyncio.to_thread(self.egress.stop)
            self.egress = None
