"""One turn's mailbox for the handed browser tab (docs/EXTENSION.md).

The engine's MCP shim (composio_mcp_server.py --handed-tab) holds no credential
and cannot reach the browser: each call is a request file in the turn's private
folder. This side decides. For every call it opens its own question at the
approval gate and runs the call only for the answer to that question:

  - tab_snapshot and tab_read are allowed at once and logged;
  - tab_click, tab_fill, tab_type and tab_press each wait for the person. The
    card says the site, the element and the text in plain words. One answer
    covers one action: the approval row is spent before the action is sent, and
    the next action asks again. Plan mode refuses them. A saved command rule, a
    turn's screen permission, "accept edits", an engine's own reviewer and a
    routine's uninterrupted access never answer for the person here
    (tool_policy.py, thread_runtime.ThreadApprovalGate.open).

Whatever the engine was told by its own permission prompt is transport only:
a forged or pre-approved request still stops at this gate.
"""
import asyncio
from uuid import uuid4

from sqlalchemy import update

from app.db.models import Approval, Turn
from app.db.transactions import begin_write
from app.services import browser_tab
from app.services.composio_bridge import ComposioBridge
from app.services.connector_bridge import ConnectorBridge
from app.services.thread_store import utcnow

# Inputs one turn may make in a handed tab, however many the person would approve.
MAX_INPUTS_PER_TURN = 60
NOT_APPROVED = "The person did not approve this action, so nothing was done in the tab."
PLAN_REFUSAL = "Plan mode is read only. Nothing was done in the tab."


def available(runtime, run, adapter) -> bool:
    """Whether this turn gets the tab tools: only the bot the tab was handed to, only while
    the hand-off is live, and only on an engine that mounts the mailbox."""
    if run.agent_id is None or getattr(adapter, "key", None) not in ("claude", "codex"):
        return False
    if getattr(run.ctx, "draft_only", False) or getattr(run.ctx, "media_review_only", False):
        return False
    return browser_tab.registry.live_for_agent(runtime.owner_id, run.agent_id) is not None


class BrowserTabBridge(ConnectorBridge):
    max_request_bytes = 64_000

    def __init__(self, runtime, run, registry: browser_tab.Registry | None = None):
        super().__init__(runtime, run, {})
        self.registry = registry or browser_tab.registry
        self.lock = asyncio.Lock()
        self.inputs = 0

    @property
    def launch(self):
        launch = ComposioBridge.launch.fget(self)
        launch.args = [*launch.args, "--handed-tab"]
        return launch

    def handoff(self) -> browser_tab.Handoff | None:
        return self.registry.live_for_agent(self.runtime.owner_id, self.run.agent_id)

    async def list_tools_now(self):
        return browser_tab.definitions() if self.handoff() is not None else []

    async def consume(self, approval_id: str, tool: str) -> bool:
        """Spend the one approval this call opened. False if it was already spent or the turn is over."""
        run = self.run
        async with self.runtime.session() as db:
            await begin_write(db)
            turn = await db.get(Turn, run.turn_id)
            if turn is None or turn.status != "running" or turn.owner_token != run.owner_token or run.ctx.aborted:
                await db.rollback()
                return False
            result = await db.execute(update(Approval).where(
                Approval.id == approval_id, Approval.turn_id == turn.id, Approval.tool == tool,
                Approval.status == "allowed", Approval.delivered_at.is_not(None), Approval.consumed_at.is_(None),
            ).values(consumed_at=utcnow()))
            await db.commit()
            return result.rowcount == 1

    async def execute(self, name, args):
        run = self.run
        if run.ctx.aborted or getattr(run.ctx, "draft_only", False) or getattr(run.ctx, "media_review_only", False):
            return {"error": "This turn cannot use the handed tab."}
        problem = browser_tab.validate(name, args)
        if problem:
            return {"error": problem}
        # One call at a time: a card describes the page as the latest snapshot saw it.
        async with self.lock:
            handoff = self.handoff()
            if handoff is None:
                return {"error": browser_tab.NO_TAB}
            tool = browser_tab.PREFIX + name
            reading = name in browser_tab.READS
            plan = run.ctx.approval_mode == "plan"
            element = None
            if reading:
                summary = f"Read the handed tab on {browser_tab.site_name(handoff.origin)}"
                details = {"site": handoff.origin}
            else:
                if self.inputs >= MAX_INPUTS_PER_TURN:
                    return {"error": "This turn reached its limit of actions in the handed tab."}
                try:
                    summary, details = browser_tab.describe(handoff, name, args)
                    element = handoff.elements[args["ref"]]
                except browser_tab.TabError as exc:
                    if not plan:
                        return {"error": str(exc), "code": exc.code}
                    # Plan mode refuses below, on the record, whatever the page looks like.
                    summary, details = f"Act in the handed tab on {browser_tab.site_name(handoff.origin)}", {"site": handoff.origin}
            handle = await run.gate.open(request_id=uuid4().hex, tool=tool, input=details, summary=summary,
                                         kind="tab_read" if reading else "tab_input")
            if handle is None:
                return {"error": "This turn stopped before the tab was used."}
            handle.tool = tool
            release = run.ctx.hold_clock() if run.ctx.hold_clock else lambda: None
            try:
                decision = await run.gate.decide(handle)
            except BaseException:
                await run.gate.cancel(handle.request_id)
                raise
            finally:
                release()
            if decision.kind != "allow":
                return {"error": PLAN_REFUSAL if plan and not reading else decision.message or NOT_APPROVED}
            if (plan and not reading) or (not reading and element is None):
                return {"error": PLAN_REFUSAL}
            if not await self.consume(handle.approval_id, tool):
                return {"error": "This call has no matching unused approval."}
            # The person may have taken the tab back, or handed over another, while the card waited.
            if self.handoff() is not handoff:
                return {"error": browser_tab.ended_message(handoff.ended_reason)}
            arguments = {}
            if reading:
                if name == "tab_read":
                    arguments["offset"] = args.get("offset", 0)
            else:
                if handoff.elements.get(args["ref"]) is not element:
                    return {"error": browser_tab.STALE_REFUSAL, "code": "stale"}
                self.inputs += 1
                arguments = {"ref": args["ref"], "mark": element.mark,
                             **{key: args[key] for key in ("text", "key") if key in args}}
            result = await self.registry.call(handoff, browser_tab.OPERATIONS[name], arguments)
            return present(handoff, name, result)


def present(handoff: browser_tab.Handoff, name: str, result: dict) -> dict:
    """What the bot is told. Page text is marked as untrusted data; notices are fixed words."""
    if not result.get("ok"):
        return {"error": result.get("error") or "The tab could not do that.",
                **({"outcome": "unknown"} if result.get("unknown") else {})}
    if name not in browser_tab.READS:
        return {"result": result["text"], "site": handoff.origin}
    notices = []
    if result.get("challenge"):
        notices.append(browser_tab.CHALLENGE_NOTICE)
    if result.get("password_visible"):
        notices.append("TAB NOTICE: " + browser_tab.PASSWORD_REFUSAL)
    body = result["text"] or ("(no interactive elements found)" if name == "tab_snapshot" else "(no visible text)")
    return {
        "untrusted_page_data": "\n".join([*notices, browser_tab.UNTRUSTED_HEADER, body]),
        "site": handoff.origin, "title": handoff.title, "truncated": bool(result.get("truncated")),
        **({"offset": result["offset"], "total": result["total"]} if name == "tab_read" else {}),
        "note": browser_tab.UNTRUSTED_NOTE,
    }
