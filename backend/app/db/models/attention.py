"""Per-session activity and durable, content-free Web Push delivery receipts."""
from datetime import datetime
from sqlalchemy import BigInteger, Boolean, ForeignKey, Identity, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base
from app.db.types import BigIntPK, UTCDateTime


class OwnerActivity(Base):
    __tablename__ = 'owner_activity'
    session_id: Mapped[int] = mapped_column(BigInteger, ForeignKey('auth_session.id', ondelete='CASCADE'), primary_key=True)
    owner_id: Mapped[str] = mapped_column(String, nullable=False)
    last_activity_at: Mapped[datetime] = mapped_column(UTCDateTime)
    away_since: Mapped[datetime | None] = mapped_column(UTCDateTime)
    away_until: Mapped[datetime | None] = mapped_column(UTCDateTime)
    dismissed: Mapped[bool] = mapped_column(Boolean, default=False)


class PushSubscription(Base):
    __tablename__ = 'push_subscription'
    __table_args__ = {'sqlite_autoincrement': True}
    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=True), primary_key=True)
    owner_id: Mapped[str] = mapped_column(String, index=True)
    session_id: Mapped[int] = mapped_column(BigInteger, ForeignKey('auth_session.id', ondelete='CASCADE'))
    endpoint: Mapped[str] = mapped_column(String(2048))
    endpoint_hash: Mapped[str] = mapped_column(String(64), unique=True)
    p256dh: Mapped[str] = mapped_column(String(100))
    auth: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime)
    last_success_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    failure_count: Mapped[int] = mapped_column(Integer, default=0)


class PushDelivery(Base):
    __tablename__ = 'push_delivery'
    __table_args__ = (UniqueConstraint('subscription_id', 'event_key'), {'sqlite_autoincrement': True})
    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=True), primary_key=True)
    subscription_id: Mapped[int] = mapped_column(BigInteger, ForeignKey('push_subscription.id', ondelete='CASCADE'))
    event_key: Mapped[str] = mapped_column(String(180))
    kind: Mapped[str] = mapped_column(String(60))
    url: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime)
    next_attempt_at: Mapped[datetime] = mapped_column(UTCDateTime)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(20), default='pending')
