"""Script routines: a small Python script a bot wrote, the owner approved, and the
scheduler runs with no AI turn (docs/SCRIPT_ROUTINES.md).

The script is written by a model and is untrusted until the owner approves that exact
text. Only the version named by `approved_version_id`, whose SHA-256 equals
`approved_sha256`, ever runs, and only inside the isolated sandbox.
"""
from datetime import datetime

from sqlalchemy import BigInteger, Boolean, ForeignKey, Identity, Index, Integer, String, Text, false, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.types import BigIntPK, JSONValue, UTCDateTime


class ScriptRoutine(Base):
    __tablename__ = "script_routine"
    __table_args__ = (
        Index("ix_script_routine_owner_agent", "owner_id", "agent_id"),
        # Serves the scheduler's "what is due" query.
        Index("ix_script_routine_enabled_next_run_at", "enabled", "next_run_at"),
        {"sqlite_autoincrement": True},
    )
    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=True), primary_key=True)
    owner_id: Mapped[str] = mapped_column(String, nullable=False)
    # Deleting the bot deletes its script routines, like its pages.
    agent_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("agent.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    schedule_kind: Mapped[str] = mapped_column(String(16), nullable=False)
    schedule_spec: Mapped[dict] = mapped_column(JSONValue, nullable=False, default=dict)
    timezone: Mapped[str] = mapped_column(String, nullable=False, default="UTC", server_default="UTC")
    # Whether the approved version may reach the public internet through the HTTP(S) gate. Off unless the
    # owner approved a version that asked for it.
    needs_network: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=false())
    timeout_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=60, server_default="60")
    # The one version that may run, and the digest the owner approved. Null until the first approval.
    # No foreign key (the version points back here); the service keeps the pair consistent.
    approved_version_id: Mapped[int | None] = mapped_column(BigInteger)
    approved_sha256: Mapped[str | None] = mapped_column(String(64))
    # Set by the owner's first Test run. The schedule cannot be switched on before it.
    tested_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # The owner's one switch. Off after approval, and turned off by the app with `paused_reason`.
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=false())
    paused_reason: Mapped[str | None] = mapped_column(Text)
    next_run_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    last_run_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    consecutive_failures: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    # Totals that outlive the 50 kept runs: how many times it ran and how many of those woke the bot.
    run_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    wake_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, server_default=func.now())


class ScriptRoutineVersion(Base):
    """One exact script with the schedule and network flag it was proposed with.
    `proposed`: waiting for the owner, never run. `approved`: the one that runs."""

    __tablename__ = "script_routine_version"
    __table_args__ = (Index("ix_script_routine_version_routine", "routine_id", "status"), {"sqlite_autoincrement": True})
    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=True), primary_key=True)
    routine_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("script_routine.id", ondelete="CASCADE"), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    schedule_kind: Mapped[str] = mapped_column(String(16), nullable=False)
    schedule_spec: Mapped[dict] = mapped_column(JSONValue, nullable=False, default=dict)
    timezone: Mapped[str] = mapped_column(String, nullable=False)
    needs_network: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=false())
    timeout_seconds: Mapped[int] = mapped_column(Integer, nullable=False)
    script: Mapped[str] = mapped_column(Text, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    # The bot's own description of the script. Untrusted text, shown to the owner as such.
    explanation: Mapped[str] = mapped_column(Text, nullable=False, default="", server_default="")
    # "bot": proposed in a bot turn (turn_id, thread_id). "owner": the owner edited the script directly.
    created_by: Mapped[str] = mapped_column(String(16), nullable=False)
    turn_id: Mapped[int | None] = mapped_column(BigInteger)
    thread_id: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, server_default=func.now())
    approved_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class ScriptRoutineRun(Base):
    """One run of the approved script. The last 50 per routine are kept."""

    __tablename__ = "script_routine_run"
    __table_args__ = (Index("ix_script_routine_run_routine", "routine_id", "id"), {"sqlite_autoincrement": True})
    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=True), primary_key=True)
    routine_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("script_routine.id", ondelete="CASCADE"), nullable=False)
    # schedule, manual (Run now) or test (Test run).
    trigger: Mapped[str] = mapped_column(String(16), nullable=False)
    # running, ok, attention, failed, timeout, refused (never started: hash mismatch or no isolated place).
    state: Mapped[str] = mapped_column(String(16), nullable=False)
    # The digest of the script that ran, and where it ran.
    sha256: Mapped[str | None] = mapped_column(String(64))
    mechanism: Mapped[str | None] = mapped_column(String(32))
    started_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, server_default=func.now())
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    exit_code: Mapped[int | None] = mapped_column(Integer)
    # stdout and stderr, cut to 64 KB. Untrusted text.
    output: Mapped[str | None] = mapped_column(Text)
    truncated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=false())
    woke_bot: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=false())
    # The conversation of the bot turn this run started, if any. No foreign key, like routine_run.
    thread_id: Mapped[int | None] = mapped_column(BigInteger)
    notices: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    error: Mapped[str | None] = mapped_column(Text)
