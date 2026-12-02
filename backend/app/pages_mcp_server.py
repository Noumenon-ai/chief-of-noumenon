"""A small stdio MCP server giving a turn the page tools (docs/PAGES.md).

It holds no credential and never touches the database. Each call is a request
file in the turn's private mailbox folder; the backend answers it for the bot
the turn belongs to (nothing in a request can name another bot), asks the
person where the conversation's approval mode requires it, and writes the reply
beside it (app/services/pages_bridge.py). The same transport as the memory and
team tools, with room for one page's HTML.
"""
import argparse
import json
import os
import sys
import time
from pathlib import Path
from uuid import uuid4

from app.services.page_tools import HTML_MAX_BYTES, TOOL_NAMES, definitions

# One JSON-RPC line: 512 KB of HTML, every byte of which may be escaped six-fold.
MAX_LINE_CHARS = 4_000_000


class Server:
    def __init__(self, mailbox):
        self.mailbox = Path(mailbox)
        self.tools = definitions()

    def call(self, name, arguments):
        if name not in TOOL_NAMES or not isinstance(arguments, dict):
            return {"error": "Unknown tool or invalid arguments."}
        html = arguments.get("html")
        if isinstance(html, str) and len(html.encode("utf-8", "replace")) > HTML_MAX_BYTES:
            return {"error": "The page HTML is larger than 512 KB. Make it smaller.", "code": "too_large"}
        token = uuid4().hex
        path = self.mailbox / f"req-{token}.json"
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps({"name": name, "arguments": arguments}), encoding="utf-8")
        os.replace(temporary, path)
        response = self.mailbox / f"resp-{token}.json"
        # The owning turn removes this folder on stop. A person may take
        # longer than a transport timeout to answer an approval.
        while self.mailbox.is_dir():
            if response.exists():
                result = json.loads(response.read_text(encoding="utf-8"))
                response.unlink(missing_ok=True)
                return result
            time.sleep(0.05)
        return {"error": "The turn stopped before the page was saved. Check with page_list before retrying."}

    def handle(self, message):
        method, identifier = message.get("method"), message.get("id")
        if identifier is None:
            return None
        if method == "initialize":
            result = {"protocolVersion": "2025-06-18", "capabilities": {"tools": {}},
                      "serverInfo": {"name": "pages", "version": "1"}}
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
