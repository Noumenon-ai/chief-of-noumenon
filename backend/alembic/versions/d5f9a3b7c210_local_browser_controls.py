"""Per-agent local browser and conversation site permissions."""
from alembic import op
import sqlalchemy as sa

revision = 'd5f9a3b7c210'
down_revision = 'c4e8f2a6b109'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('agent', sa.Column('local_browser_enabled', sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column('thread', sa.Column('browser_origins', sa.JSON(), nullable=True))


def downgrade():
    op.drop_column('thread', 'browser_origins')
    op.drop_column('agent', 'local_browser_enabled')
