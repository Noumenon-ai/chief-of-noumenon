"""A person-started, single-turn rehearsal and its review."""
from datetime import datetime
from sqlalchemy import BigInteger, ForeignKey, Identity, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base
from app.db.types import BigIntPK, JSONValue, UTCDateTime


class AgentTest(Base):
    __tablename__ = 'agent_test'
    __table_args__ = {'sqlite_autoincrement': True}
    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=True), primary_key=True)
    owner_id: Mapped[str] = mapped_column(String, index=True)
    agent_id: Mapped[int] = mapped_column(BigInteger, ForeignKey('agent.id', ondelete='CASCADE'), index=True)
    lead_thread_id: Mapped[int] = mapped_column(BigInteger, ForeignKey('thread.id', ondelete='CASCADE'))
    thread_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey('thread.id', ondelete='CASCADE'), unique=True)
    turn_id: Mapped[int | None] = mapped_column(BigInteger)
    sample: Mapped[str] = mapped_column(Text)
    required_apps: Mapped[list] = mapped_column(JSONValue, default=list)
    missing_apps: Mapped[list] = mapped_column(JSONValue, default=list)
    revision: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(String, default='offered')
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
