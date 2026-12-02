"""The upgrade to several teams keeps an existing team whole, and the way back
refuses to drop a team."""
import sqlite3

from tests.db.sqlite_helpers import run_alembic

BEFORE = "a8d4c6e0f123"
REVISION = "b9e5d7f1a234"


def columns(db, table):
    return {row[1] for row in db.execute(f"PRAGMA table_info({table})")}


def indexes(db, table):
    return {row[1]: bool(row[2]) for row in db.execute(f"PRAGMA index_list({table})")}


def insert(db, table, **values):
    """Insert one row, filling the other NOT NULL columns that have no default."""
    for _, name, kind, notnull, default, primary in db.execute(f"PRAGMA table_info({table})").fetchall():
        if notnull and default is None and not primary and name not in values:
            values[name] = 0 if "INT" in kind.upper() or "BOOL" in kind.upper() else "{}" if "JSON" in kind.upper() else "x"
    names = ", ".join(values)
    marks = ", ".join("?" for _ in values)
    return db.execute(f"INSERT INTO {table} ({names}) VALUES ({marks})", list(values.values())).lastrowid


def one_team(path):
    """A database from before the change: one team with a lead, a specialist, a
    bot in no team, a job, rooms, an event and a setup request."""
    assert run_alembic(path, "upgrade", BEFORE).returncode == 0
    with sqlite3.connect(path) as db:
        assert indexes(db, "team") == {"uq_team_owner": True}
        team = insert(db, "team", owner_id="owner", name="My team")
        lead = insert(db, "agent", owner_id="owner", name="Chief", team_id=team)
        worker = insert(db, "agent", owner_id="owner", name="Inbox", team_id=team)
        loner = insert(db, "agent", owner_id="owner", name="Loner")
        db.execute("UPDATE team SET lead_agent_id = ? WHERE id = ?", (lead, team))
        job = insert(db, "agent_job", owner_id="owner", requester_agent_id=lead, requester_thread_id=1, requester_turn_id=1,
                     assignee_agent_id=worker, brief="Sort the mail", brief_hash="h", status="completed", result="done")
        insert(db, "agent_job_event", job_id=job, kind="settled", detail="{}")
        room = insert(db, "room", owner_id="owner", name="Desk", thread_id=1)
        insert(db, "room_member", room_id=room, agent_id=lead)
        insert(db, "room_member", room_id=room, agent_id=worker)
        alone = insert(db, "room", owner_id="owner", name="Solo room", thread_id=2)
        insert(db, "room_member", room_id=alone, agent_id=loner)
        left = insert(db, "room", owner_id="owner", name="Left room", thread_id=3)
        insert(db, "room_member", room_id=left, agent_id=worker, removed_at="2026-11-01 00:00:00")
        insert(db, "room_member", room_id=left, agent_id=loner)
        insert(db, "team_event", owner_id="owner", team_id=team, kind="lead_set", agent_id=lead, data="{}")
        insert(db, "team_setup_request", owner_id="owner", team_id=team, lead_agent_id=lead, request_id="r1", plan="{}", result="{}", undo="{}")
        # Another owner with a team and no rooms or jobs.
        other = insert(db, "team", owner_id="other", name="Theirs")
        insert(db, "agent_job", owner_id="nobody", requester_agent_id=1, requester_thread_id=1, requester_turn_id=1,
               assignee_agent_id=1, brief="orphan", brief_hash="o")
    return {"team": team, "lead": lead, "worker": worker, "loner": loner, "job": job, "room": room, "alone": alone, "left": left, "other": other}


def test_upgrade_keeps_the_existing_team_its_members_jobs_and_rooms(tmp_path):
    path = tmp_path / "teams.db"
    ids = one_team(path)
    result = run_alembic(path, "upgrade", "head")
    assert result.returncode == 0, result.stderr
    with sqlite3.connect(path) as db:
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        assert indexes(db, "team") == {"ix_team_owner": False}
        assert db.execute("SELECT id, owner_id, name, lead_agent_id, position FROM team ORDER BY id").fetchall() == [
            (ids["team"], "owner", "My team", ids["lead"], 0), (ids["other"], "other", "Theirs", None, 0)]
        assert db.execute("SELECT name, team_id FROM agent ORDER BY id").fetchall() == [
            ("Chief", ids["team"]), ("Inbox", ids["team"]), ("Loner", None)]
        # The job joins the owner's one team; a job whose owner has no team stays unassigned.
        assert db.execute("SELECT brief, status, result, team_id FROM agent_job ORDER BY id").fetchall() == [
            ("Sort the mail", "completed", "done", ids["team"]), ("orphan", "queued", None, None)]
        assert db.execute("SELECT count(*) FROM agent_job_event").fetchone() == (1,)
        # A room with a live team member is the team's; a room of team-less bots is not.
        assert db.execute("SELECT name, team_id FROM room ORDER BY id").fetchall() == [
            ("Desk", ids["team"]), ("Solo room", None), ("Left room", None)]
        assert db.execute("SELECT count(*) FROM room_member").fetchone() == (5,)
        assert db.execute("SELECT team_id, kind FROM team_event").fetchall() == [(ids["team"], "lead_set")]
        assert db.execute("SELECT team_id, request_id FROM team_setup_request").fetchall() == [(ids["team"], "r1")]
        # A second team for the same owner is now possible.
        db.execute("INSERT INTO team (owner_id, name, position) VALUES ('owner', 'Instagram', 1)")
        assert db.execute("SELECT count(*) FROM team WHERE owner_id = 'owner'").fetchone() == (2,)


def test_upgrade_then_downgrade_on_a_single_team_database(tmp_path):
    path = tmp_path / "roundtrip.db"
    ids = one_team(path)
    for arguments in (("upgrade", "head"), ("downgrade", BEFORE)):
        result = run_alembic(path, *arguments)
        assert result.returncode == 0, result.stderr
    with sqlite3.connect(path) as db:
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        assert db.execute("SELECT version_num FROM alembic_version").fetchall() == [(BEFORE,)]
        assert indexes(db, "team") == {"uq_team_owner": True}
        assert "position" not in columns(db, "team") and "team_id" not in columns(db, "room") and "team_id" not in columns(db, "agent_job")
        assert "ix_agent_job_team" not in indexes(db, "agent_job")
        # The partial index on room names survived the plain column drop.
        assert "uq_room_owner_name_live" in indexes(db, "room")
        assert db.execute("SELECT id, name, lead_agent_id FROM team ORDER BY id").fetchall() == [
            (ids["team"], "My team", ids["lead"]), (ids["other"], "Theirs", None)]
        assert db.execute("SELECT name, team_id FROM agent ORDER BY id").fetchall() == [
            ("Chief", ids["team"]), ("Inbox", ids["team"]), ("Loner", None)]
        assert db.execute("SELECT brief, result FROM agent_job ORDER BY id").fetchall() == [("Sort the mail", "done"), ("orphan", None)]
        assert db.execute("SELECT name FROM room ORDER BY id").fetchall() == [("Desk",), ("Solo room",), ("Left room",)]
        assert db.execute("SELECT count(*) FROM room_member").fetchone() == (5,)
        assert db.execute("SELECT count(*) FROM team_event").fetchone() == (1,)
        assert db.execute("SELECT count(*) FROM team_setup_request").fetchone() == (1,)
        # One team per owner is enforced again.
        try:
            db.execute("INSERT INTO team (owner_id, name) VALUES ('owner', 'Second')")
        except sqlite3.IntegrityError:
            pass
        else:
            raise AssertionError("a second team was accepted after the downgrade")
    assert run_alembic(path, "upgrade", "head").returncode == 0


def test_downgrade_refuses_when_an_owner_has_more_than_one_team(tmp_path):
    path = tmp_path / "crowded.db"
    ids = one_team(path)
    assert run_alembic(path, "upgrade", "head").returncode == 0
    with sqlite3.connect(path) as db:
        second = db.execute("INSERT INTO team (owner_id, name, position) VALUES ('owner', 'Instagram', 1)").lastrowid
        db.execute("UPDATE agent SET team_id = ? WHERE id = ?", (second, ids["loner"]))
        db.execute("UPDATE room SET team_id = ? WHERE id = ?", (second, ids["alone"]))
    result = run_alembic(path, "downgrade", BEFORE)
    assert result.returncode != 0
    assert "more than one team exists" in result.stderr and "Nothing was changed" in result.stderr
    with sqlite3.connect(path) as db:
        # Nothing was dropped or rewritten: still at the new revision with both teams.
        assert db.execute("SELECT version_num FROM alembic_version").fetchall() == [(REVISION,)]
        assert db.execute("SELECT name, position FROM team WHERE owner_id = 'owner' ORDER BY position").fetchall() == [("My team", 0), ("Instagram", 1)]
        assert {"position"} <= columns(db, "team") and "team_id" in columns(db, "room") and "team_id" in columns(db, "agent_job")
        assert db.execute("SELECT team_id FROM agent WHERE id = ?", (ids["loner"],)).fetchone() == (second,)
        assert db.execute("SELECT team_id FROM room WHERE id = ?", (ids["alone"],)).fetchone() == (second,)
        assert indexes(db, "team") == {"ix_team_owner": False}
        # Once the extra team is gone the downgrade goes through.
        db.execute("UPDATE agent SET team_id = NULL WHERE id = ?", (ids["loner"],))
        db.execute("DELETE FROM team WHERE id = ?", (second,))
    result = run_alembic(path, "downgrade", BEFORE)
    assert result.returncode == 0, result.stderr
