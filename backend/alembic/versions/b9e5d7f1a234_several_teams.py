"""Several teams per owner, each with its own chief.

The one-team-per-owner index goes; a team gets a display position, and jobs and
rooms record the team they belong to. The existing team becomes the first team
and keeps every member, job, room, event and setup request.

Revision ID: b9e5d7f1a234
Revises: a8d4c6e0f123
"""
from alembic import context, op
import sqlalchemy as sa

revision = "b9e5d7f1a234"
down_revision = "a8d4c6e0f123"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_index("uq_team_owner", table_name="team")
    op.add_column("team", sa.Column("position", sa.Integer(), nullable=False, server_default="0"))
    op.create_index("ix_team_owner", "team", ["owner_id", "position"], unique=False)
    op.add_column("agent_job", sa.Column("team_id", sa.BigInteger(), nullable=True))
    op.create_index("ix_agent_job_team", "agent_job", ["owner_id", "team_id"], unique=False)
    op.add_column("room", sa.Column("team_id", sa.BigInteger(), nullable=True))
    # Until now an owner had at most one team, so each subquery finds one row or none.
    op.execute("UPDATE agent_job SET team_id = (SELECT team.id FROM team WHERE team.owner_id = agent_job.owner_id)")
    # A room with a live member of the team belongs to it; a room of team-less bots stays without one.
    op.execute(
        "UPDATE room SET team_id = (SELECT team.id FROM team WHERE team.owner_id = room.owner_id) "
        "WHERE EXISTS (SELECT 1 FROM room_member JOIN agent ON agent.id = room_member.agent_id "
        "WHERE room_member.room_id = room.id AND room_member.removed_at IS NULL AND agent.team_id IS NOT NULL)")


def downgrade():
    if not context.is_offline_mode():
        crowded = op.get_bind().execute(sa.text(
            "SELECT count(*) FROM (SELECT owner_id FROM team GROUP BY owner_id HAVING count(*) > 1) AS crowded")).scalar()
        if crowded:
            # The older schema allows one team per owner. Refuse rather than drop teams.
            raise RuntimeError(
                "Cannot downgrade below b9e5d7f1a234: more than one team exists for an owner. "
                "Delete the extra teams (move their bots out first) and run the downgrade again. Nothing was changed.")
    # Plain DROP COLUMN (after the indexes on them): rebuilding these tables would lose
    # their partial indexes and trip the foreign keys that point at them.
    op.drop_column("room", "team_id")
    op.drop_index("ix_agent_job_team", table_name="agent_job")
    op.drop_column("agent_job", "team_id")
    op.drop_index("ix_team_owner", table_name="team")
    op.drop_column("team", "position")
    op.create_index("uq_team_owner", "team", ["owner_id"], unique=True)
