import sqlite3
from tests.db.sqlite_helpers import run_alembic


def test_browser_controls_sqlite_roundtrip_preserves_agent_and_thread(tmp_path):
    path = tmp_path / 'browser.db'
    assert run_alembic(path, 'upgrade', 'c4e8f2a6b109').returncode == 0
    with sqlite3.connect(path) as db:
        db.execute("INSERT INTO agent (owner_id, name) VALUES ('o', 'bot')")
        db.execute("INSERT INTO thread (owner_id, provider) VALUES ('o', 'claude')")
    for direction, revision in [('upgrade', 'd5f9a3b7c210'), ('downgrade', 'c4e8f2a6b109'), ('upgrade', 'd5f9a3b7c210')]:
        result = run_alembic(path, direction, revision)
        assert result.returncode == 0, result.stderr
        with sqlite3.connect(path) as db:
            assert db.execute('SELECT name FROM agent').fetchall() == [('bot',)]
            assert db.execute('SELECT provider FROM thread').fetchall() == [('claude',)]
            assert ('local_browser_enabled' in {r[1] for r in db.execute('PRAGMA table_info(agent)')}) == (direction == 'upgrade')
            assert ('browser_origins' in {r[1] for r in db.execute('PRAGMA table_info(thread)')}) == (direction == 'upgrade')
            if direction == 'upgrade':
                assert db.execute('SELECT local_browser_enabled FROM agent').fetchall() == [(0,)]
                assert db.execute('SELECT browser_origins FROM thread').fetchall() == [(None,)]
