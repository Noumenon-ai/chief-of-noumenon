"""A small stdio MCP server giving a turn the script routine tools (docs/SCRIPT_ROUTINES.md).

It holds no credential and never touches the database. Each call is a request
file in the turn's private mailbox folder; the backend answers it for the bot
the turn belongs to (nothing in a request can name another bot) and writes the
reply beside it (app/services/script_routines_bridge.py). No call here runs or
approves a script: a proposal only puts a card in front of the owner. The same
transport as the page tools, with room for one script.
"""
import argparse
import json
import os
import sys
import time
from pathlib import Path
from uuid import uuid4

from app.services.script_routine_tools import SCRIPT_MAX_BYTES, TOOL_NAMES, definitions

# One JSON-RPC line: 64 KB of script, every byte of which may be escaped six-fold, and its envelope.
MAX_LINE_CHARS = 600_000


class Server:
    def __init__(self, mailbox):
        self.mailbox = Path(mailbox)
        self.tools = definitions()

    def call(self, name, arguments):
        if name not in TOOL_NAMES or not isinstance(arguments, dict):
            return {"error": "Unknown tool or invalid arguments."}
        script = arguments.get("script")
        if isinstance(script, str) and len(script.encode("utf-8", "replace")) > SCRIPT_MAX_BYTES:
            return {"error": "The script is larger than 64 KB. Make it smaller.", "code": "too_large"}
        token = uuid4().hex
        path = self.mailbox / f"req-{token}.json"
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps({"name": name, "arguments": arguments}), encoding="utf-8")
        os.replace(temporary, path)
        response = self.mailbox / f"resp-{token}.json"
        # The owning turn removes this folder on stop.
        while self.mailbox.is_dir():
            if response.exists():
                result = json.loads(response.read_text(encoding="utf-8"))
                response.unlink(missing_ok=True)
                return result
            time.sleep(0.05)
        return {"error": "The turn stopped before the call finished. Check with script_routine_list before retrying."}

    def handle(self, message):
        method, identifier = message.get("method"), message.get("id")
        if identifier is None:
            return None
        if method == "initialize":
            result = {"protocolVersion": "2025-06-18", "capabilities": {"tools": {}},
                      "serverInfo": {"name": "scripts", "version": "1"}}
        elif method == "ping":
            result = {}
        elif method == "tools/list":
            result = {"tools": self.tools}
        elif method == "tools/call":
            params = message.get("params") or {}
            body = self.call(params.get("name"), params.get("arguments") or {})
            result = {"content": [{"type": "text", "text": json.dumps(body, ensure_ascii=False)}],
                      "isError": bool(body.get("error"))}
        else:
            return {"jsonrpc": "2.0", "id": identifier, "error": {"code": -32601, "message": "Unknown method"}}
        return {"jsonrpc": "2.0", "id": identifier, "result": result}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mailbox", required=True)
    server = Server(parser.parse_args().mailbox)
    for line in sys.stdin:
        try:
            if len(line) > MAX_LINE_CHARS:
                continue
            result = server.handle(json.loads(line))
            if result is not None:
                print(json.dumps(result), flush=True)
        except (ValueError, OSError, TypeError):
            continue


if __name__ == "__main__":
    main()
