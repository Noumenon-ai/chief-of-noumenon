"""Delete an agent and everything that goes with it, the same way for the
person's delete button and for an approved lead proposal."""
from app.services import agent_memory, agent_skills, agent_store as store, onboarding


async def remove_agent(rt, agent_id: int) -> None:
    """Raises agent_store.AgentNotFound. Conversations stay, unlinked; notes, skills and
    the agent's computer go; the project folder never does."""
    from app.routers.local_browser_settings import stop_browser
    await stop_browser(rt, agent_id, clear=True)
    from app.db.models import AgentRole
    from app.services import agent_roles
    from app.services.routine_service import RoutineScheduler
    async with rt.session() as db:
        role = await db.get(AgentRole, agent_id)
        if role is not None and role.owner_id == rt.owner_id:
            # Close admissions before stopping the running conversation.
            await agent_roles.set_state(db, rt.owner_id, agent_id, "off")
    await agent_roles.stop_active(RoutineScheduler(rt), agent_id)
    async with rt.session() as db:
        await store.delete_agent(db, agent_id)
    async with rt.session() as db:
        await onboarding.reopen_after_last_agent_deleted(db, rt.owner_id)
    rt.capture.drop_agent(agent_id)
    agent_memory.remove_memory(agent_id)
    agent_skills.remove_all(agent_id)
    # If Docker is not answering, the computer's removal finishes later.
    try:
        await rt.computers.mark_agent_deleted(agent_id)
    except Exception:  # noqa: BLE001
        pass
