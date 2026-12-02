import sqlite3
from tests.db.sqlite_helpers import run_alembic


def test_roles_migration_sqlite_roundtrip(tmp_path):
    path = tmp_path / "roles.db"
    for arguments in [("upgrade", "head"), ("downgrade", "f7c3b5d9e012"), ("upgrade", "head")]:
        result = run_alembic(path, *arguments)
        assert result.returncode == 0, result.stderr
    with sqlite3.connect(path) as db:
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        assert db.execute("SELECT count(*) FROM agent_role").fetchone() == (0,)


async def test_populated_role_downgrade_preserves_task_notes(tmp_path, monkeypatch):
    from sqlalchemy.ext.asyncio import async_sessionmaker
    from sqlalchemy import select
    from app.core.config import settings
    from app.db.engine import create_app_async_engine
    from app.db.models import Agent, RoutineRun, WorkItemRun, WorkItemEvent
    from app.schemas.agent_role import RoleConfig
    from app.services import agent_roles
    path = tmp_path / "populated.db"
    assert run_alembic(path, "upgrade", "head").returncode == 0
    monkeypatch.setattr(settings, "DATABASE_BACKEND", "sqlite")
    monkeypatch.setattr(settings, "SQLITE_PATH", str(path))
    engine = create_app_async_engine()
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            agent = Agent(owner_id="migration", name="Builder")
            db.add(agent)
            await db.commit()
            role = await agent_roles.save(db, "migration", agent.id, RoleConfig(title="Builder").model_dump())
            item = await agent_roles.add_todo(db, "migration", agent.id, "Keep this task")
            run = RoutineRun(routine_id=role.checkin_id, trigger="schedule", state="interrupted")
            db.add(run)
            await db.flush()
            receipt = WorkItemRun(owner_id="migration", work_item_id=item.id, role_run_id=run.id, idempotency_key="PRIVATE_MARKER", attempt=1)
            db.add(receipt)
            await db.flush()
            db.add(WorkItemEvent(owner_id="migration", work_item_id=item.id, receipt_id=receipt.id, kind="job_progress", actor="role", detail="Keep this note"))
            await db.commit()
    finally:
        await engine.dispose()
    result = run_alembic(path, "downgrade", "f7c3b5d9e012")
    assert result.returncode == 0, result.stderr
    with sqlite3.connect(path) as db:
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        assert db.execute("SELECT count(*) FROM routine").fetchone() == (0,)
        assert db.execute("SELECT detail, receipt_id FROM work_item_event WHERE kind = 'job_progress'").fetchone() == ("Keep this note", None)
        assert db.execute("SELECT title FROM work_item").fetchone() == ("Keep this task",)
    assert run_alembic(path, "upgrade", "head").returncode == 0
