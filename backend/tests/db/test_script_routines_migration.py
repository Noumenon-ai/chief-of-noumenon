"""The script routines migration adds three tables to a database that already holds data, and goes back cleanly."""
import sqlite3

from tests.db.sqlite_helpers import run_alembic
from tests.db.test_several_teams_migration import columns, insert

BEFORE = "c3f7a9e2d415"
REVISION = "d4a8b6f3e527"
NEW = {"script_routine", "script_routine_version", "script_routine_run"}
ROUTINE = ("INSERT INTO script_routine (owner_id, agent_id, name, schedule_kind, schedule_spec) "
           "VALUES ('owner', ?, 'Count files', 'interval', '{\"every_minutes\": 30}')")
VERSION = ("INSERT INTO script_routine_version (routine_id, status, name, schedule_kind, schedule_spec, timezone, timeout_seconds, script, "
           "sha256, size_bytes, created_by) VALUES (?, 'approved', 'Count files', 'interval', '{}', 'UTC', 60, 'print(1)', 'abc', 8, 'bot')")
RUN = "INSERT INTO script_routine_run (routine_id, trigger, state) VALUES (?, 'schedule', 'ok')"


def tables(db):
    return {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}


def snapshot(db):
    """Every row of every table that existed before the change."""
    return {name: db.execute(f"SELECT * FROM {name} ORDER BY 1").fetchall()
            for name in sorted(tables(db) - NEW - {"alembic_version", "sqlite_sequence"})}


def populated(path):
    assert run_alembic(path, "upgrade", BEFORE).returncode == 0
    with sqlite3.connect(path) as db:
        team = insert(db, "team", owner_id="owner", name="My team")
        bot = insert(db, "agent", owner_id="owner", name="Analyst", team_id=team)
        other = insert(db, "agent", owner_id="owner", name="Loner")
        thread = insert(db, "thread", owner_id="owner", agent_id=bot, provider="claude")
        insert(db, "routine", owner_id="owner", agent_id=bot, name="Morning", prompt="Report")
        page = db.execute("INSERT INTO page (owner_id, agent_id, title, current_version, size_bytes) VALUES ('owner', ?, 'Report', 1, 2)", (bot,)).lastrowid
        db.execute("INSERT INTO page_version (page_id, version, html, size_bytes, created_by) VALUES (?, 1, 'v1', 2, 'bot')", (page,))
    return {"team": team, "bot": bot, "other": other, "thread": thread}


def test_upgrade_on_a_populated_database_adds_only_the_three_tables(tmp_path):
    path = tmp_path / "scripts.db"
    ids = populated(path)
    with sqlite3.connect(path) as db:
        before, before_tables = snapshot(db), tables(db)
    result = run_alembic(path, "upgrade", REVISION)
    assert result.returncode == 0, result.stderr
    with sqlite3.connect(path) as db:
        assert tables(db) - before_tables == NEW
        assert snapshot(db) == before  # no existing row changed
        assert columns(db, "script_routine") == {
            "id", "owner_id", "agent_id", "name", "schedule_kind", "schedule_spec", "timezone", "needs_network", "timeout_seconds",
            "approved_version_id", "approved_sha256", "tested_at", "enabled", "paused_reason", "next_run_at", "last_run_at",
            "consecutive_failures", "run_count", "wake_count", "created_at", "updated_at"}
        assert columns(db, "script_routine_version") == {
            "id", "routine_id", "status", "name", "schedule_kind", "schedule_spec", "timezone", "needs_network", "timeout_seconds",
            "script", "sha256", "size_bytes", "explanation", "created_by", "turn_id", "thread_id", "created_at", "approved_at"}
        assert columns(db, "script_routine_run") == {
            "id", "routine_id", "trigger", "state", "sha256", "mechanism", "started_at", "duration_ms", "exit_code", "output",
            "truncated", "woke_bot", "thread_id", "notices", "error"}
        assert {row[1] for row in db.execute("PRAGMA index_list(script_routine)")} >= {
            "ix_script_routine_owner_agent", "ix_script_routine_enabled_next_run_at"}
        assert {row[1] for row in db.execute("PRAGMA index_list(script_routine_run)")} >= {"ix_script_routine_run_routine"}
        db.execute("PRAGMA foreign_keys=ON")
        routine = db.execute(ROUTINE, (ids["bot"],)).lastrowid
        db.execute(VERSION, (routine,))
        db.execute(RUN, (routine,))
        # The safe state is the default: not approved, off, no network, nothing counted.
        assert db.execute("SELECT approved_version_id, approved_sha256, tested_at, enabled, needs_network, timeout_seconds, timezone, "
                          "consecutive_failures, run_count, wake_count, created_at IS NOT NULL FROM script_routine").fetchone() == (
            None, None, None, 0, 0, 60, "UTC", 0, 0, 0, 1)
        assert db.execute("SELECT truncated, woke_bot, notices, started_at IS NOT NULL FROM script_routine_run").fetchone() == (0, 0, 0, 1)
        for statement in ("UPDATE script_routine SET enabled = NULL", "UPDATE script_routine SET needs_network = NULL",
                          "UPDATE script_routine_version SET script = NULL", "UPDATE script_routine_version SET sha256 = NULL"):
            try:
                db.execute(statement)
                raise AssertionError("accepted NULL: " + statement)
            except sqlite3.IntegrityError:
                pass
        # No routine without its bot, and no version or run without its routine.
        for statement, values in ((ROUTINE, (987654,)), (VERSION, (987654,)), (RUN, (987654,))):
            try:
                db.execute(statement, values)
                raise AssertionError("the constraint did not hold: " + statement)
            except sqlite3.IntegrityError:
                pass
        # Deleting the bot deletes its script routines, their versions and their runs in the database itself.
        db.execute("UPDATE thread SET agent_id = NULL WHERE agent_id = ?", (ids["bot"],))
        db.execute("DELETE FROM routine WHERE agent_id = ?", (ids["bot"],))
        db.execute("DELETE FROM agent WHERE id = ?", (ids["bot"],))
        for name in sorted(NEW):
            assert db.execute(f"SELECT count(*) FROM {name}").fetchone() == (0,), name


def test_upgrade_then_downgrade_then_upgrade_keeps_everything_else(tmp_path):
    path = tmp_path / "scripts.db"
    ids = populated(path)
    with sqlite3.connect(path) as db:
        before = snapshot(db)
    assert run_alembic(path, "upgrade", REVISION).returncode == 0
    with sqlite3.connect(path) as db:
        routine = db.execute(ROUTINE, (ids["bot"],)).lastrowid
        db.execute(VERSION, (routine,))
        db.execute(RUN, (routine,))
    result = run_alembic(path, "downgrade", BEFORE)
    assert result.returncode == 0, result.stderr
    with sqlite3.connect(path) as db:
        assert not NEW & tables(db)
        assert snapshot(db) == before
        assert db.execute("SELECT version_num FROM alembic_version").fetchall() == [(BEFORE,)]
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        assert not [row for row in db.execute("SELECT name FROM sqlite_master WHERE name LIKE '%script_routine%'")]
    result = run_alembic(path, "upgrade", REVISION)
    assert result.returncode == 0, result.stderr
    with sqlite3.connect(path) as db:
        assert NEW <= tables(db)
        assert db.execute("SELECT count(*) FROM script_routine").fetchone() == (0,)  # the downgrade deleted them; it says so
        assert snapshot(db) == before


def test_the_offline_sql_of_the_migration_is_plain_create_and_drop(tmp_path):
    """The same DDL runs on PostgreSQL: no SQLite-only statement and no table rebuild."""
    up = run_alembic(tmp_path / "unused.db", "upgrade", f"{BEFORE}:{REVISION}", "--sql")
    assert up.returncode == 0, up.stderr
    for name in NEW:
        assert f"CREATE TABLE {name} (" in up.stdout
    assert up.stdout.count("ON DELETE CASCADE") == 3 and "_alembic_tmp" not in up.stdout and "ALTER TABLE" not in up.stdout
    down = run_alembic(tmp_path / "unused.db", "downgrade", f"{REVISION}:{BEFORE}", "--sql")
    assert down.returncode == 0, down.stderr
    assert down.stdout.index("DROP TABLE script_routine_run") < down.stdout.index("DROP TABLE script_routine_version") < down.stdout.index("DROP TABLE script_routine;")
    assert "_alembic_tmp" not in down.stdout
