"""A standing job packages two existing routines and the agent's task board."""
from datetime import datetime
from sqlalchemy import BigInteger, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base
from app.db.types import JSONValue, UTCDateTime


class AgentRole(Base):
    __tablename__ = "agent_role"
    agent_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("agent.id", ondelete="CASCADE"), primary_key=True)
    owner_id: Mapped[str] = mapped_column(String, nullable=False)
    config: Mapped[dict] = mapped_column(JSONValue, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False, default="off")
    checkin_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("routine.id"), nullable=False, unique=True)
    report_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("routine.id"), nullable=False, unique=True)
    report_thread_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("thread.id", ondelete="SET NULL"))
    last_report_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
