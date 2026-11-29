"""Owner-reviewed workspace jobs, separate from team delegation jobs."""
from datetime import datetime

from sqlalchemy import BigInteger, Identity, Index, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.types import BigIntPK, JSONValue, UTCDateTime


class WorkspaceJob(Base):
    __tablename__ = "workspace_job"
    __table_args__ = (UniqueConstraint("owner_id", "request_key"),
                      Index("ix_workspace_job_owner_status", "owner_id", "status"),
                      {"sqlite_autoincrement": True})
    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=True), primary_key=True)
    owner_id: Mapped[str] = mapped_column(String, nullable=False)
    request_key: Mapped[str] = mapped_column(String(64), nullable=False)
    thread_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    agent_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    work_item_id: Mapped[int | None] = mapped_column(BigInteger)
    workspace: Mapped[str] = mapped_column(Text, nullable=False)
    identity: Mapped[dict | None] = mapped_column(JSONValue)
    goal: Mapped[str] = mapped_column(Text, nullable=False)
    attachments: Mapped[list] = mapped_column(JSONValue, nullable=False, default=list)
    approval_mode: Mapped[str] = mapped_column(String, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False, default="planning")
    turn_id: Mapped[int | None] = mapped_column(BigInteger)
    plan: Mapped[str | None] = mapped_column(Text)
    summary: Mapped[str | None] = mapped_column(Text)
    outcome: Mapped[str | None] = mapped_column(String)
    error: Mapped[str | None] = mapped_column(Text)
    checkpoint_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    checkpoint_deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class WorkspaceJobFile(Base):
    __tablename__ = "workspace_job_file"
    __table_args__ = (UniqueConstraint("job_id", "path"), {"sqlite_autoincrement": True})
    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=True), primary_key=True)
    job_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    path: Mapped[str] = mapped_column(Text, nullable=False)
    before: Mapped[dict | None] = mapped_column(JSONValue)
    after: Mapped[dict | None] = mapped_column(JSONValue)
    change: Mapped[str | None] = mapped_column(String)
    undo: Mapped[str | None] = mapped_column(String)
