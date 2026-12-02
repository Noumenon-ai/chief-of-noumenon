"""One turn's mailbox for the page tools (docs/PAGES.md).

The engine's MCP shim (app/pages_mcp_server.py) holds no credential and cannot
reach the database: each call is a request file in the turn's private folder.
This side decides. For every call it opens its own question at the durable
approval gate and acts only on the answer to that question:

  - page_list and page_read are allowed at once and logged;
  - page_create and page_update are a local, reversible write of the bot's own
    material, so they follow the conversation's approval mode exactly as a
    workspace file write does (tool_policy.py): Plan refuses them, "accept
    edits" allows them, and otherwise the person answers a card. The card names
    the title, the size and a digest of the HTML; the approval row is spent
    before the write is made.

The bot is always the bot of the running turn (`run.agent_id`). No argument can
name another bot, and another bot's page answers as not found. Whatever the
engine was told by its own permission prompt is transport only: a forged or
pre-approved request still stops at this gate. Title and HTML are untrusted
data: stored as given, never rendered or interpreted here.
"""
import asyncio
import hashlib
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

from app.core.logging import get_logger
from app.db.models import Approval, Turn
from app.db.transactions import begin_write
from app.services import page_tools, pages
from app.services.thread_store import utcnow

logger = get_logger(__name__)

# One request file: 512 KB of HTML (JSON-escaped by the shim) and its envelope.
MAX_REQUEST_BYTES = 4_000_000
NOT_APPROVED = "The person did not approve this, so the page was not saved."
PLAN_REFUSAL = "Plan mode is read only. The page was not saved."


def available(runtime, run, adapter) -> bool:
    """Whether this turn gets the page tools: a bot's turn on an engine that mounts the mailbox."""
    if run.agent_id is None or getattr(adapter, "key", None) not in ("claude", "codex"):
        return False
    return not (getattr(run.ctx, "draft_only", False) or getattr(run.ctx, "media_review_only", False))


def size_text(size: int) -> str:
    return f"{size} bytes" if size < 1024 else f"{size / 1024:.1f} KB"


class PagesBridge:
    def __init__(self, runtime, run):
        self.runtime, self.run = runtime, run
        # A fresh private folder outside all agent workspaces. Not backed up.
        self.folder = Path(tempfile.mkdtemp(prefix=f"open-dots-pages-{run.turn_id}-"))
        self.task: asyncio.Task | None = None
        self.calls: set[asyncio.Task] = set()
        self.lock = asyncio.Lock()

    @property
    def launch(self):
        if getattr(sys, "frozen", False):
            return SimpleNamespace(command=sys.executable, args=["--pages-mcp", "--mailbox", str(self.folder)], env={})
        root = str(Path(__file__).resolve().parents[2])
        return SimpleNamespace(command=sys.executable, args=["-m", "app.pages_mcp_server", "--mailbox", str(self.folder)],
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
                result = {"error": "The page request is too large.", "code": "too_large"}
            elif not isinstance(request, dict) or not isinstance(request.get("name"), str) or not isinstance(request.get("arguments"), dict):
                result = {"error": "The page request is invalid.", "code": "invalid_request"}
            else:
                result = await self.execute(request["name"], request["arguments"])
        except pages.PageError as exc:
            result = {"error": str(exc), "code": exc.code}
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001
            # Never the exception text: it could repeat page content into a log or a reply.
            logger.warning("a page call failed", turn_id=self.run.turn_id)
            result = {"error": "The page call could not be completed.", "code": "page_error"}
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

    async def execute(self, name, args) -> dict:
        run, rt = self.run, self.runtime
        if run.ctx.aborted or run.agent_id is None or getattr(run.ctx, "draft_only", False) or getattr(run.ctx, "media_review_only", False):
            return {"error": "This turn cannot use pages."}
        problem = page_tools.validate(name, args)
        if problem:
            return {"error": problem, "code": "invalid_arguments"}
        tool, reading = page_tools.PREFIX + name, name in page_tools.READS
        owner, bot = rt.owner_id, run.agent_id
        key = pages.bot_key(owner, bot)
        # One call at a time: a card describes the write it will make, and counts stay exact.
        async with self.lock:
            if reading:
                summary = "List this bot's pages" if name == "page_list" else "Read one of this bot's pages"
                details = {"page_id": args["page_id"]} if name == "page_read" else {}
            else:
                # Everything that can be refused without the person is refused before they are asked.
                size = pages.html_bytes(args["html"])
                title = pages.check_title(args["title"]) if "title" in args else None
                async with rt.session() as db:
                    if name == "page_create":
                        await pages.check_room(db, owner, bot)
                    else:
                        existing, _ = await pages.read(db, owner, args["page_id"], bot)
                        title = title if title is not None else existing.title
                if not pages.bot_writes.allowed(key):
                    raise pages.PageError("rate_limited", "Too many page changes in a minute. Wait a moment, then try once.")
                verb = "Create" if name == "page_create" else "Update"
                summary = f'{verb} page "{title}" ({size_text(size)})'
                details = {"title": title, "size": size_text(size),
                           "html_sha256": hashlib.sha256(args["html"].encode("utf-8")).hexdigest(),
                           **({"page_id": args["page_id"]} if name == "page_update" else {})}
            plan = run.ctx.approval_mode == "plan"
            handle = await run.gate.open(request_id=uuid4().hex, tool=tool, input=details, summary=summary,
                                         kind="page_read" if reading else "page_write")
            if handle is None:
                return {"error": "This turn stopped before the page call was made."}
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
                return {"error": PLAN_REFUSAL if plan and not reading else decision.message or NOT_APPROVED,
                        "code": "plan_mode" if plan and not reading else "not_approved"}
            if not await self.consume(handle.approval_id, tool):
                return {"error": "This call has no matching unused approval.", "code": "not_approved"}
            if name == "page_list":
                async with rt.session() as db:
                    rows = await pages.list_pages(db, owner, bot)
                return {"pages": [{"page_id": p.id, "title": p.title, "version": p.current_version,
                                   "size_bytes": p.size_bytes, "updated_at": p.updated_at.isoformat()} for p in rows]}
            if name == "page_read":
                async with rt.session() as db:
                    page, version = await pages.read(db, owner, args["page_id"], bot)
                offset = min(args.get("offset", 0), len(version.html))
                part = version.html[offset:offset + page_tools.READ_CHARS]
                end = offset + len(part)
                return {"page_id": page.id, "title": page.title, "version": page.current_version, "html": part,
                        "offset": offset, "total_chars": len(version.html), "truncated": end < len(version.html),
                        **({"next_offset": end} if end < len(version.html) else {})}
            if not pages.bot_writes.hit(key):
                raise pages.PageError("rate_limited", "Too many page changes in a minute. Wait a moment, then try once.")
            async with rt.session() as db:
                if name == "page_create":
                    page = await pages.create(db, owner, bot, args["title"], args["html"], turn_id=run.turn_id, thread_id=run.thread_id)
                else:
                    page = await pages.update(db, owner, bot, args["page_id"], args["html"], args.get("title"), turn_id=run.turn_id)
            action = "created" if name == "page_create" else "updated"
            # The card and the receipt line in the conversation. Data only: the HTML is never in an event.
            await run.recorder.emit("page.saved", {"page_id": page.id, "title": page.title, "version": page.current_version,
                                                    "action": action, "size_bytes": page.size_bytes})
            return {"page_id": page.id, "title": page.title, "version": page.current_version, "size_bytes": page.size_bytes,
                    "saved": True, "message": f"Page {action}. The person sees a card with Open in this conversation."}
