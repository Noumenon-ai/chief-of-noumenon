"""Pages a bot builds for the owner, with their kept versions.

Two new tables and nothing else: no existing table, row or index changes.

Revision ID: c3f7a9e2d415
Revises: b9e5d7f1a234
"""
from alembic import op
import sqlalchemy as sa

revision = "c3f7a9e2d415"
down_revision = "b9e5d7f1a234"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "page",
        sa.Column("id", sa.BigInteger().with_variant(sa.Integer(), "sqlite"), sa.Identity(always=True), primary_key=True),
        sa.Column("owner_id", sa.String(), nullable=False),
        sa.Column("agent_id", sa.BigInteger(), sa.ForeignKey("agent.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("current_version", sa.Integer(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("interactive", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("thread_id", sa.BigInteger()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sqlite_autoincrement=True)
    op.create_index("ix_page_owner_agent", "page", ["owner_id", "agent_id"])
    op.create_table(
        "page_version",
        sa.Column("id", sa.BigInteger().with_variant(sa.Integer(), "sqlite"), sa.Identity(always=True), primary_key=True),
        sa.Column("page_id", sa.BigInteger(), sa.ForeignKey("page.id", ondelete="CASCADE"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("html", sa.Text(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("created_by", sa.String(length=16), nullable=False),
        sa.Column("turn_id", sa.BigInteger()),
        sa.Column("restored_from", sa.Integer()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("page_id", "version"),
        sqlite_autoincrement=True)


def downgrade():
    # Whole tables go, so SQLite needs no table rebuild. Every page and version is deleted with them.
    op.drop_table("page_version")
    op.drop_index("ix_page_owner_agent", table_name="page")
    op.drop_table("page")
