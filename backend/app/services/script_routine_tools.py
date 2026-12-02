"""The script routine tools a bot is given (docs/SCRIPT_ROUTINES.md): names, schemas and the note in its
instructions.

Credential-free and import-light: the engine-side MCP shim (app/script_routines_mcp_server.py) loads this
file and nothing else of the app. No tool takes a bot id: a call always acts for the bot of the running
turn (script_routines_bridge.py). No tool runs, approves, edits or switches on anything.
"""

SERVER = "scripts"
PREFIX = f"mcp__{SERVER}__"
PROPOSE = "script_routine_propose"
READS = ("script_routine_list", "script_routine_read")
TOOL_NAMES = (PROPOSE, *READS)

NAME_MAX = 80
SCRIPT_MAX_BYTES = 64 * 1024
EXPLANATION_MAX = 2000
TIMEOUT_DEFAULT = 60
TIMEOUT_MIN = 1
TIMEOUT_MAX = 300
MAX_ID = 9223372036854775807

TOOL_NOTE = (
    "For a simple repeating job that needs no judgment (check a file, fetch a public page, count something), "
    "propose a script routine: script_routine_propose(name, schedule, script, explanation). Nothing runs until "
    "the person reads the whole script and approves it; then it runs on schedule with no AI turn. The script is "
    "python3, standard library only. It sees only your workspace folder (/workspace), gets no passwords or keys, "
    "and has no network unless you set needs_network and the person approves. Exit 0 means fine. Print a line "
    "starting ATTENTION: to be woken with the output, or NOTIFY: to send the person a short note. Proposing "
    "under an existing name proposes a change."
)

_SCHEDULE = {
    "type": "object", "additionalProperties": False, "required": ["kind"],
    "description": ('When it runs. {"kind":"interval","every_minutes":30} (5 minutes at least), '
                    '{"kind":"weekdays","days":[1,2,3,4,5],"time":"09:00"} (0 is Sunday), '
                    '{"kind":"cron","expression":"0 9 * * 1-5"}, {"kind":"once","at":"2030-01-31T09:00"} or '
                    '{"kind":"manual"}. "timezone" is optional (an IANA name); the person\'s own time zone is the default.'),
    "properties": {
        "kind": {"type": "string", "enum": ["interval", "weekdays", "cron", "once", "manual"]},
        "every_minutes": {"type": "integer"}, "days": {"type": "array", "items": {"type": "integer"}},
        "time": {"type": "string"}, "expression": {"type": "string"}, "at": {"type": "string"}, "timezone": {"type": "string"},
    },
}
_ROUTINE_ID = {"type": "integer", "minimum": 1, "maximum": MAX_ID, "description": "The id script_routine_propose or script_routine_list returned."}


def _schema(properties, required=()):
    return {"type": "object", "properties": properties, "required": list(required), "additionalProperties": False}


def definitions() -> list[dict]:
    return [
        {"name": PROPOSE, "annotations": {"readOnlyHint": False},
         "description": ("Propose a small python3 script to run on a schedule with no AI turn. This runs nothing: the person "
                         "sees the whole script and approves or rejects it. A changed script, schedule or network flag is a new "
                         "proposal; until it is approved the approved version keeps running."),
         "inputSchema": _schema({
             "name": {"type": "string", "minLength": 1, "maxLength": NAME_MAX, "description": "A short plain name, at most 80 characters."},
             "schedule": _SCHEDULE,
             "script": {"type": "string", "minLength": 1, "description": "The whole python3 script, at most 64 KB. Standard library only."},
             "explanation": {"type": "string", "minLength": 1, "maxLength": EXPLANATION_MAX,
                             "description": "In plain words for the person: what the script does, what it reads and writes, and when it will ask for attention."},
             "needs_network": {"type": "boolean", "description": "True only if the script must fetch public web pages over HTTP(S). Off by default."},
             "timeout_seconds": {"type": "integer", "minimum": TIMEOUT_MIN, "maximum": TIMEOUT_MAX,
                                 "description": "How long one run may take. 60 by default, 300 at most."},
         }, ("name", "schedule", "script", "explanation"))},
        {"name": "script_routine_list", "annotations": {"readOnlyHint": True},
         "description": "List your own script routines: id, name, schedule, whether each is approved, switched on or waiting for the person, and its last result.",
         "inputSchema": _schema({})},
        {"name": "script_routine_read", "annotations": {"readOnlyHint": True},
         "description": "Read one of your own script routines: the approved script, a proposal that is waiting, and the last run's output.",
         "inputSchema": _schema({"routine_id": _ROUTINE_ID}, ("routine_id",))},
    ]


def validate(name, args) -> str | None:
    """A plain refusal for a call whose shape is wrong, or None. Sizes, the schedule and ownership are checked by the service."""
    if name not in TOOL_NAMES or not isinstance(args, dict):
        return "Unknown script routine tool or invalid arguments."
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
        if kind == "boolean" and type(value) is not bool:
            return f"{key} must be true or false."
        if kind == "object" and not isinstance(value, dict):
            return f"{key} must be an object."
    return None


def is_script_call(*, server: str | None = None, tool: str | None = None) -> bool:
    return server == SERVER and tool in TOOL_NAMES


def durable_input(value: dict) -> dict:
    """A call's arguments as they are stored in the conversation: the script is named by size and digest.
    The script itself is kept once, with the proposal the person reads."""
    script = value.get("script")
    if not isinstance(script, str):
        return value
    import hashlib
    raw = script.encode("utf-8", "replace")
    return {**value, "script": f"[{len(raw)} bytes of Python, sha256 {hashlib.sha256(raw).hexdigest()}]"}
