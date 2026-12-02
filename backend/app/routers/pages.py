"""The owner's view of the pages bots built (docs/PAGES.md).

Page HTML is written by a model and is untrusted. These routes return it only
to a signed-in session of this owner and only inside a JSON body: there is no
route that serves a page as a document, so the browser never renders one in
the app's own origin. The web UI shows it in a sandboxed frame with no network.

Reading (list, open, versions) is allowed to a paired chat device, which can
already read every conversation; renaming, restoring and deleting need the
owner's admin session (app/auth/policy.py). An assistant or browser-extension
credential reaches none of it. Bots never use these routes: they have their own
tools, scoped to their own pages (app/services/pages_bridge.py).
"""
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from pydantic import BaseModel, ConfigDict, Field

from app.auth.routes import current_principal
from app.routers.threads import get_runtime
from app.services import pages
from app.services.local_access_policy import require_local_access


def _data_only(response: Response) -> None:
    # Belt and braces for the JSON bodies below: never sniffed into a document, never cached.
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/pages", tags=["Pages"], dependencies=[Depends(require_local_access), Depends(_data_only)])
Identifier = Annotated[int, Path(gt=0, le=pages.MAX_ID)]
VersionNumber = Annotated[int, Path(gt=0, le=2147483647)]
STATUS = {"not_found": 404, "invalid_setting": 422, "invalid_title": 422, "invalid_html": 422, "too_large": 413, "too_many_pages": 409,
          "already_current": 409, "rate_limited": 429}


class PageSummary(BaseModel):
    id: int
    agent_id: int
    title: str
    version: int
    # Whether the owner allowed this page's scripts to run. The web UI shows the page without scripts otherwise.
    interactive: bool
    size_bytes: int
    created_at: datetime
    updated_at: datetime


class VersionSummary(BaseModel):
    version: int
    size_bytes: int
    created_by: str
    restored_from: int | None
    created_at: datetime


class PageContent(PageSummary):
    # The version this body carries (the newest unless one was asked for) and its HTML, as data.
    shown_version: int
    html: str
    created_by: str


class PageVersions(BaseModel):
    page: PageSummary
    versions: list[VersionSummary]


class RenameRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    title: str = Field(min_length=1, max_length=pages.TITLE_MAX)


class InteractiveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    interactive: bool


class RestoreRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    version: int = Field(gt=0, le=2147483647)


def _refusal(exc: pages.PageError) -> HTTPException:
    return HTTPException(STATUS.get(exc.code, 400), detail={"error_code": exc.code, "message": str(exc)})


def _owner_only(principal=Depends(current_principal)):
    if not principal.is_admin:
        raise HTTPException(403, detail={"error_code": "scope_denied", "message": "Changing a page needs the owner's own session."})
    return principal


def _limited(rt) -> None:
    if not pages.owner_writes.hit(rt.owner_id):
        raise _refusal(pages.PageError("rate_limited", "Too many page changes in a minute. Wait a moment."))


def _content(page, version) -> PageContent:
    return PageContent(**pages.summary(page), shown_version=version.version, html=version.html, created_by=version.created_by)


@router.get("", response_model=list[PageSummary])
async def list_pages(agent_id: Annotated[int | None, Query(gt=0, le=pages.MAX_ID)] = None, rt=Depends(get_runtime)):
    async with rt.session() as db:
        return [pages.summary(page) for page in await pages.list_pages(db, rt.owner_id, agent_id)]


@router.get("/{page_id}", response_model=PageContent)
async def read_page(page_id: Identifier, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            return _content(*await pages.read(db, rt.owner_id, page_id))
    except pages.PageError as exc:
        raise _refusal(exc) from None


@router.get("/{page_id}/versions", response_model=PageVersions)
async def list_versions(page_id: Identifier, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            page, rows = await pages.versions(db, rt.owner_id, page_id)
    except pages.PageError as exc:
        raise _refusal(exc) from None
    return PageVersions(page=pages.summary(page), versions=[pages.version_summary(row) for row in rows])


@router.get("/{page_id}/versions/{version}", response_model=PageContent)
async def read_version(page_id: Identifier, version: VersionNumber, rt=Depends(get_runtime)):
    try:
        async with rt.session() as db:
            return _content(*await pages.read(db, rt.owner_id, page_id, version=version))
    except pages.PageError as exc:
        raise _refusal(exc) from None


@router.patch("/{page_id}", response_model=PageSummary)
async def rename_page(page_id: Identifier, body: RenameRequest, rt=Depends(get_runtime), _=Depends(_owner_only)):
    _limited(rt)
    try:
        async with rt.session() as db:
            return pages.summary(await pages.rename(db, rt.owner_id, page_id, body.title))
    except pages.PageError as exc:
        raise _refusal(exc) from None


@router.put("/{page_id}/interactive", response_model=PageSummary)
async def set_interactive(page_id: Identifier, body: InteractiveRequest, rt=Depends(get_runtime), _=Depends(_owner_only)):
    """The owner's switch for one page's scripts. Admin session only: no paired device and no bot reaches it."""
    _limited(rt)
    try:
        async with rt.session() as db:
            return pages.summary(await pages.set_interactive(db, rt.owner_id, page_id, body.interactive))
    except pages.PageError as exc:
        raise _refusal(exc) from None


@router.post("/{page_id}/restore", response_model=PageSummary)
async def restore_version(page_id: Identifier, body: RestoreRequest, rt=Depends(get_runtime), _=Depends(_owner_only)):
    _limited(rt)
    try:
        async with rt.session() as db:
            return pages.summary(await pages.restore(db, rt.owner_id, page_id, body.version))
    except pages.PageError as exc:
        raise _refusal(exc) from None


@router.delete("/{page_id}", status_code=204)
async def delete_page(page_id: Identifier, rt=Depends(get_runtime), _=Depends(_owner_only)):
    _limited(rt)
    try:
        async with rt.session() as db:
            await pages.remove(db, rt.owner_id, page_id)
    except pages.PageError as exc:
        raise _refusal(exc) from None
