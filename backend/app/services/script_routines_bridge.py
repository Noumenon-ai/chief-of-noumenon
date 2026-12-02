"""One turn's mailbox for the script routine tools (docs/SCRIPT_ROUTINES.md).

The engine's MCP shim (app/script_routines_mcp_server.py) holds no credential and cannot reach the
database: each call is a request file in the turn's private folder. This side decides.

  - script_routine_list and script_routine_read are allowed at once and logged;
  - script_routine_propose stores a proposal for the owner to read, and nothing else. It is refused in
    Plan mode. It never runs the script and never approves it.

There is deliberately no path from this file, or from the approval gate, to an approved script. The
gate's answer here only lets the proposal be stored. Approving is a separate act of the owner on the
proposal's own card, through routes that need the owner's signed-in admin session
(routers/script_routines.py): no approval mode, saved rule, turn grant, routine grant or "approve for
me" reaches them, because they are not gate decisions at all.

The bot is always the bot of the running turn (`run.agent_id`): no argument can name another bot, and
another bot's script routine answers as not found. Name, explanation and script are untrusted data.
"""
import asyncio
import json
import os
import re
import shutil
import stat
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from sqlalchemy import update

from app.core import script_sandbox
from app.core.config import settings
from app.core.logging import get_logger
from app.db.models import Approval, Turn
from app.db.transactions import begin_write
from app.services import script_routine_tools as tools
from app.services import script_routines
from app.services.thread_store import utcnow

logger = get_logger(__name__)

# One request file: 64 KB of script (JSON-escaped by the shim) and its envelope.
MAX_REQUEST_BYTES = 600_000
PLAN_REFUSAL = "Plan mode is read only. Nothing was proposed."
NOT_ALLOWED = "This call was not allowed, so nothing was proposed."
PROPOSED = ("Proposed. Nothing runs yet: the person sees a card with the whole script and decides. "
            "Do not ask them to approve in chat; the card is the only place it can be approved.")


async def available(runtime, run, adapter) -> bool:
    """Whether this turn gets the tools: a bot's turn on an engine that mounts the mailbox, on a computer
    where an approved script could actually run. Elsewhere the tools and their note are left out."""
    if run.agent_id is None or getattr(adapter, "key", None) not in ("claude", "codex"):
        return False
    if getattr(run.ctx, "draft_only", False) or getattr(run.ctx, "media_review_only", False):
        return False
    if not settings.TURN_SANDBOX_ENABLED:
        return False
    try:
        return bool((await script_sandbox.availability())["available"])
    except Exception:  # noqa: BLE001
        return False


class ScriptRoutinesBridge:
    def __init__(self, runtime, run):
        self.runtime, self.run = runtime, run
        # A fresh private folder outside all agent workspaces. Not backed up.
        self.folder = Path(tempfile.mkdtemp(prefix=f"open-dots-scripts-{run.turn_id}-"))
        self.task: asyncio.Task | None = None
        self.calls: set[asyncio.Task] = set()
        self.lock = asyncio.Lock()

    @property
    def launch(self):
        if getattr(sys, "frozen", False):
            return SimpleNamespace(command=sys.executable, args=["--scripts-mcp", "--mailbox", str(self.folder)], env={})
        root = str(Path(__file__).resolve().parents[2])
        return SimpleNamespace(command=sys.executable, args=["-m", "app.script_routines_mcp_server", "--mailbox", str(self.folder)],
                               env={"PYTHONPATH": root})

    def start(self) -> None:
        self.task = asyncio.create_task(self.poll())

    async def close(self) -> None:
        if self.task:
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
        for task in self.calls:
            task.cancel()
        await asyncio.gather(*self.calls, return_exceptions=True)
        shutil.rmtree(self.folder, ignore_errors=True)

    async def poll(self) -> None:
        while not self.run.ctx.aborted:
            for path in self.folder.glob("req-*.json"):
                if not re.fullmatch(r"req-[0-9a-f]{32}\.json", path.name):
                    continue
                claimed = path.with_suffix(".working")
                try:
                    path.rename(claimed)
                except FileNotFoundError:
                    continue
                task = asyncio.create_task(self.handle(claimed))
                self.calls.add(task)
                task.add_done_callback(self.calls.discard)
            await asyncio.sleep(0.05)

    def _load(self, path: Path):
        """The request as JSON, or None when it is not a regular file of an acceptable size."""
        descriptor = os.open(path, os.O_RDONLY | os.O_NONBLOCK | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0))
        with os.fdopen(descriptor, "rb") as source:
            info = os.fstat(source.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_REQUEST_BYTES:
                return None
            raw = source.read(MAX_REQUEST_BYTES + 1)
        return None if len(raw) > MAX_REQUEST_BYTES else json.loads(raw.decode("utf-8"))

    async def handle(self, path: Path) -> None:
        request_id = path.name.removeprefix("req-").removesuffix(".working")
        try:
            request = await asyncio.to_thread(self._load, path)
            if request is None:
                result = {"error": "The request is too large.", "code": "too_large"}
            elif not isinstance(request, dict) or not isinstance(request.get("name"), str) or not isinstance(request.get("arguments"), dict):
                result = {"error": "The request is invalid.", "code": "invalid_request"}
            else:
                result = await self.execute(request["name"], request["arguments"])
        except script_routines.ScriptRoutineError as exc:
            result = {"error": str(exc), "code": exc.code}
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001
            # Never the exception text: it could repeat a script into a log or a reply.
            logger.warning("a script routine call failed", turn_id=self.run.turn_id)
            result = {"error": "The call could not be completed.", "code": "script_routine_error"}
        response = self.folder / f"resp-{request_id}.json"
        temporary = self.folder / f".resp-{request_id}-{uuid4().hex}.tmp"
        try:
            await asyncio.to_thread(lambda: temporary.write_text(json.dumps(result, ensure_ascii=False, default=str), encoding="utf-8"))
            os.replace(temporary, response)
        except OSError:
            pass  # the turn stopped and removed its mailbox
        finally:
            path.unlink(missing_ok=True)

    async def consume(self, approval_id: str, tool: str) -> bool:
        """Spend the one gate record this call opened. False if it was already spent or the turn is over."""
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

    async def execute(self, name, args) -> dict:
        run, rt = self.run, self.runtime
        if run.ctx.aborted or run.agent_id is None or getattr(run.ctx, "draft_only", False) or getattr(run.ctx, "media_review_only", False):
            return {"error": "This turn cannot use script routines."}
        problem = tools.validate(name, args)
        if problem:
            return {"error": problem, "code": "invalid_arguments"}
        tool, reading = tools.PREFIX + name, name in tools.READS
        owner, bot = rt.owner_id, run.agent_id
        plan = run.ctx.approval_mode == "plan"
        async with self.lock:
            clean = None
            if reading:
                summary = "List this bot's script routines" if name == "script_routine_list" else "Read one of this bot's script routines"
                details = {"routine_id": args["routine_id"]} if name == "script_routine_read" else {}
            else:
                if plan:
                    return {"error": PLAN_REFUSAL, "code": "plan_mode"}
                # Everything that can be refused without storing anything is refused first.
                from app.services import chief_preferences
                async with rt.session() as db:
                    zone = (await chief_preferences.get(db, owner)).get("timezone") or "UTC"
                clean = script_routines.check_proposal(
                    name=args["name"], schedule=args["schedule"], script=args["script"], explanation=args["explanation"],
                    needs_network=args.get("needs_network", False), timeout_seconds=args.get("timeout_seconds"), default_timezone=zone)
                if not script_routines.bot_proposals.allowed(f"{owner}:{bot}"):
                    raise script_routines.ScriptRoutineError("rate_limited", "Too many proposals in a minute. Wait a moment, then try once.")
                summary = f'Propose script routine "{clean["name"]}" for the person to review ({clean["size_bytes"]} bytes)'
                details = {"name": clean["name"], "script_sha256": clean["sha256"], "size_bytes": clean["size_bytes"],
                           "needs_network": clean["needs_network"]}
            handle = await run.gate.open(request_id=uuid4().hex, tool=tool, input=details, summary=summary,
                                         kind="script_routine_read" if reading else "script_routine_proposal")
            if handle is None:
                return {"error": "This turn stopped before the call was made."}
            handle.tool = tool
            release = run.ctx.hold_clock() if run.ctx.hold_clock else lambda: None
            try:
                decision = await run.gate.decide(handle)
            except BaseException:
                await run.gate.cancel(handle.request_id)
                raise
            finally:
                release()
            if decision.kind != "allow" or (plan and not reading):
                return {"error": PLAN_REFUSAL if plan and not reading else decision.message or NOT_ALLOWED,
                        "code": "plan_mode" if plan and not reading else "not_allowed"}
            if not await self.consume(handle.approval_id, tool):
                return {"error": "This call has no matching unused record.", "code": "not_allowed"}
            if name == "script_routine_list":
                async with rt.session() as db:
                    rows = await script_routines.list_routines(db, owner, bot)
                return {"script_routines": [{
                    "routine_id": row["id"], "name": row["name"], "schedule": row["schedule"]["summary"], "status": row["status"],
                    "waiting_for_the_person": row["has_proposal"], "needs_network": row["needs_network"],
                    "last_result": row["last_run"]["state"] if row["last_run"] else None,
                    "runs": row["run_count"], "runs_that_woke_you": row["wake_count"], "paused_reason": row["paused_reason"],
                } for row in rows]}
            if name == "script_routine_read":
                async with rt.session() as db:
                    view = await script_routines.detail(db, owner, args["routine_id"], bot)
                    last = (await script_routines.runs(db, owner, args["routine_id"], bot))[:1]

                def brief(version):
                    return None if version is None else {key: version[key] for key in (
                        "script", "sha256", "needs_network", "timeout_seconds", "explanation")} | {"schedule": version["schedule"]["summary"]}
                return {"routine_id": view["id"], "name": view["name"], "status": view["status"], "approved": brief(view["approved"]),
                        "waiting_for_the_person": brief(view["proposal"]),
                        "last_run": None if not last else {"state": last[0].state, "exit_code": last[0].exit_code,
                                                           "started_at": last[0].started_at.isoformat(), "output": (last[0].output or "")[:8000]}}
            if not script_routines.bot_proposals.hit(f"{owner}:{bot}"):
                raise script_routines.ScriptRoutineError("rate_limited", "Too many proposals in a minute. Wait a moment, then try once.")
            async with rt.session() as db:
                routine, version, change = await script_routines.propose(db, owner, bot, clean, turn_id=run.turn_id, thread_id=run.thread_id)
            # The card in the conversation. Data only: the script is never in an event.
            await run.recorder.emit("script_routine.proposed", {
                "routine_id": routine.id, "name": version.name, "sha256": version.sha256, "size_bytes": version.size_bytes,
                "line_count": len(version.script.splitlines()), "needs_network": bool(version.needs_network), "change": change})
            return {"routine_id": routine.id, "proposed": True, "change": change, "sha256": version.sha256, "message": PROPOSED}
