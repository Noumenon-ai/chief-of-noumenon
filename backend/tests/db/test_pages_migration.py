"""The pages migration adds two tables to a database that already holds data, and goes back cleanly."""
import sqlite3

from tests.db.sqlite_helpers import run_alembic
from tests.db.test_several_teams_migration import columns, insert

BEFORE = "b9e5d7f1a234"
REVISION = "c3f7a9e2d415"


def tables(db):
    return {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}


def snapshot(db):
    """Every row of every table that existed before the change."""
    return {name: db.execute(f"SELECT * FROM {name} ORDER BY 1").fetchall()
            for name in sorted(tables(db) - {"page", "page_version", "alembic_version", "sqlite_sequence"})}


def populated(path):
    assert run_alembic(path, "upgrade", BEFORE).returncode == 0
    with sqlite3.connect(path) as db:
        team = insert(db, "team", owner_id="owner", name="My team")
        bot = insert(db, "agent", owner_id="owner", name="Analyst", team_id=team)
        other = insert(db, "agent", owner_id="owner", name="Loner")
        thread = insert(db, "thread", owner_id="owner", agent_id=bot, provider="claude")
        insert(db, "routine", owner_id="owner", agent_id=bot, name="Morning", prompt="Report")
    return {"team": team, "bot": bot, "other": other, "thread": thread}


def test_upgrade_on_a_populated_database_adds_only_the_two_tables(tmp_path):
    path = tmp_path / "pages.db"
    ids = populated(path)
    with sqlite3.connect(path) as db:
        before, before_tables = snapshot(db), tables(db)
    result = run_alembic(path, "upgrade", REVISION)
    assert result.returncode == 0, result.stderr
    with sqlite3.connect(path) as db:
        assert tables(db) - before_tables == {"page", "page_version"}
        assert snapshot(db) == before  # no existing row changed
        assert columns(db, "page") == {"id", "owner_id", "agent_id", "title", "current_version", "size_bytes", "interactive",
                                       "thread_id", "created_at", "updated_at"}
        assert columns(db, "page_version") == {"id", "page_id", "version", "html", "size_bytes", "created_by", "turn_id",
                                               "restored_from", "created_at"}
        assert {row[1] for row in db.execute("PRAGMA index_list(page)")} >= {"ix_page_owner_agent"}
        db.execute("PRAGMA foreign_keys=ON")
        page = db.execute("INSERT INTO page (owner_id, agent_id, title, current_version, size_bytes) VALUES ('owner', ?, 'Report', 1, 2)",
                          (ids["bot"],)).lastrowid
        db.execute("INSERT INTO page_version (page_id, version, html, size_bytes, created_by) VALUES (?, 1, 'v1', 2, 'bot')", (page,))
        assert db.execute("SELECT created_at IS NOT NULL, updated_at IS NOT NULL FROM page").fetchone() == (1, 1)
        # Scripts are off unless the owner turned them on: the column is never empty and defaults to off.
        assert db.execute("SELECT interactive FROM page").fetchone() == (0,)
        try:
            db.execute("UPDATE page SET interactive = NULL")
            raise AssertionError("interactive accepted NULL")
        except sqlite3.IntegrityError:
            pass
        # One row per page and version number, and no version or page without its parent.
        for statement, values in (("INSERT INTO page_version (page_id, version, html, size_bytes, created_by) VALUES (?, 1, 'x', 1, 'bot')", (page,)),
                                  ("INSERT INTO page_version (page_id, version, html, size_bytes, created_by) VALUES (987654, 1, 'x', 1, 'bot')", ()),
                                  ("INSERT INTO page (owner_id, agent_id, title, current_version, size_bytes) VALUES ('owner', 987654, 'T', 1, 1)", ())):
            try:
                db.execute(statement, values)
                raise AssertionError("the constraint did not hold: " + statement)
            except sqlite3.IntegrityError:
                pass
        # Deleting the bot deletes its pages and their versions in the database itself.
        db.execute("UPDATE thread SET agent_id = NULL WHERE agent_id = ?", (ids["bot"],))
        db.execute("DELETE FROM routine WHERE agent_id = ?", (ids["bot"],))
        db.execute("DELETE FROM agent WHERE id = ?", (ids["bot"],))
        assert db.execute("SELECT count(*) FROM page").fetchone() == (0,)
        assert db.execute("SELECT count(*) FROM page_version").fetchone() == (0,)


def test_upgrade_then_downgrade_then_upgrade_keeps_everything_else(tmp_path):
    path = tmp_path / "pages.db"
    ids = populated(path)
    with sqlite3.connect(path) as db:
        before = snapshot(db)
    assert run_alembic(path, "upgrade", REVISION).returncode == 0
    with sqlite3.connect(path) as db:
        page = db.execute("INSERT INTO page (owner_id, agent_id, title, current_version, size_bytes) VALUES ('owner', ?, 'Report', 1, 2)",
                          (ids["bot"],)).lastrowid
        db.execute("INSERT INTO page_version (page_id, version, html, size_bytes, created_by) VALUES (?, 1, 'v1', 2, 'bot')", (page,))
    result = run_alembic(path, "downgrade", BEFORE)
    assert result.returncode == 0, result.stderr
    with sqlite3.connect(path) as db:
        assert not {"page", "page_version"} & tables(db)
        assert snapshot(db) == before
        assert db.execute("SELECT version_num FROM alembic_version").fetchall() == [(BEFORE,)]
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        assert not [row for row in db.execute("SELECT name FROM sqlite_master WHERE name LIKE '%page%'")]
    result = run_alembic(path, "upgrade", REVISION)
    assert result.returncode == 0, result.stderr
    with sqlite3.connect(path) as db:
        assert {"page", "page_version"} <= tables(db)
        assert db.execute("SELECT count(*) FROM page").fetchone() == (0,)  # the downgrade deleted the pages; it says so
        assert snapshot(db) == before


def test_the_offline_sql_of_the_migration_is_plain_create_and_drop(tmp_path):
    """The same DDL runs on PostgreSQL: no SQLite-only statement and no table rebuild."""
    up = run_alembic(tmp_path / "unused.db", "upgrade", f"{BEFORE}:{REVISION}", "--sql")
    assert up.returncode == 0, up.stderr
    assert "CREATE TABLE page (" in up.stdout and "CREATE TABLE page_version (" in up.stdout
    assert "interactive BOOLEAN DEFAULT" in up.stdout and "NOT NULL" in up.stdout.split("interactive BOOLEAN", 1)[1].split(",", 1)[0]
    assert "ON DELETE CASCADE" in up.stdout and "_alembic_tmp" not in up.stdout and "ALTER TABLE" not in up.stdout
    down = run_alembic(tmp_path / "unused.db", "downgrade", f"{REVISION}:{BEFORE}", "--sql")
    assert down.returncode == 0, down.stderr
    assert down.stdout.index("DROP TABLE page_version") < down.stdout.index("DROP TABLE page;")
    assert "_alembic_tmp" not in down.stdout
