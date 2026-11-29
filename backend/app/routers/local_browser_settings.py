"""Owner controls for the existing local Chromium broker."""
import asyncio
import fcntl
import shutil
import sys

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import app_settings
from app.core.config import settings
from app.db.session import get_db
from app.computers import local_browser, local_browser_guard as guard, screen
from app.routers.folders import require_owner
from app.routers.settings import SettingChange
from app.routers.computers import _agent_or_404, get_runtime
from app.services.thread_runtime import ThreadRuntime

router = APIRouter(tags=['Local browser'], dependencies=[Depends(require_owner)])


async def availability():
    if settings.HOST_EXECUTION_DISABLED:
        return 'Browser access is unavailable on a hosted control plane.'
    if getattr(sys, 'frozen', False) or not local_browser.broker_path().is_file():
        return 'This installation does not include the browser broker.'
    if not await asyncio.to_thread(local_browser.find_chrome):
        return 'Chrome or Chromium was not found on this computer. Install Google Chrome or your distribution’s Chromium. Playwright’s own browser download is not used by default.'
    if not local_browser.runtime_available():
        return 'The Python Playwright browser runtime is missing from this installation.'
    return None


async def validate_agent_browser(request: Request, provider: str):
    require_owner(request)
    if provider not in ('claude', 'codex'):
        raise HTTPException(422, 'Browser on this computer supports Claude and Codex only.')
    reason = await availability()
    if reason:
        raise HTTPException(409, reason)


async def browser_status(rt):
    reason = await availability()
    warning = None
    if reason is None:
        binary = await asyncio.to_thread(local_browser.find_chrome)
        if not binary:
            return {'reason': await availability(), 'warning': None}
        try:
            usable = await asyncio.to_thread(local_browser.sandbox_usable,
                binary, rt.computers.state_dir() / 'browser-profiles')
            if not usable:
                warning = local_browser.SANDBOX_WARNING
        except local_browser.LocalBrowserError as exc:
            reason = str(exc)
    return {'reason': reason, 'warning': warning}


@router.get('/local-browser/settings')
async def read_settings(rt: ThreadRuntime = Depends(get_runtime)):
    return {'setting': app_settings.as_dict(app_settings.resolve('LOCAL_BROWSER_ENABLED', live=True)),
            **await browser_status(rt)}


@router.put('/local-browser/settings')
async def change_settings(payload: SettingChange, db: AsyncSession = Depends(get_db), rt: ThreadRuntime = Depends(get_runtime)):
    status = await browser_status(rt)
    if payload.value is True and status['reason']:
        raise HTTPException(409, status['reason'])
    try:
        result = await app_settings.save(db, 'LOCAL_BROWSER_ENABLED', payload.value, payload.expected_version)
    except app_settings.VersionConflict:
        raise HTTPException(409, 'This setting changed. Reload and try again.') from None
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    if not result.effective_value:
        for run in list(rt._runs.values()):
            if getattr(run.ctx, 'browser', None) is not None:
                await stop_browser(rt, run.agent_id)
    return {'setting': app_settings.as_dict(result), **status}


async def stop_browser(rt, agent_id: int, *, clear: bool = False):
    # Stop the MCP owner first, so it cannot recreate the profile during deletion.
    for run in list(rt._runs.values()):
        if run.agent_id == agent_id and getattr(run.ctx, 'browser', None) is not None:
            await rt.stop_turn(run.thread_id)
            if run.task is not None:
                try:
                    await asyncio.wait_for(asyncio.shield(run.task), 20)
                except TimeoutError:
                    raise HTTPException(409, "The browser turn is still stopping. Try again before clearing its data.") from None
    root = rt.computers.state_dir()
    folder = root / f'browser-{agent_id}'
    profiles = root / 'browser-profiles'
    registry = profiles / '.running'
    targets = local_browser.agent_profiles(profiles, f'agent-{agent_id}')
    def remove():
        if not folder.exists() and not any(target.exists() or target.is_symlink() for target in targets):
            return
        with screen.driver_lock(folder):
            with (folder / f'agent-{agent_id}.lock').open('a') as lock:
                try:
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except OSError:
                    raise HTTPException(409, 'Another conversation is using this browser. Stop it before clearing browser data.') from None
                record = guard.running(registry).get(f'agent-{agent_id}')
                if record:
                    guard._kill_group(int(record['pid']))
                    guard.unregister(registry, f'agent-{agent_id}')
                (folder / local_browser.CDP_FILE).unlink(missing_ok=True)
                if clear:
                    for target in targets:
                        if target.is_symlink():
                            target.unlink()
                        elif target.exists():
                            shutil.rmtree(target)
    await asyncio.to_thread(remove)


@router.post('/agents/{agent_id}/browser/stop')
async def stop(agent_id: int, rt: ThreadRuntime = Depends(get_runtime)):
    await _agent_or_404(rt, agent_id)
    await stop_browser(rt, agent_id)
    return {'stopped': True}


@router.delete('/agents/{agent_id}/browser/data')
async def clear(agent_id: int, rt: ThreadRuntime = Depends(get_runtime)):
    await _agent_or_404(rt, agent_id)
    await stop_browser(rt, agent_id, clear=True)
    return {'cleared': True}
