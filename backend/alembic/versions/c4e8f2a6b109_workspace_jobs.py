"""Workspace jobs and durable checkpoint manifests.

Revision ID: c4e8f2a6b109
Revises: b8c1d4e7f206
"""
from alembic import op
import sqlalchemy as sa

revision = "c4e8f2a6b109"
down_revision = "b8c1d4e7f206"
branch_labels = None
depends_on = None


def upgrade():
    pk = sa.BigInteger().with_variant(sa.Integer(), "sqlite")
    op.create_table("workspace_job",
        sa.Column("id", pk, sa.Identity(always=True), primary_key=True),
        sa.Column("owner_id", sa.String(), nullable=False),
        sa.Column("request_key", sa.String(64), nullable=False),
        sa.Column("thread_id", sa.BigInteger(), nullable=False),
        sa.Column("agent_id", sa.BigInteger(), nullable=False),
        sa.Column("work_item_id", sa.BigInteger()),
        sa.Column("workspace", sa.Text(), nullable=False),
        sa.Column("identity", sa.JSON()),
        sa.Column("goal", sa.Text(), nullable=False),
        sa.Column("attachments", sa.JSON(), nullable=False),
        sa.Column("approval_mode", sa.String(), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
        sa.Column("turn_id", sa.BigInteger()),
        sa.Column("plan", sa.Text()), sa.Column("summary", sa.Text()),
        sa.Column("outcome", sa.String()), sa.Column("error", sa.Text()),
        sa.Column("checkpoint_at", sa.DateTime(timezone=True)),
        sa.Column("checkpoint_deleted_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("owner_id", "request_key"), sqlite_autoincrement=True)
    op.create_index("ix_workspace_job_owner_status", "workspace_job", ["owner_id", "status"])
    op.create_table("workspace_job_file",
        sa.Column("id", pk, sa.Identity(always=True), primary_key=True),
        sa.Column("job_id", sa.BigInteger(), nullable=False),
        sa.Column("path", sa.Text(), nullable=False),
        sa.Column("before", sa.JSON()), sa.Column("after", sa.JSON()),
        sa.Column("change", sa.String()), sa.Column("undo", sa.String()),
        sa.UniqueConstraint("job_id", "path"), sqlite_autoincrement=True)
    op.create_index("ix_workspace_job_file_job_id", "workspace_job_file", ["job_id"])


def downgrade():
    op.drop_table("workspace_job_file")
    op.drop_table("workspace_job")
