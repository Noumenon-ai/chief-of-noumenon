"""Bind local-browser input permits to the broker's exact current origin."""
import json
import socket
from pathlib import Path
from urllib.parse import urlsplit

from app.computers import grants

INPUTS = frozenset({'browser_click', 'browser_fill', 'browser_type', 'browser_press', 'browser_dialog'})
READS = frozenset({'browser_open', 'browser_snapshot', 'browser_read', 'browser_screenshot', 'browser_tabs',
                   'browser_wait', 'browser_close', 'browser_restart'})


def origin(value: str) -> str | None:
    try:
        parts = urlsplit(value)
        if parts.scheme not in ('http', 'https') or not parts.hostname or parts.username or parts.password:
            return None
        port = parts.port
        host = parts.hostname.lower()
        if ':' in host:
            host = f'[{host}]'
        suffix = f':{port}' if port and port != (443 if parts.scheme == 'https' else 80) else ''
        return f'{parts.scheme}://{host}{suffix}'
    except (ValueError, TypeError):
        return None


def inspect(state: Path, name: str, arguments: dict) -> str | None:
    """Metadata from the trusted broker, never an origin supplied by the model."""
    try:
        record = json.loads((state / 'cdp.json').read_text())
        with socket.socket(socket.AF_UNIX) as connection:
            connection.settimeout(5)
            connection.connect(record['socket'])
            connection.sendall(json.dumps({'name': '__approval_origin', 'args': {'tool': name, 'arguments': arguments}}).encode() + b'\n')
            with connection.makefile('rb') as reply:
                result = json.loads(reply.readline(8192))
        value = result['content'][0]['text']
        return value if origin(value) == value else None
    except (OSError, ValueError, KeyError, TypeError, IndexError):
        return None


def bind(folder: Path, name: str, arguments: dict, site: str) -> None:
    grants.private_dir(folder)
    path = folder / ('origin-' + grants.key(name, arguments))
    path.write_text(json.dumps({'origin': site}))
    path.chmod(0o600)


def issue(folder: Path, name: str, arguments: dict) -> Path:
    """Adapters copy the inspected context to the exact one-use permit."""
    if name not in INPUTS:
        return grants.issue(folder, name, arguments)
    value = json.loads((folder / ('origin-' + grants.key(name, arguments))).read_text())
    if not value.get('origin') or origin(value['origin']) != value['origin']:
        raise OSError('Browser origin is unavailable')
    return grants.issue(folder, name, arguments, metadata=value)
