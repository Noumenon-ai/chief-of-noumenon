"""Pages a bot builds for the owner to read and use (docs/PAGES.md).

A page belongs to one owner and one bot. Its HTML is written by a model and is
untrusted: it is stored as text, returned only as JSON data and shown only in
the sandboxed frame of the web UI. Each save is a version; the last ten are kept.
"""
from datetime import datetime

from sqlalchemy import BigInteger, Boolean, ForeignKey, Identity, Index, Integer, String, Text, UniqueConstraint, false, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.types import BigIntPK, UTCDateTime


class Page(Base):
    __tablename__ = "page"
    __table_args__ = (Index("ix_page_owner_agent", "owner_id", "agent_id"), {"sqlite_autoincrement": True})
    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=True), primary_key=True)
    owner_id: Mapped[str] = mapped_column(String, nullable=False)
    # Deleting the bot deletes its pages, as it deletes its notes and skills.
    agent_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("agent.id", ondelete="CASCADE"), nullable=False)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    # The newest version's number and size; version numbers only grow.
    current_version: Mapped[int] = mapped_column(Integer, nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    # Whether the page's scripts may run when it is shown. Off until the owner turns it on for this page;
    # no bot tool can set or change it (docs/PAGES.md).
    interactive: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=false())
    # The conversation the page was first made in, for the record only.
    thread_id: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, server_default=func.now())


class PageVersion(Base):
    __tablename__ = "page_version"
    __table_args__ = (UniqueConstraint("page_id", "version"), {"sqlite_autoincrement": True})
    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=True), primary_key=True)
    page_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("page.id", ondelete="CASCADE"), nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    html: Mapped[str] = mapped_column(Text, nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    # "bot": written in a bot turn (turn_id). "owner": the owner restored an older version (restored_from).
    created_by: Mapped[str] = mapped_column(String(16), nullable=False)
    turn_id: Mapped[int | None] = mapped_column(BigInteger)
    restored_from: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, server_default=func.now())
