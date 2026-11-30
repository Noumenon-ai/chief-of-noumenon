import sqlite3
from tests.db.sqlite_helpers import run_alembic


def test_attention_sqlite_upgrade_downgrade_upgrade(tmp_path):
    path = tmp_path / 'attention.db'
    tables = {'owner_activity', 'push_subscription', 'push_delivery'}
    for command, revision in (('upgrade','head'), ('downgrade','e6b2a4c8d901'), ('upgrade','head')):
        result = run_alembic(path, command, revision)
        assert result.returncode == 0, result.stderr
        with sqlite3.connect(path) as db:
            names = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            assert (tables <= names) if command == 'upgrade' else not tables.intersection(names)
            assert not db.execute('PRAGMA foreign_key_check').fetchall()
