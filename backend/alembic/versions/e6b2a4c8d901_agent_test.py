"""Person-reviewed bot test runs."""
from alembic import op
import sqlalchemy as sa

revision = 'e6b2a4c8d901'
down_revision = 'd5f9a3b7c210'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('agent_test',
        sa.Column('id', sa.BigInteger().with_variant(sa.Integer(), 'sqlite'), sa.Identity(always=True), primary_key=True),
        sa.Column('owner_id', sa.String(), nullable=False),
        sa.Column('agent_id', sa.BigInteger(), sa.ForeignKey('agent.id', ondelete='CASCADE'), nullable=False),
        sa.Column('lead_thread_id', sa.BigInteger(), sa.ForeignKey('thread.id', ondelete='CASCADE'), nullable=False),
        sa.Column('thread_id', sa.BigInteger(), sa.ForeignKey('thread.id', ondelete='CASCADE'), unique=True),
        sa.Column('turn_id', sa.BigInteger()),
        sa.Column('sample', sa.Text(), nullable=False),
        sa.Column('required_apps', sa.JSON(), nullable=False),
        sa.Column('missing_apps', sa.JSON(), nullable=False),
        sa.Column('revision', sa.String(), nullable=False),
        sa.Column('status', sa.String(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('finished_at', sa.DateTime(timezone=True)),
        sqlite_autoincrement=True)
    op.create_index('ix_agent_test_owner_id', 'agent_test', ['owner_id'])
    op.create_index('ix_agent_test_agent_id', 'agent_test', ['agent_id'])


def downgrade():
    op.drop_table('agent_test')
