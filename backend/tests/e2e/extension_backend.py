"""Start the real backend for the Chrome extension's browser test
(frontend/tests/extension.browser.mjs), the way tests/e2e start it: its own
scratch folder, a fresh SQLite database, the fake `claude` CLI as the engine.

    python -m tests.e2e.extension_backend ROOT

Prints one JSON line ({"url", "plan", "root"}) when the server answers, then
runs until its standard input closes or it is terminated, and stops the server.
Nothing here is used by the application.
"""

import json
import signal
import sys
from pathlib import Path

from tests.e2e.backend import Backend


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print(__doc__, file=sys.stderr)
        return 2
    backend = Backend(Path(argv[0]).resolve())
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        backend.start()
        print(json.dumps({"url": backend.url, "plan": str(backend.plan), "root": str(backend.root)}), flush=True)
        sys.stdin.read()
    finally:
        backend.stop()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
