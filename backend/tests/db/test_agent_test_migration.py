import sqlite3
from tests.db.sqlite_helpers import run_alembic


def test_agent_tests_sqlite_upgrade_downgrade_upgrade(tmp_path):
    path = tmp_path / 'tests.db'
    # Exercise this feature's exact boundary even when later revisions exist.
    for command, revision in [('upgrade', 'e6b2a4c8d901'), ('downgrade', 'd5f9a3b7c210'), ('upgrade', 'e6b2a4c8d901')]:
        result = run_alembic(path, command, revision)
        assert result.returncode == 0, result.stderr
        with sqlite3.connect(path) as db:
            exists = db.execute("SELECT name FROM sqlite_master WHERE name='agent_test'").fetchone()
            assert bool(exists) == (command == 'upgrade')
