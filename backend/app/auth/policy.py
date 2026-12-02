"""Which requests need no sign-in, and what a chat-only device may do.

Both lists are allowlists: a route added later is admin-only and signed-in
until someone deliberately lists it here.
"""

import re
from dataclasses import dataclass, field

API = "/api/v1"

_ID = r"[0-9]+"

# Reachable without a session. Host and Origin checks still apply.
PUBLIC_ROUTES: tuple[tuple[frozenset[str], re.Pattern[str]], ...] = tuple(
    (frozenset(methods), re.compile(f"^{API}{path}$"))
    for methods, path in (
        ({"GET", "HEAD"}, "/health"),
        ({"GET", "HEAD"}, "/version"),
        ({"GET", "HEAD"}, "/sandboxes/health"),
        ({"GET", "HEAD"}, "/permissions/health"),
        # Boat sandboxes call this with their own bearer (HOOK_TOKEN), checked by the route.
        ({"POST"}, r"/permissions/check/[^/]+/[0-9]+"),
        ({"GET"}, "/auth/status"),
        ({"POST"}, "/auth/setup"),
        ({"POST"}, "/auth/login"),
        ({"POST"}, "/auth/logout"),
        ({"POST"}, "/auth/pair"),
    )
) + (
    # Routine webhooks: each delivery carries the routine's own secret, checked by the route.
    (frozenset({"POST"}), re.compile(r"^/hooks/[^/]+$")),
    # Hosted deployments: the account is named in the address (routers/hooks.py).
    (frozenset({"POST"}), re.compile(r"^/hooks/t/[0-9a-f]{32}/[0-9]+$")),
)

# What the `chat` scope reaches: conversations and their approvals, and the
# reads the chat page needs. No settings, rules, computers, devices or pairing.
CHAT_ROUTES: tuple[tuple[frozenset[str], re.Pattern[str]], ...] = tuple(
    (frozenset(methods), re.compile(f"^{API}{path}$"))
    for methods, path in (
        ({"GET"}, "/auth/session"),
        ({"GET"}, "/attention/(?:away|events|settings|push/key|push/subscriptions)"),
        ({"POST"}, "/attention/(?:activity|away/dismiss|push/subscriptions)"),
        ({"DELETE"}, f"/attention/push/subscriptions/{_ID}"),
        ({"POST"}, f"/attention/push/subscriptions/{_ID}/test"),

        ({"GET"}, f"/agent-tests/{_ID}"),
        ({"GET"}, f"/agent-tests/agent/{_ID}"),
        ({"GET", "POST"}, "/jobs"),
        ({"GET"}, f"/jobs/{_ID}"),
        ({"GET"}, f"/jobs/{_ID}/files"),
        ({"POST"}, f"/jobs/{_ID}/(?:approve|change|cancel)"),
        ({"POST"}, "/voice/transcribe"),
        ({"GET"}, "/version"),
        ({"GET", "PUT"}, "/notifications/preferences"),
        ({"GET"}, "/team"),
        # The same read as /team, for each team: what the chat page needs to lay out the chiefs.
        ({"GET"}, "/teams"),
        ({"GET"}, f"/teams/{_ID}"),
        ({"GET"}, "/team/jobs"),
        ({"GET"}, f"/team/jobs/{_ID}"),
        ({"GET"}, "/rooms"),
        ({"GET"}, f"/rooms/{_ID}"),
        ({"GET"}, f"/rooms/{_ID}/messages"),
        ({"POST"}, f"/rooms/{_ID}/messages"),
        ({"POST"}, f"/rooms/{_ID}/read"),
        ({"POST"}, f"/rooms/{_ID}/stop"),
        ({"GET"}, f"/rooms/{_ID}/approvals"),
        ({"GET"}, f"/rooms/{_ID}/export"),
        ({"GET"}, "/threads"),
        ({"POST"}, "/threads"),
        ({"GET", "PATCH"}, f"/threads/{_ID}"),
        ({"POST"}, f"/threads/{_ID}/turns"),
        ({"POST"}, f"/threads/{_ID}/cards/[0-9a-f]{{32}}"),
        ({"POST"}, f"/threads/{_ID}/stop"),
        # The length of a voice chat that ended (numbers only); the route also checks voice.can_record.
        ({"POST"}, f"/threads/{_ID}/voice-chat"),
        ({"GET"}, f"/threads/{_ID}/events"),
        ({"GET"}, f"/threads/{_ID}/events/stream"),
        ({"GET"}, f"/threads/{_ID}/approvals"),
        ({"POST"}, f"/threads/{_ID}/approvals/[A-Za-z0-9_-]+"),
        # Search and attachments are part of chatting. Workspace files need
        # the `files` scope (below) and usage (/usage) stays admin-only.
        ({"GET"}, "/search"),
        ({"POST"}, f"/threads/{_ID}/attachments"),
        ({"GET"}, f"/threads/{_ID}/attachments/[0-9a-f]{{32}}"),
        ({"GET"}, "/templates"),
        ({"GET"}, "/roles"),
        ({"GET"}, "/roles/presets"),
        ({"GET"}, f"/roles/{_ID}"),
        ({"GET", "POST"}, f"/roles/{_ID}/items"),
        ({"GET"}, "/agents"),
        ({"GET"}, f"/agents/{_ID}"),
        ({"GET"}, "/engines"),
        ({"GET"}, "/engines/[A-Za-z0-9_-]+"),
        ({"GET"}, "/providers"),
        ({"GET"}, "/local/status"),
        ({"GET"}, "/local/sandbox"),
        # The handed browser tab (docs/EXTENSION.md): see it and take it back. Taking back only removes access.
        ({"GET"}, "/browser-tab/handoffs"),
        ({"POST"}, "/browser-tab/handoffs/[0-9a-f]{32}/end"),
        # Pages a bot built (docs/PAGES.md): list and open them, as data. A chat device already reads every
        # conversation. Renaming, restoring and deleting stay with the owner's admin session.
        ({"GET"}, "/pages"),
        ({"GET"}, f"/pages/{_ID}"),
        ({"GET"}, f"/pages/{_ID}/versions"),
        ({"GET"}, f"/pages/{_ID}/versions/{_ID}"),
        # Script routines (docs/SCRIPT_ROUTINES.md): a chat device may look (the list, one routine with its
        # script, its runs). Approving, rejecting, editing, running, switching and deleting are not listed: they
        # need the owner's admin session, and the handlers check that again.
        ({"GET"}, "/script-routines"),
        ({"GET"}, "/script-routines/availability"),
        ({"GET"}, f"/script-routines/{_ID}"),
        ({"GET"}, f"/script-routines/{_ID}/runs"),
        ({"GET"}, f"/script-routines/{_ID}/runs/{_ID}"),
    )
)


# What the opt-in `files` scope adds to chat: reading a conversation's workspace
# files. Not the folder zip, which stays admin-only.
FILES_ROUTES: tuple[tuple[frozenset[str], re.Pattern[str]], ...] = tuple(
    (frozenset({"GET"}), re.compile(f"^{API}{path}$"))
    for path in (
        f"/jobs/{_ID}/files/{_ID}/(?:diff|download)",
        f"/threads/{_ID}/files",
        f"/threads/{_ID}/files/content",
        f"/threads/{_ID}/files/raw",
        f"/threads/{_ID}/files/download",
    )
)


# What the opt-in `manage` scope adds to chat and files: creating and editing agents, and creating, editing and
# deleting rooms (and holding or resuming a member). Not deleting agents (archive instead), and not what is
# sensitive in an agent: the handlers refuse the workspace folder, "accept edits", connected apps and the lead
# role for anyone but admin (routers/agents.py). A room holds no such setting: its members keep their own
# approvals, and a post from a device without admin is already marked restricted (routers/rooms.py).
MANAGE_ROUTES: tuple[tuple[frozenset[str], re.Pattern[str]], ...] = tuple(
    (frozenset(methods), re.compile(f"^{API}{path}$"))
    for methods, path in (
        ({"PUT", "DELETE"}, f"/roles/{_ID}"),
        ({"PATCH"}, f"/roles/{_ID}/items/{_ID}"),
        ({"POST"}, f"/roles/{_ID}/status"),
        ({"POST"}, f"/roles/{_ID}/check-in"),
        ({"POST"}, f"/roles/{_ID}/report"),
        ({"POST"}, "/agents"),
        ({"POST"}, f"/agent-tests/{_ID}/(?:run|keep|change)"),
        ({"PATCH"}, f"/agents/{_ID}"),
        ({"POST"}, f"/agents/{_ID}/duplicate"),
        ({"POST"}, "/rooms"),
        ({"PATCH", "DELETE"}, f"/rooms/{_ID}"),
        ({"PATCH"}, f"/rooms/{_ID}/members/{_ID}"),
    )
)


def _matches(rules, method: str, path: str) -> bool:
    return any(method in methods and pattern.match(path) for methods, pattern in rules)


def is_public(method: str, path: str) -> bool:
    return _matches(PUBLIC_ROUTES, method, path)


def required_scope(method: str, path: str) -> str:
    if method == "POST" and re.fullmatch(f"{API}/jobs/{_ID}/(?:accept|undo)", path):
        return "files"
    if _matches(CHAT_ROUTES, method, path):
        return "chat"
    if _matches(FILES_ROUTES, method, path):
        return "files"
    return "manage" if _matches(MANAGE_ROUTES, method, path) else "admin"


def allows(scopes: tuple[str, ...], needed: str) -> bool:
    """Admin reaches everything, including sessions made before `files` existed."""
    return needed in scopes or "admin" in scopes


@dataclass(frozen=True)
class Principal:
    """Who a request acts as. `kind`: desktop (launch token), loopback (trusted
    local request), browser (owner cookie session) or device (paired bearer)."""

    kind: str
    scopes: tuple[str, ...] = field(default=("admin", "chat"))
    session_id: int | None = None
    label: str | None = None
    # Set only by a hosted deployment's resolver (auth/tenancy.py); None on the single-owner server.
    tenant_id: str | None = None

    @property
    def is_admin(self) -> bool:
        return "admin" in self.scopes and "assistant" not in self.scopes


# Autonomous MCP clients never receive the human chat scope (which can approve).
ASSISTANT_ROUTES = tuple(
    (frozenset(methods), re.compile(f"^{API}{path}$"))
    for methods, path in (
        ({"GET"}, "/auth/session"),
        ({"GET"}, "/agents"),
        ({"GET", "POST"}, "/threads"),
        ({"GET"}, f"/threads/{_ID}"),
        ({"GET"}, f"/threads/{_ID}/events"),
        ({"GET"}, f"/threads/{_ID}/approvals"),
        ({"POST"}, f"/threads/{_ID}/turns"),
        ({"GET"}, "/search"),
        ({"GET"}, "/planner/board"),
        ({"GET", "POST"}, "/planner/items"),
        ({"GET"}, "/routines"),
        ({"POST"}, f"/routines/{_ID}/run"),
    )
)


# The Chrome extension's credential (docs/EXTENSION.md): the tab hand-off and nothing else. It cannot
# chat, read conversations, answer approvals or reach settings. Signing itself out is how it disconnects.
_HANDOFF = "[0-9a-f]{32}"
BROWSER_TAB_ROUTES = tuple(
    (frozenset(methods), re.compile(f"^{API}{path}$"))
    for methods, path in (
        ({"GET"}, "/browser-tab/extension/bots"),
        ({"GET"}, "/browser-tab/extension/state"),
        ({"POST"}, "/browser-tab/extension/handoffs"),
        ({"GET"}, f"/browser-tab/extension/handoffs/{_HANDOFF}/next"),
        ({"POST"}, f"/browser-tab/extension/handoffs/{_HANDOFF}/results"),
        ({"POST"}, f"/browser-tab/extension/handoffs/{_HANDOFF}/end"),
    )
)
# What a request carrying a chrome-extension Origin may reach at all, whatever credential it shows.
EXTENSION_ORIGIN_ROUTES = BROWSER_TAB_ROUTES + tuple(
    (frozenset({"POST"}), re.compile(f"^{API}{path}$")) for path in ("/auth/pair", "/auth/logout")
)


def extension_origin_allowed(method: str, path: str) -> bool:
    return _matches(EXTENSION_ORIGIN_ROUTES, method, path)


def is_browser_tab_route(method: str, path: str) -> bool:
    return _matches(BROWSER_TAB_ROUTES, method, path)


def allows_request(scopes, method, path):
    if 'browser_tab' in scopes:
        # Restrict even an accidentally mixed token, as for `assistant` below.
        return _matches(BROWSER_TAB_ROUTES, method, path) or (method == "POST" and path == f"{API}/auth/logout")
    if is_browser_tab_route(method, path):
        # Only the extension's own credential drives a handed tab; an owner session uses /browser-tab/handoffs.
        return False
    if 'assistant' in scopes:
        # Restrict even an accidentally mixed token. It cannot gain owner powers.
        return _matches(ASSISTANT_ROUTES, method, path)
    if method == "POST" and re.fullmatch(f"{API}/jobs/{_ID}/(?:accept|undo)", path) and "manage" in scopes:
        return True
    return allows(scopes, required_scope(method, path))
