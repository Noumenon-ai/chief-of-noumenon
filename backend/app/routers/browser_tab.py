"""The browser tab hand-off (docs/EXTENSION.md).

Two callers, kept apart:

  /browser-tab/extension/...  the Chrome extension, with its own `browser_tab`
                              credential (a paired device token). It registers a
                              hand-off, carries commands to the tab and answers back.
                              No other credential reaches these routes, and this
                              credential reaches nothing else (auth/policy.py).
  /browser-tab/handoffs       the owner's own session: see what is handed over and
                              take it back.

Every body is read with a size limit and checked field by field; every caller
is rate limited. Like the other routes that act on this machine, the whole
router sits behind the local access check.
"""

import json

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.auth import limiter
from app.auth.middleware import principal_of
from app.auth.policy import Principal
from app.services import agent_store, browser_tab
from app.services.local_access_policy import require_local_access
from app.services.thread_runtime import ThreadRuntime
from app.services.thread_runtime import runtime as default_runtime

router = APIRouter(prefix="/browser-tab", tags=["Browser tab"], dependencies=[Depends(require_local_access)])

# Per extension credential (or per owner session for the owner routes), each minute.
channel_requests = limiter.RateLimit(limit=240, window_seconds=60)
register_requests = limiter.RateLimit(limit=20, window_seconds=60)
owner_requests = limiter.RateLimit(limit=120, window_seconds=60)
ENGINES = ("claude", "codex")
MAX_BOTS = 100


def get_runtime() -> ThreadRuntime:
    return default_runtime


def get_registry() -> browser_tab.Registry:
    return browser_tab.registry


def _error(status: int, code: str, message: str, headers: dict[str, str] | None = None) -> HTTPException:
    return HTTPException(status, {"error_code": code, "message": message}, headers=headers)


def _limited(bucket: limiter.RateLimit, source: str) -> None:
    if not bucket.allow(source):
        raise _error(429, "rate_limited", "Too many requests. Wait a minute.", {"Retry-After": "60"})


def require_extension(request: Request) -> Principal:
    """Only the extension's own paired credential: a device token whose one scope is `browser_tab`."""
    principal = principal_of(request.scope)
    if principal is None:
        raise _error(401, "auth_required", "Pair the browser extension first.")
    if principal.kind != "device" or principal.scopes != ("browser_tab",) or principal.session_id is None:
        raise _error(403, "scope_denied", "Only the paired browser extension can do that.")
    _limited(channel_requests, f"extension:{principal.session_id}")
    return principal


def require_person(request: Request) -> Principal:
    """The owner's own session (or a device that may chat). Never the extension, never an assistant client."""
    principal = principal_of(request.scope)
    if principal is None:
        raise _error(401, "auth_required", "Sign in to use this server.")
    if "browser_tab" in principal.scopes or "assistant" in principal.scopes:
        raise _error(403, "scope_denied", "This sign-in cannot do that.")
    _limited(owner_requests, f"owner:{principal.session_id or principal.kind}")
    return principal


async def read_json(request: Request, limit: int) -> object:
    """The body as JSON, refused once it passes `limit` bytes (before it is all read)."""
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise _error(415, "json_required", "Send this as application/json.")
    declared = request.headers.get("content-length")
    if declared is not None and (not declared.isdigit() or int(declared) > limit):
        raise _error(413, "too_large", "That is too large.")
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > limit:
            raise _error(413, "too_large", "That is too large.")
    try:
        return json.loads(bytes(body).decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        raise _error(422, "invalid_json", "That is not valid JSON.") from None


def _model(model: type[BaseModel], data: object) -> BaseModel:
    try:
        return model.model_validate(data)
    except ValidationError:
        raise _error(422, "invalid_request", "That request is not valid.") from None


def _owned(registry: browser_tab.Registry, handoff_id: str, principal: Principal) -> browser_tab.Handoff:
    """A hand-off this extension registered, live or just ended. Another extension's is not found."""
    handoff = registry.find(handoff_id)
    if handoff is None or handoff.session_id != principal.session_id:
        raise _error(404, "handoff_not_found", "No such hand-off.")
    return handoff


def _state(handoff: browser_tab.Handoff | None) -> dict:
    if handoff is None:
        return {"handoff": None}
    return {"handoff": {**handoff.public(), "tab_id": handoff.tab_id, "live": handoff.live}}


# --- the extension ----------------------------------------------------------------------


class RegisterBody(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    agent_id: int = Field(ge=1, le=2**53)
    tab_id: int = Field(ge=0, le=browser_tab.MAX_TAB_ID)
    title: str = Field(default="", max_length=1000)
    origin: str = Field(min_length=8, max_length=300)


class EndBody(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    reason: str = Field(max_length=40)


class ResultBody(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    command_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    ok: bool
    origin: str = Field(max_length=300)
    error: str | None = Field(default=None, max_length=40)
    data: dict | None = None


@router.get("/extension/bots")
async def extension_bots(principal: Principal = Depends(require_extension), rt: ThreadRuntime = Depends(get_runtime)):
    """Names of the bots a tab can be handed to. Nothing else about them."""
    async with rt.session() as db:
        agents = await agent_store.list_agents(db, rt.owner_id)
    return {"bots": [{"id": agent.id, "name": browser_tab.clean(agent.name, 80)}
                     for agent in agents if agent.provider in ENGINES][:MAX_BOTS]}


@router.get("/extension/state")
async def extension_state(principal: Principal = Depends(require_extension),
                          registry: browser_tab.Registry = Depends(get_registry)):
    return _state(registry.live_for_session(principal.session_id))


@router.post("/extension/handoffs", status_code=201)
async def register_handoff(request: Request, principal: Principal = Depends(require_extension),
                           rt: ThreadRuntime = Depends(get_runtime),
                           registry: browser_tab.Registry = Depends(get_registry)):
    _limited(register_requests, f"extension:{principal.session_id}")
    body = _model(RegisterBody, await read_json(request, browser_tab.MAX_SMALL_BODY_BYTES))
    async with rt.session() as db:
        agent = await agent_store.get_agent(db, body.agent_id)
    if agent is None or agent.owner_id != rt.owner_id or agent.archived_at is not None or agent.provider not in ENGINES:
        raise _error(404, "bot_not_found", "No such bot, or its engine cannot use a handed tab.")
    try:
        handoff = registry.register(
            owner_id=rt.owner_id, session_id=principal.session_id, agent_id=agent.id, agent_name=agent.name,
            tab_id=body.tab_id, title=body.title, origin=body.origin,
        )
    except browser_tab.TabError as exc:
        raise _error(409 if exc.code == "too_many" else 422, exc.code, str(exc)) from None
    return _state(handoff)


@router.get("/extension/handoffs/{handoff_id}/next")
async def next_command(handoff_id: str, wait: float = Query(default=browser_tab.POLL_SECONDS, ge=0, le=browser_tab.POLL_SECONDS),
                       principal: Principal = Depends(require_extension),
                       registry: browser_tab.Registry = Depends(get_registry)):
    """Long poll: the next command for the tab, or nothing after `wait` seconds. Asking keeps the
    hand-off alive; an ended one answers at once with the reason."""
    handoff = _owned(registry, handoff_id, principal)
    if not handoff.live:
        return {"live": False, "reason": handoff.ended_reason, "command": None}
    command = await registry.next_command(handoff, wait)
    return {"live": handoff.live, "reason": handoff.ended_reason, "command": command}


@router.post("/extension/handoffs/{handoff_id}/results")
async def command_result(handoff_id: str, request: Request, principal: Principal = Depends(require_extension),
                         registry: browser_tab.Registry = Depends(get_registry)):
    handoff = _owned(registry, handoff_id, principal)
    try:
        body = _model(ResultBody, await read_json(request, browser_tab.MAX_RESULT_BYTES))
    except HTTPException:
        # An answer that cannot be read is still an answer: the waiting call fails now, not at its timeout.
        waiting = handoff.command
        if waiting is not None and waiting.delivered:
            registry.submit(handoff, waiting.id, {"ok": False, "error": "The tab answer was not understood."})
        raise
    command = handoff.command
    if not handoff.live or command is None or command.id != body.command_id or not command.delivered:
        raise _error(409, "no_such_command", "That command is not waiting for an answer.")
    try:
        checked = browser_tab.check_result(handoff, command.operation, body.model_dump())
    except browser_tab.TabError as exc:
        if exc.code == "navigated":
            # The answer came from another site: the hand-off is over, whatever the extension thinks.
            registry.end(handoff.id, "navigated")
            return {"live": False, "reason": "navigated"}
        registry.submit(handoff, command.id, {"ok": False, "error": "The tab answer was not understood."})
        raise _error(422, exc.code, str(exc)) from None
    registry.submit(handoff, command.id, checked)
    return {"live": True, "reason": None}


@router.post("/extension/handoffs/{handoff_id}/end")
async def extension_end(handoff_id: str, request: Request, principal: Principal = Depends(require_extension),
                        registry: browser_tab.Registry = Depends(get_registry)):
    handoff = _owned(registry, handoff_id, principal)
    body = _model(EndBody, await read_json(request, browser_tab.MAX_SMALL_BODY_BYTES))
    if body.reason not in browser_tab.EXTENSION_REASONS:
        raise _error(422, "invalid_reason", "That is not a reason a hand-off ends.")
    registry.end(handoff.id, body.reason)
    return {"live": False, "reason": handoff.ended_reason}


# --- the owner --------------------------------------------------------------------------


@router.get("/handoffs")
async def list_handoffs(principal: Principal = Depends(require_person), rt: ThreadRuntime = Depends(get_runtime),
                        registry: browser_tab.Registry = Depends(get_registry)):
    """What is handed over now, and what ended in the last few minutes (with the reason)."""
    return registry.listing(rt.owner_id)


@router.post("/handoffs/{handoff_id}/end")
async def take_back(handoff_id: str, principal: Principal = Depends(require_person),
                    rt: ThreadRuntime = Depends(get_runtime),
                    registry: browser_tab.Registry = Depends(get_registry)):
    """Take it back from Chief. One click, no body."""
    handoff = registry.find(handoff_id) if browser_tab.HANDOFF_ID.fullmatch(handoff_id) else None
    if handoff is None or handoff.owner_id != rt.owner_id:
        raise _error(404, "handoff_not_found", "No such hand-off.")
    registry.end(handoff.id, "taken_back")
    return handoff.public()
