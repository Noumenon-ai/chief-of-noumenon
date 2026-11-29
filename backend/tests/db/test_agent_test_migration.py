import sqlite3
from tests.db.sqlite_helpers import run_alembic


def test_agent_tests_sqlite_upgrade_downgrade_upgrade(tmp_path):
    path = tmp_path / 'tests.db'
    for command, revision in [('upgrade', 'head'), ('downgrade', '-1'), ('upgrade', 'head')]:
        result = run_alembic(path, command, revision)
        assert result.returncode == 0, result.stderr
        with sqlite3.connect(path) as db:
            exists = db.execute("SELECT name FROM sqlite_master WHERE name='agent_test'").fetchone()
            assert bool(exists) == (command == 'upgrade')
