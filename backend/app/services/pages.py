"""Pages: a bot's own HTML pages for the owner, kept on this machine (docs/PAGES.md).

Everything a bot supplies here (title and HTML) is untrusted data. This module
validates sizes and shapes, stores the text exactly as given and returns it as
data. It never renders, parses or interprets the HTML. A bot reaches only its
own pages: every bot-side function takes the calling bot's id from the running
turn, never from tool arguments, and another bot's page is "not found".
"""
import time
import unicodedata
from collections import deque
from collections.abc import Callable
from datetime import UTC, datetime

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Agent, Page, PageVersion
from app.db.transactions import begin_write

TITLE_MAX = 120
HTML_MAX_BYTES = 512 * 1024
MAX_PAGES_PER_BOT = 200
MAX_PAGES_PER_OWNER = 2000
VERSIONS_KEPT = 10
# Writes one bot may make, and changes the owner may make, in a rolling minute.
BOT_WRITES_PER_MINUTE = 20
OWNER_WRITES_PER_MINUTE = 120
MAX_ID = 9223372036854775807


class PageError(Exception):
    """A refusal with a stable code and a plain sentence. Never carries page content."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


class RateLimit:
    """A rolling window per key, in this process's memory (a restart forgets it)."""

    def __init__(self, limit: int, window: float = 60.0, clock: Callable[[], float] = time.monotonic):
        self.limit, self.window, self.clock = limit, window, clock
        self._hits: dict[str, deque[float]] = {}

    def _recent(self, key: str) -> deque[float]:
        now = self.clock()
        hits = self._hits.setdefault(key, deque())
        while hits and now - hits[0] >= self.window:
            hits.popleft()
        return hits

    def allowed(self, key: str) -> bool:
        """Whether one more write would be within the limit. Counts nothing."""
        allowed = len(self._recent(key)) < self.limit
        if not self._hits.get(key):
            self._hits.pop(key, None)
        return allowed

    def hit(self, key: str) -> bool:
        """Count one write. False, and nothing counted, when the limit is reached."""
        hits = self._recent(key)
        if len(hits) >= self.limit:
            return False
        hits.append(self.clock())
        return True

    def reset(self) -> None:
        self._hits.clear()


bot_writes = RateLimit(BOT_WRITES_PER_MINUTE)
owner_writes = RateLimit(OWNER_WRITES_PER_MINUTE)


def bot_key(owner_id: str, agent_id: int) -> str:
    return f"{owner_id}:{agent_id}"


def check_title(title) -> str:
    """The title exactly as given, or PageError. Markup in it is data and stays."""
    if not isinstance(title, str) or not title.strip():
        raise PageError("invalid_title", "A page needs a title of 1 to 120 characters.")
    if len(title) > TITLE_MAX:
        raise PageError("invalid_title", "A page title is at most 120 characters.")
    if any(unicodedata.category(ch) in ("Cc", "Cs") for ch in title):
        raise PageError("invalid_title", "A page title cannot contain line breaks or control characters.")
    return title


def html_bytes(html) -> int:
    """The size of the HTML in UTF-8 bytes, or PageError when it is not storable."""
    if not isinstance(html, str) or not html:
        raise PageError("invalid_html", "A page needs its HTML as text.")
    if "\x00" in html:
        raise PageError("invalid_html", "The page HTML contains a NUL character, which cannot be stored.")
    try:
        size = len(html.encode("utf-8"))
    except UnicodeEncodeError:
        raise PageError("invalid_html", "The page HTML is not valid Unicode text.") from None
    if size > HTML_MAX_BYTES:
        raise PageError("too_large", "The page HTML is larger than 512 KB. Make it smaller.")
    return size


def check_id(value) -> int:
    if type(value) is not int or not 0 < value <= MAX_ID:
        raise PageError("not_found", "Page not found.")
    return value


def now() -> datetime:
    return datetime.now(UTC)


def summary(page: Page) -> dict:
    return {"id": page.id, "agent_id": page.agent_id, "title": page.title, "version": page.current_version,
            "interactive": bool(page.interactive), "size_bytes": page.size_bytes, "created_at": page.created_at, "updated_at": page.updated_at}


def version_summary(row: PageVersion) -> dict:
    return {"version": row.version, "size_bytes": row.size_bytes, "created_by": row.created_by,
            "restored_from": row.restored_from, "created_at": row.created_at}


async def _own_page(db: AsyncSession, owner_id: str, page_id, agent_id: int | None, *, lock: bool = False) -> Page:
    """The owner's page, and when `agent_id` is given only that bot's own page."""
    page = await db.get(Page, check_id(page_id), with_for_update=lock)
    if page is None or page.owner_id != owner_id or (agent_id is not None and page.agent_id != agent_id):
        raise PageError("not_found", "Page not found.")
    return page


async def _add_version(db: AsyncSession, page: Page, html: str, size: int, *, created_by: str,
                       turn_id: int | None = None, restored_from: int | None = None) -> None:
    db.add(PageVersion(page_id=page.id, version=page.current_version, html=html, size_bytes=size,
                       created_by=created_by, turn_id=turn_id, restored_from=restored_from, created_at=page.updated_at))
    await db.flush()
    await db.execute(delete(PageVersion).where(PageVersion.page_id == page.id,
                                               PageVersion.version <= page.current_version - VERSIONS_KEPT))


async def check_room(db: AsyncSession, owner_id: str, agent_id: int) -> None:
    """PageError when this bot or this owner already holds the most pages allowed."""
    of_bot = await db.scalar(select(func.count()).select_from(Page).where(Page.owner_id == owner_id, Page.agent_id == agent_id))
    if of_bot >= MAX_PAGES_PER_BOT:
        raise PageError("too_many_pages", "This bot already has 200 pages. Ask the owner to delete some in the Library.")
    of_owner = await db.scalar(select(func.count()).select_from(Page).where(Page.owner_id == owner_id))
    if of_owner >= MAX_PAGES_PER_OWNER:
        raise PageError("too_many_pages", "There are already 2000 pages. Ask the owner to delete some in the Library.")


# --- the bot's side: `agent_id` always comes from the running turn ---------------------------


async def create(db: AsyncSession, owner_id: str, agent_id: int, title, html, *,
                 turn_id: int | None = None, thread_id: int | None = None) -> Page:
    title, size = check_title(title), html_bytes(html)
    await begin_write(db)
    agent = await db.get(Agent, agent_id)
    if agent is None or agent.owner_id != owner_id:
        await db.rollback()
        raise PageError("not_found", "Bot not found.")
    try:
        await check_room(db, owner_id, agent_id)
    except PageError:
        await db.rollback()
        raise
    stamp = now()
    # Scripts are off for every new page. Only the owner turns them on (set_interactive).
    page = Page(owner_id=owner_id, agent_id=agent_id, title=title, current_version=1, size_bytes=size, interactive=False,
                thread_id=thread_id, created_at=stamp, updated_at=stamp)
    db.add(page)
    await db.flush()
    await _add_version(db, page, html, size, created_by="bot", turn_id=turn_id)
    await db.commit()
    return page


async def update(db: AsyncSession, owner_id: str, agent_id: int, page_id, html, title=None, *,
                 turn_id: int | None = None) -> Page:
    size = html_bytes(html)
    if title is not None:
        title = check_title(title)
    await begin_write(db)
    try:
        page = await _own_page(db, owner_id, page_id, agent_id, lock=True)
    except PageError:
        await db.rollback()
        raise
    page.current_version += 1
    page.size_bytes = size
    page.updated_at = now()
    if title is not None:
        page.title = title
    await _add_version(db, page, html, size, created_by="bot", turn_id=turn_id)
    await db.commit()
    return page


async def list_pages(db: AsyncSession, owner_id: str, agent_id: int | None = None) -> list[Page]:
    query = select(Page).where(Page.owner_id == owner_id)
    if agent_id is not None:
        query = query.where(Page.agent_id == agent_id)
    return list(await db.scalars(query.order_by(Page.updated_at.desc(), Page.id.desc())))


async def read(db: AsyncSession, owner_id: str, page_id, agent_id: int | None = None,
               version: int | None = None) -> tuple[Page, PageVersion]:
    """A page and one of its kept versions (the newest when `version` is None)."""
    page = await _own_page(db, owner_id, page_id, agent_id)
    wanted = page.current_version if version is None else version
    row = await db.scalar(select(PageVersion).where(PageVersion.page_id == page.id, PageVersion.version == wanted))
    if row is None:
        raise PageError("not_found", "That version is no longer kept.")
    return page, row


# --- the owner's side -----------------------------------------------------------------------


async def versions(db: AsyncSession, owner_id: str, page_id) -> tuple[Page, list[PageVersion]]:
    page = await _own_page(db, owner_id, page_id, None)
    rows = await db.scalars(select(PageVersion).where(PageVersion.page_id == page.id).order_by(PageVersion.version.desc()))
    return page, list(rows)


async def rename(db: AsyncSession, owner_id: str, page_id, title) -> Page:
    title = check_title(title)
    await begin_write(db)
    try:
        page = await _own_page(db, owner_id, page_id, None, lock=True)
    except PageError:
        await db.rollback()
        raise
    page.title = title
    await db.commit()
    return page


async def set_interactive(db: AsyncSession, owner_id: str, page_id, interactive) -> Page:
    """The owner's switch: whether this page's scripts may run when it is shown. Nothing else sets it:
    a bot's update and a restore leave it as it is."""
    if type(interactive) is not bool:
        raise PageError("invalid_setting", "Interactivity is either on or off.")
    await begin_write(db)
    try:
        page = await _own_page(db, owner_id, page_id, None, lock=True)
    except PageError:
        await db.rollback()
        raise
    page.interactive = interactive
    await db.commit()
    return page


async def restore(db: AsyncSession, owner_id: str, page_id, version) -> Page:
    """Make a kept older version the newest one. Nothing is overwritten: it is a new version."""
    if type(version) is not int or version < 1:
        raise PageError("not_found", "That version is no longer kept.")
    await begin_write(db)
    try:
        page = await _own_page(db, owner_id, page_id, None, lock=True)
        old = await db.scalar(select(PageVersion).where(PageVersion.page_id == page.id, PageVersion.version == version))
        if old is None:
            raise PageError("not_found", "That version is no longer kept.")
        if version == page.current_version:
            raise PageError("already_current", "That is already the newest version.")
    except PageError:
        await db.rollback()
        raise
    page.current_version += 1
    page.size_bytes = old.size_bytes
    page.updated_at = now()
    await _add_version(db, page, old.html, old.size_bytes, created_by="owner", restored_from=version)
    await db.commit()
    return page


async def remove(db: AsyncSession, owner_id: str, page_id) -> None:
    """Delete a page and every version of it."""
    await begin_write(db)
    try:
        page = await _own_page(db, owner_id, page_id, None, lock=True)
    except PageError:
        await db.rollback()
        raise
    await db.execute(delete(PageVersion).where(PageVersion.page_id == page.id))
    await db.delete(page)
    await db.commit()


async def remove_for_agent(db: AsyncSession, agent_id: int) -> None:
    """Delete every page of a bot that is being deleted. The caller commits."""
    ids = select(Page.id).where(Page.agent_id == agent_id)
    await db.execute(delete(PageVersion).where(PageVersion.page_id.in_(ids)))
    await db.execute(delete(Page).where(Page.agent_id == agent_id))
