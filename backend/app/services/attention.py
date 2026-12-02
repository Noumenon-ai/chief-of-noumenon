"""Deterministic activity windows. No prompts, transcripts or model calls."""
from collections import Counter
from datetime import UTC, datetime, timedelta
from sqlalchemy import select
from app.db.models import AuthSession, Agent, AgentJob, AgentTest, Approval, Notification, Routine, RoutineRun, Thread, Turn, WorkspaceJob
from app.db.models.attention import OwnerActivity
from app.db.transactions import begin_write
from app.services import chief_preferences

DEFAULTS = dict(away_minutes=30, vapid_subject='mailto:owner@localhost', urgent_bypass=False,
                approval=True, job_plan=True, job_result=True, routine_failed=True,
                routine_needs_input=True, routine_success=False, test_finished=True,
                delegated_finished=True, reminder=True, inbox_urgent=True)
NEEDS_OWNER = {'approval', 'job_plan', 'routine_needs_input', 'needs_input', 'routine_failed', 'inbox_urgent'}


async def preferences(db, owner):
    from app.db.models import AppSetting
    row = await db.get(AppSetting, chief_preferences.key(owner, 'attention'))
    return DEFAULTS | (row.value_json if row else {})


async def activity(db, owner, session_id, now=None):
    """Only the explicit foreground UI activity request calls this, never polling."""
    now = now or datetime.now(UTC)
    await begin_write(db)
    await db.scalar(select(AuthSession).where(AuthSession.id == session_id).with_for_update())
    row = await db.scalar(select(OwnerActivity).where(OwnerActivity.session_id == session_id).with_for_update())
    if row is None:
        row = OwnerActivity(session_id=session_id, owner_id=owner, last_activity_at=now, dismissed=False)
        db.add(row)
    elif row.owner_id == owner:
        options = await preferences(db, owner)
        if now - row.last_activity_at >= timedelta(minutes=options['away_minutes']):
            row.away_since, row.away_until, row.dismissed = row.last_activity_at, now, False
        row.last_activity_at = now
    await db.commit()


async def events(db, owner, since, until, *, admin):
    """Read committed outcomes and notifications; restricted devices see owned threads only.

    Event keys are stable across polling/restarts. Notification bodies and source
    prompts/results are deliberately never read into an event or a push payload.
    """
    threads = {t.id: t for t in await db.scalars(select(Thread).where(Thread.owner_id == owner))}
    agents = list(await db.scalars(select(Agent).where(Agent.owner_id == owner)))
    bots = {a.id: a.name for a in agents}
    # Every event names the team of its bot, so one list covers all teams.
    from app.team.service import team_names
    names = await team_names(db, owner)
    bot_team = {a.id: a.team_id for a in agents if a.team_id in names}
    items = []

    def add(key, kind, at, thread_id=None, agent_id=None, status=None, url=None, title=None):
        if at is None or not since < at <= until:
            return
        thread = threads.get(thread_id)
        # Stale/deleted/foreign links cannot expose information to a chat device.
        if not admin and thread is None:
            return
        if thread_id and thread is None:
            thread_id = None
        actor = agent_id or (thread.agent_id if thread else None)
        team_id = bot_team.get(actor)
        items.append(dict(key=key, kind=kind, at=at.isoformat(), thread_id=thread_id,
                          bot=bots.get(actor, ''), team_id=team_id, team=names.get(team_id),
                          status=status or kind, needs_owner=kind in NEEDS_OWNER,
                          title=title, url=(url or f'/chat?thread={thread_id}') if thread_id else '/notifications/'))

    jobs = await db.scalars(select(WorkspaceJob).where(WorkspaceJob.owner_id == owner))
    for job in jobs:
        if job.status == 'waiting_for_approval':
            turn = await db.get(Turn, job.turn_id) if job.turn_id else None
            add(f'job:{job.id}:plan:{job.turn_id}', 'job_plan', turn.finished_at if turn else job.created_at,
                job.thread_id, job.agent_id, 'waiting_for_approval')
        if job.finished_at or job.status == 'failed':
            turn = await db.get(Turn, job.turn_id) if job.turn_id else None
            add(f'job:{job.id}:result', 'job_result', job.finished_at or (turn.finished_at if turn else job.created_at), job.thread_id, job.agent_id,
                'failed' if job.status == 'failed' or job.outcome in ('failed', 'interrupted') else 'finished')
    runs = await db.execute(select(RoutineRun, Routine.agent_id).join(Routine).where(Routine.owner_id == owner))
    run_ids = set()
    routine_agents = {}
    for run, agent in runs:
        run_ids.add(run.id)
        routine_agents[run.routine_id] = agent
        kind = ('routine_needs_input' if run.state == 'needs_input' else 'routine_success' if run.state == 'completed' else 'routine_failed')
        at = run.waiting_since if run.state == 'needs_input' else run.finished_at
        if run.state in ('missed', 'skipped', 'interrupted', 'failed', 'completed', 'needs_input'):
            add(f'run:{run.id}:{run.state}', kind, at or run.created_at, run.thread_id, agent, run.state)
    for job in await db.scalars(select(AgentJob).where(AgentJob.owner_id == owner, AgentJob.finished_at.is_not(None), AgentJob.kind == 'job')):
        add(f'delegated:{job.id}', 'delegated_finished', job.finished_at, job.assignee_thread_id or job.requester_thread_id,
            job.assignee_agent_id, job.status)
    for test in await db.scalars(select(AgentTest).where(AgentTest.owner_id == owner, AgentTest.finished_at.is_not(None))):
        add(f'test:{test.id}', 'test_finished', test.finished_at, test.thread_id or test.lead_thread_id, test.agent_id, test.status)
    for approval in await db.scalars(select(Approval).join(Thread).where(Thread.owner_id == owner, Approval.status == 'pending')):
        add(f'approval:{approval.id}', 'approval', approval.created_at, approval.thread_id)
    for notice in await db.scalars(select(Notification).where(Notification.owner_id == owner, Notification.created_at > since, Notification.created_at <= until)):
        if notice.run_id in run_ids and notice.kind.startswith('routine_'):
            continue
        kind = 'reminder' if notice.kind in ('task_due', 'reminder') else notice.kind
        add(f'notice:{notice.id}', kind, notice.created_at, notice.thread_id, routine_agents.get(notice.routine_id), title=notice.title)
    # Attention groups first, then kinds by newest event, newest first within a kind.
    newest = {kind: max(i['at'] for i in items if i['kind'] == kind) for kind in {i['kind'] for i in items}}
    return sorted(items, key=lambda i: (i['needs_owner'], newest[i['kind']], i['kind'], i['at'], i['key']), reverse=True)


async def summary(db, owner, session_id, *, admin, history=False):
    row = await db.get(OwnerActivity, session_id)
    if not row or row.owner_id != owner or not row.away_since or (row.dismissed and not history):
        return dict(items=[], total=0, more=0, counts={})
    items = await events(db, owner, row.away_since, row.away_until, admin=admin)
    return dict(items=items[:50], total=len(items), more=max(0, len(items)-50),
                counts=dict(Counter(i['kind'] for i in items)), since=row.away_since, until=row.away_until)
