"""The page tools a bot is given (docs/PAGES.md): names, schemas and the note in its instructions.

Credential-free and import-light: the engine-side MCP shim (app/pages_mcp_server.py) loads this
file and nothing else of the app. No tool takes a bot id: a call always acts for the bot of the
running turn (pages_bridge.py).
"""

SERVER = "pages"
PREFIX = f"mcp__{SERVER}__"
READS = ("page_list", "page_read")
WRITES = ("page_create", "page_update")
TOOL_NAMES = WRITES + READS

TITLE_MAX = 120
HTML_MAX_BYTES = 512 * 1024
# page_read returns the HTML in slices of this many characters.
READ_CHARS = 60_000
MAX_ID = 9223372036854775807

TOOL_NOTE = (
    "You can build a page for the person to read and use beside the chat: a dashboard, tracker, report, "
    "checklist or comparison. Call page_create(title, html) with one self-contained HTML document; inline "
    "CSS and inline JavaScript work (filters, switches, charts drawn in code). The page is shown in a sealed "
    "frame with no network: remote scripts, styles, fonts and images, fetch, forms and links that navigate do "
    "not work, so inline everything and use data: URLs for images. Change it later with "
    "page_update(page_id, html); find your pages with page_list and page_read. You see only your own pages. "
    "A title is at most 120 characters and the HTML at most 512 KB. Pages open with scripts off until the "
    "person turns interactivity on, so make them useful without JavaScript (HTML tables, CSS layout); scripts "
    "are an enhancement. Use a page when the person asks for one "
    "or when a table, tracker or report is clearly better than a chat message; do not make one for a short answer."
)

_TITLE = {"type": "string", "minLength": 1, "maxLength": TITLE_MAX, "description": "A short plain-text title, at most 120 characters."}
_HTML = {"type": "string", "minLength": 1,
         "description": "One complete, self-contained HTML document, at most 512 KB. Inline CSS and JavaScript only; nothing loads from the network."}
_PAGE_ID = {"type": "integer", "minimum": 1, "maximum": MAX_ID, "description": "The id page_create or page_list returned."}


def _schema(properties, required=()):
    return {"type": "object", "properties": properties, "required": list(required), "additionalProperties": False}


def definitions() -> list[dict]:
    return [
        {"name": "page_create", "annotations": {"readOnlyHint": False},
         "description": "Create a page the person can open beside the chat. Returns its page_id. The page is kept on the person's machine and is never shared.",
         "inputSchema": _schema({"title": _TITLE, "html": _HTML}, ("title", "html"))},
        {"name": "page_update", "annotations": {"readOnlyHint": False},
         "description": "Replace the HTML of one of your own pages (and its title, if given). The earlier version is kept; the last 10 versions stay available to the person.",
         "inputSchema": _schema({"page_id": _PAGE_ID, "html": _HTML, "title": _TITLE}, ("page_id", "html"))},
        {"name": "page_list", "annotations": {"readOnlyHint": True},
         "description": "List your own pages: id, title, version, size and when each was last updated.",
         "inputSchema": _schema({})},
        {"name": "page_read", "annotations": {"readOnlyHint": True},
         "description": f"Read the current HTML of one of your own pages, up to {READ_CHARS} characters per call. Pass the returned next_offset to read on.",
         "inputSchema": _schema({"page_id": _PAGE_ID, "offset": {"type": "integer", "minimum": 0, "maximum": HTML_MAX_BYTES}}, ("page_id",))},
    ]


def validate(name, args) -> str | None:
    """A plain refusal for a call whose shape is wrong, or None. Sizes and ownership are checked by the service."""
    if name not in TOOL_NAMES or not isinstance(args, dict):
        return "Unknown page tool or invalid arguments."
    spec = next(tool for tool in definitions() if tool["name"] == name)["inputSchema"]
    if set(args) - set(spec["properties"]) or set(spec["required"]) - set(args):
        return f"{name} takes exactly these arguments: " + ", ".join(spec["properties"]) + "."
    for key, value in args.items():
        rule = spec["properties"][key]
        kind = rule["type"]
        if kind == "integer" and (type(value) is not int or not rule["minimum"] <= value <= rule["maximum"]):
            return f"{key} must be a whole number from {rule['minimum']} to {rule['maximum']}."
        if kind == "string" and not isinstance(value, str):
            return f"{key} must be text."
    return None


def is_page_call(*, server: str | None = None, tool: str | None = None) -> bool:
    return server == SERVER and tool in TOOL_NAMES


def durable_input(value: dict) -> dict:
    """A call's arguments as they are stored in the conversation: the HTML is named by size and digest,
    never copied into an event or an approval."""
    html = value.get("html")
    if not isinstance(html, str):
        return value
    import hashlib
    raw = html.encode("utf-8", "replace")
    return {**value, "html": f"[{len(raw)} bytes of HTML, sha256 {hashlib.sha256(raw).hexdigest()}]"}
