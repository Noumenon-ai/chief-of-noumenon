"""Per-device away windows and encrypted browser push receipts."""
from alembic import op
import sqlalchemy as sa

revision = 'f7c3b5d9e012'
down_revision = 'e6b2a4c8d901'
branch_labels = None
depends_on = None


def upgrade():
    pk = sa.BigInteger().with_variant(sa.Integer(), 'sqlite')
    date = sa.DateTime(timezone=True)
    op.create_table('owner_activity',
        sa.Column('session_id', sa.BigInteger(), sa.ForeignKey('auth_session.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('owner_id', sa.String(), nullable=False),
        sa.Column('last_activity_at', date, nullable=False),
        sa.Column('away_since', date), sa.Column('away_until', date),
        sa.Column('dismissed', sa.Boolean(), nullable=False))
    op.create_table('push_subscription',
        sa.Column('id', pk, sa.Identity(always=True), primary_key=True),
        sa.Column('owner_id', sa.String(), nullable=False),
        sa.Column('session_id', sa.BigInteger(), sa.ForeignKey('auth_session.id', ondelete='CASCADE'), nullable=False),
        sa.Column('endpoint', sa.String(2048), nullable=False),
        sa.Column('endpoint_hash', sa.String(64), nullable=False, unique=True),
        sa.Column('p256dh', sa.String(100), nullable=False), sa.Column('auth', sa.String(32), nullable=False),
        sa.Column('created_at', date, nullable=False), sa.Column('last_success_at', date),
        sa.Column('failure_count', sa.Integer(), nullable=False), sqlite_autoincrement=True)
    op.create_index('ix_push_subscription_owner_id', 'push_subscription', ['owner_id'])
    op.create_table('push_delivery',
        sa.Column('id', pk, sa.Identity(always=True), primary_key=True),
        sa.Column('subscription_id', sa.BigInteger(), sa.ForeignKey('push_subscription.id', ondelete='CASCADE'), nullable=False),
        sa.Column('event_key', sa.String(180), nullable=False), sa.Column('kind', sa.String(60), nullable=False),
        sa.Column('url', sa.String(200), nullable=False), sa.Column('created_at', date, nullable=False),
        sa.Column('next_attempt_at', date, nullable=False), sa.Column('attempts', sa.Integer(), nullable=False),
        sa.Column('status', sa.String(20), nullable=False), sa.UniqueConstraint('subscription_id', 'event_key'),
        sqlite_autoincrement=True)


def downgrade():
    op.drop_table('push_delivery')
    op.drop_table('push_subscription')
    op.drop_table('owner_activity')
