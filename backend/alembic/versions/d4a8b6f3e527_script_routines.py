"""Script routines: approved scripts the scheduler runs with no AI turn.

Three new tables and nothing else: no existing table, row or index changes.

Revision ID: d4a8b6f3e527
Revises: c3f7a9e2d415
"""
from alembic import op
import sqlalchemy as sa

revision = "d4a8b6f3e527"
down_revision = "c3f7a9e2d415"
branch_labels = None
depends_on = None


def _id():
    return sa.Column("id", sa.BigInteger().with_variant(sa.Integer(), "sqlite"), sa.Identity(always=True), primary_key=True)


def _when(name, nullable=False):
    if nullable:
        return sa.Column(name, sa.DateTime(timezone=True))
    return sa.Column(name, sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)


def upgrade():
    op.create_table(
        "script_routine",
        _id(),
        sa.Column("owner_id", sa.String(), nullable=False),
        sa.Column("agent_id", sa.BigInteger(), sa.ForeignKey("agent.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("schedule_kind", sa.String(length=16), nullable=False),
        sa.Column("schedule_spec", sa.JSON(none_as_null=True), nullable=False),
        sa.Column("timezone", sa.String(), server_default="UTC", nullable=False),
        sa.Column("needs_network", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("timeout_seconds", sa.Integer(), server_default="60", nullable=False),
        sa.Column("approved_version_id", sa.BigInteger()),
        sa.Column("approved_sha256", sa.String(length=64)),
        _when("tested_at", nullable=True),
        sa.Column("enabled", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("paused_reason", sa.Text()),
        _when("next_run_at", nullable=True),
        _when("last_run_at", nullable=True),
        sa.Column("consecutive_failures", sa.Integer(), server_default="0", nullable=False),
        sa.Column("run_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("wake_count", sa.Integer(), server_default="0", nullable=False),
        _when("created_at"),
        _when("updated_at"),
        sqlite_autoincrement=True)
    op.create_index("ix_script_routine_owner_agent", "script_routine", ["owner_id", "agent_id"])
    op.create_index("ix_script_routine_enabled_next_run_at", "script_routine", ["enabled", "next_run_at"])
    op.create_table(
        "script_routine_version",
        _id(),
        sa.Column("routine_id", sa.BigInteger(), sa.ForeignKey("script_routine.id", ondelete="CASCADE"), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("schedule_kind", sa.String(length=16), nullable=False),
        sa.Column("schedule_spec", sa.JSON(none_as_null=True), nullable=False),
        sa.Column("timezone", sa.String(), nullable=False),
        sa.Column("needs_network", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("timeout_seconds", sa.Integer(), nullable=False),
        sa.Column("script", sa.Text(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("explanation", sa.Text(), server_default="", nullable=False),
        sa.Column("created_by", sa.String(length=16), nullable=False),
        sa.Column("turn_id", sa.BigInteger()),
        sa.Column("thread_id", sa.BigInteger()),
        _when("created_at"),
        _when("approved_at", nullable=True),
        sqlite_autoincrement=True)
    op.create_index("ix_script_routine_version_routine", "script_routine_version", ["routine_id", "status"])
    op.create_table(
        "script_routine_run",
        _id(),
        sa.Column("routine_id", sa.BigInteger(), sa.ForeignKey("script_routine.id", ondelete="CASCADE"), nullable=False),
        sa.Column("trigger", sa.String(length=16), nullable=False),
        sa.Column("state", sa.String(length=16), nullable=False),
        sa.Column("sha256", sa.String(length=64)),
        sa.Column("mechanism", sa.String(length=32)),
        _when("started_at"),
        sa.Column("duration_ms", sa.Integer()),
        sa.Column("exit_code", sa.Integer()),
        sa.Column("output", sa.Text()),
        sa.Column("truncated", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("woke_bot", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("thread_id", sa.BigInteger()),
        sa.Column("notices", sa.Integer(), server_default="0", nullable=False),
        sa.Column("error", sa.Text()),
        sqlite_autoincrement=True)
    op.create_index("ix_script_routine_run_routine", "script_routine_run", ["routine_id", "id"])


def downgrade():
    # Whole tables go, so SQLite needs no table rebuild. Every script routine, version and run is deleted with them.
    op.drop_index("ix_script_routine_run_routine", table_name="script_routine_run")
    op.drop_table("script_routine_run")
    op.drop_index("ix_script_routine_version_routine", table_name="script_routine_version")
    op.drop_table("script_routine_version")
    op.drop_index("ix_script_routine_enabled_next_run_at", table_name="script_routine")
    op.drop_index("ix_script_routine_owner_agent", table_name="script_routine")
    op.drop_table("script_routine")
