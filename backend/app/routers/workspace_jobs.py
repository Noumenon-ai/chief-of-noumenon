"""Session-scoped Jobs API. No owner, workspace or file paths accepted as authority."""
import asyncio
from typing import Annotated
from pathlib import Path

from fastapi import APIRouter, Depends, Path as PathParameter, Query, Request
from fastapi.responses import Response
from sqlalchemy import func, select

from app.auth.middleware import principal_of
from app.db.models import WorkspaceJob as Job, WorkspaceJobFile as File
from app.routers.threads import get_runtime
from app.schemas.workspace_job import JobCreate, JobChange
from app.services import workspace_jobs as service, job_checkpoints as cp
from app.services.local_access_policy import require_local_access

JobId = Annotated[int, PathParameter(gt=0, le=9223372036854775807)]

router = APIRouter(prefix="/jobs", tags=["Jobs"], dependencies=[Depends(require_local_access)])


def admin(request):
    principal = principal_of(request.scope)
    return principal is not None and principal.is_admin


def can_review(request):
    principal = principal_of(request.scope)
    return principal is not None and (principal.is_admin or "files" in principal.scopes or "manage" in principal.scopes)


async def describe(rt, job, request):
    fields = ("id", "thread_id", "agent_id", "work_item_id", "goal", "workspace", "status", "approval_mode", "plan",
              "summary", "outcome", "error", "checkpoint_at", "checkpoint_deleted_at", "created_at", "finished_at")
    result = {key: getattr(job, key) for key in fields}
    async with rt.session() as db:
        rows = (await db.execute(select(File.before, File.change).where(File.job_id == job.id))).all()
    result.update(skipped=sum(bool(before and before.get("skipped")) for before, _ in rows),
                  changed=sum(bool(change) for _, change in rows), can_review=can_review(request))
    return result


@router.post("", status_code=201)
async def create(payload: JobCreate, request: Request, rt=Depends(get_runtime)):
    job = await service.create(rt, payload, configuration_allowed=admin(request))
    return await describe(rt, job, request)


@router.get("")
async def listing(request: Request, thread_id: int | None = Query(None, gt=0, le=9223372036854775807),
                  limit: int = Query(100, ge=1, le=200), before_id: int | None = Query(None, gt=0, le=9223372036854775807), rt=Depends(get_runtime)):
    async with rt.session() as db:
        query = select(Job).where(Job.owner_id == rt.owner_id)
        if thread_id:
            query = query.where(Job.thread_id == thread_id)
        if before_id:
            query = query.where(Job.id < before_id)
        jobs = list((await db.scalars(query.order_by(Job.id.desc()).limit(limit))).all())
    return [await describe(rt, job, request) for job in jobs]


@router.get("/{job_id}")
async def detail(job_id: JobId, request: Request, rt=Depends(get_runtime)):
    return await describe(rt, await service.get(rt, job_id), request)


@router.post("/{job_id}/change")
async def change(job_id: JobId, payload: JobChange, request: Request, rt=Depends(get_runtime)):
    job = await service.act(rt, job_id, "change", correction=payload.correction, configuration_allowed=admin(request))
    return await describe(rt, job, request)


@router.post("/{job_id}/approve")
async def approve(job_id: JobId, request: Request, rt=Depends(get_runtime)):
    job = await service.act(rt, job_id, "approve", configuration_allowed=admin(request))
    return await describe(rt, job, request)


@router.post("/{job_id}/cancel")
async def cancel(job_id: JobId, request: Request, rt=Depends(get_runtime)):
    return await describe(rt, await service.act(rt, job_id, "cancel"), request)


@router.post("/{job_id}/accept")
async def accept(job_id: JobId, request: Request, rt=Depends(get_runtime)):
    return await describe(rt, await service.act(rt, job_id, "accept"), request)


@router.post("/{job_id}/undo")
async def undo(job_id: JobId, request: Request, rt=Depends(get_runtime)):
    return await describe(rt, await service.undo(rt, job_id), request)


@router.get("/{job_id}/files")
async def files(job_id: JobId, offset: int = Query(0, ge=0, le=2147483647), limit: int = Query(100, ge=1, le=500),
                changes_only: bool = True, rt=Depends(get_runtime)):
    async with rt.session() as db:
        await service.owned(db, rt.owner_id, job_id)
        query = select(File).where(File.job_id == job_id)
        if changes_only:
            query = query.where(File.change.is_not(None))
        total = await db.scalar(select(func.count()).select_from(query.subquery()))
        rows = (await db.scalars(query.order_by(File.path).offset(offset).limit(limit))).all()
    return {"total": total, "files": [{"id": f.id, "path": f.path, "before": f.before, "after": f.after,
                                      "change": f.change, "undo": f.undo} for f in rows]}


async def file_entry(rt, job_id, file_id):
    async with rt.session() as db:
        job = await service.owned(db, rt.owner_id, job_id)
        row = await db.scalar(select(File).where(File.job_id == job.id, File.id == file_id))
        if row is None:
            raise service.error("file_not_found", "Job file not found.", 404)
        return job, row


@router.get("/{job_id}/files/{file_id}/diff")
async def diff(job_id: JobId, file_id: JobId, rt=Depends(get_runtime)):
    job, row = await file_entry(rt, job_id, file_id)
    if job.checkpoint_deleted_at:
        raise service.error("checkpoint_expired", "The checkpoint was deleted; its original text is unavailable.")
    try:
        return await asyncio.to_thread(cp.text_diff, job, row)
    except (OSError, ValueError):
        raise service.error("file_changed", "This version is no longer available. The file may have changed after the job.") from None


@router.get("/{job_id}/files/{file_id}/download")
async def download(job_id: JobId, file_id: JobId, rt=Depends(get_runtime)):
    job, row = await file_entry(rt, job_id, file_id)
    try:
        data = await asyncio.to_thread(cp.new_content, job, row)
    except (OSError, ValueError):
        raise service.error("file_changed", "This version is unavailable or exceeds the 25 MB download limit.") from None
    from urllib.parse import quote
    return Response(data, media_type="application/octet-stream", headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{quote(Path(row.path).name, safe='')}",
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})
