"""Standing jobs reuse routine runs and task attempts."""
from alembic import op, context
import sqlalchemy as sa

revision = "a8d4c6e0f123"
down_revision = "f7c3b5d9e012"
branch_labels = None
depends_on = None


def _receipt_table(after):
    metadata = sa.MetaData()
    for name in ("work_item", "routine", "routine_run"):
        sa.Table(name, metadata, sa.Column("id", sa.BigInteger(), primary_key=True))
    table = sa.Table("work_item_run", metadata,
        sa.Column("id", sa.BigInteger().with_variant(sa.Integer(), "sqlite"), sa.Identity(always=True), primary_key=True),
        sa.Column("owner_id", sa.String(), nullable=False),
        sa.Column("work_item_id", sa.BigInteger(), sa.ForeignKey("work_item.id"), nullable=False),
        sa.Column("routine_id", sa.BigInteger(), sa.ForeignKey("routine.id"), nullable=after),
        sa.Column("idempotency_key", sa.String(), nullable=False),
        sa.Column("attempt", sa.Integer(), nullable=False),
        sa.Column("cancelled_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("work_item_id", "idempotency_key"), sa.UniqueConstraint("work_item_id", "attempt"),
        sa.UniqueConstraint("routine_id"), sqlite_autoincrement=True)
    if after:
        table.append_column(sa.Column("role_run_id", sa.BigInteger(), sa.ForeignKey("routine_run.id", name="fk_work_item_role_run")))
    return table


def upgrade():
    op.create_table("agent_role",
        sa.Column("agent_id", sa.BigInteger(), sa.ForeignKey("agent.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("owner_id", sa.String(), nullable=False),
        sa.Column("config", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
        sa.Column("checkin_id", sa.BigInteger(), sa.ForeignKey("routine.id"), nullable=False, unique=True),
        sa.Column("report_id", sa.BigInteger(), sa.ForeignKey("routine.id"), nullable=False, unique=True),
        sa.Column("report_thread_id", sa.BigInteger(), sa.ForeignKey("thread.id", ondelete="SET NULL")),
        sa.Column("last_report_at", sa.DateTime(timezone=True)))
    with op.batch_alter_table("work_item_run", copy_from=_receipt_table(False) if context.is_offline_mode() else None, table_kwargs={"sqlite_autoincrement": True}) as batch:
        batch.alter_column("routine_id", existing_type=sa.BigInteger(), nullable=True)
        batch.add_column(sa.Column("role_run_id", sa.BigInteger(), sa.ForeignKey("routine_run.id", name="fk_work_item_role_run")))


def downgrade():
    role_ids = list(op.get_bind().execute(sa.text("SELECT checkin_id, report_id FROM agent_role")))
    # Remove only role attempts, retaining task events and conversations.
    op.execute("UPDATE work_item_event SET receipt_id = NULL WHERE receipt_id IN (SELECT id FROM work_item_run WHERE role_run_id IS NOT NULL)")
    op.execute("DELETE FROM work_item_run WHERE role_run_id IS NOT NULL")
    with op.batch_alter_table("work_item_run", copy_from=_receipt_table(True) if context.is_offline_mode() else None, table_kwargs={"sqlite_autoincrement": True}) as batch:
        batch.drop_column("role_run_id")
        batch.alter_column("routine_id", existing_type=sa.BigInteger(), nullable=False)
    op.execute("DELETE FROM routine_run WHERE routine_id IN (SELECT checkin_id FROM agent_role UNION SELECT report_id FROM agent_role)")
    op.execute("UPDATE routine SET paused = true, next_run_at = NULL WHERE id IN (SELECT checkin_id FROM agent_role UNION SELECT report_id FROM agent_role)")
    op.drop_table("agent_role")
    for checkin_id, report_id in role_ids:
        op.get_bind().execute(sa.text("DELETE FROM routine WHERE id IN (:checkin, :report)"), {"checkin": checkin_id, "report": report_id})
