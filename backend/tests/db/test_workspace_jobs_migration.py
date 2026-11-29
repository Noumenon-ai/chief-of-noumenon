import sqlite3
from tests.db.sqlite_helpers import run_alembic


def test_jobs_sqlite_upgrade_downgrade_upgrade(tmp_path):
    path = tmp_path / "jobs.db"
    for command, revision in (("upgrade", "c4e8f2a6b109"), ("downgrade", "b8c1d4e7f206"), ("upgrade", "c4e8f2a6b109")):
        result = run_alembic(path, command, revision)
        assert result.returncode == 0, result.stderr
        with sqlite3.connect(path) as db:
            exists = db.execute("SELECT name FROM sqlite_master WHERE name='workspace_job'").fetchone()
            assert bool(exists) == (command == "upgrade")
