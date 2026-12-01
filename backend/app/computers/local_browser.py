"""A headless Chromium started on this machine for one agent, with no Docker computer.

The broker (desktop-image/od-browser) is the same program the desktop container runs. Here it is
started as a process of its own, in its own session, with its own socket, debug port and profile,
and it starts Chromium. Killing the broker's process group therefore ends both.

Only the sandbox or a local install runs this. A control plane that signs many people in sets
HOST_EXECUTION_DISABLED and never gets here (core/host_exec.py).

Standard library only: the computer tool server that uses it is a child process with a minimal
environment.
"""

import importlib.util
import hashlib
import contextlib
import fcntl
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Callable

from app.computers import local_browser_guard as guard
from app.core import engine_processes, host_exec

BROKER_ENV = "OPEN_DOTS_BROWSER_BROKER"
CHROME_ENV = "OPEN_DOTS_BROWSER_CHROME"
CDP_FILE = "cdp.json"  # in the state dir: where the app finds this browser's debug port for the live view
CHROME_NAMES = ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser")
START_SECONDS = 20
REQUEST_SECONDS = 45
MAX_REPLY_BYTES = 2_000_000
_AGENT = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$")
_PORTS: set[int] = set()
_PORT_LOCK = threading.Lock()


def _bookkeeping(call, *args):
    """engine_processes logs to stdout, which here is the MCP channel: send anything it prints to stderr."""
    with contextlib.redirect_stdout(sys.stderr):
        return call(*args)


class LocalBrowserError(RuntimeError):
    pass


def broker_path() -> Path:
    override = os.environ.get(BROKER_ENV, "").strip()
    if override:
        return Path(override)
    # backend/app/computers/local_browser.py -> repo root / desktop-image / od-browser
    return Path(__file__).resolve().parents[3] / "desktop-image" / "od-browser"


def runtime_available() -> bool:
    return importlib.util.find_spec("playwright") is not None


def find_chrome() -> str | None:
    override = os.environ.get(CHROME_ENV, "").strip()
    if override:
        return override if Path(override).is_file() and _runs(override) else None
    for name in CHROME_NAMES:
        found = shutil.which(name)
        if found and _runs(found):
            return found
    return None


def _runs(binary: str) -> bool:
    """A PATH match can be a wrapper whose app is gone, so ask it for its version."""
    try:
        done = subprocess.run([binary, "--version"], capture_output=True, timeout=10)
    except (OSError, subprocess.SubprocessError):
        return False
    return done.returncode == 0


# A cold first start of Chromium on a slow machine can take well over ten seconds; the
# result is cached per binary version, so a longer wait costs nothing afterwards.
PROBE_SECONDS = 30
SANDBOX_WARNING = "Chromium's own sandbox is unavailable with this browser; prefer Google Chrome or your distribution's Chromium"


def snap_name(binary: str) -> str | None:
    # /snap/bin/chromium is commonly a symlink to /usr/bin/snap, so retain
    # the invoked app name as well as inspecting the resolved executable.
    path = Path(binary).absolute()
    resolved = path.resolve()
    for candidate in (resolved, path):
        parts = candidate.parts
        if len(parts) >= 4 and parts[1] == "snap":
            name = parts[3].split(".", 1)[0] if parts[2] == "bin" else parts[2]
            if re.fullmatch(r"[a-z0-9][a-z0-9-]*", name):
                return name
    return None


def browser_profile_root(root: Path, binary: str) -> Path:
    name = snap_name(binary)
    return Path.home() / "snap" / name / "common/chief-of-noumenon/browser-profiles" if name else root


def agent_profiles(root: Path, agent: str) -> list[Path]:
    """Include previous snap selections so switching/uninstalling a browser cannot strand cookies."""
    if not _AGENT.fullmatch(agent):
        raise LocalBrowserError("Invalid agent name for a browser profile.")
    return [root / agent, *sorted((Path.home() / "snap").glob(
        f"*/common/chief-of-noumenon/browser-profiles/{agent}"))]


def sandbox_usable(binary: str, profile_root: Path) -> bool:
    """Probe the selected browser, not Python's namespace permissions.

    Persist only the decision, keyed by invoked/resolved path and browser version,
    so the settings process and per-turn brokers share it. Other launch failures
    must never silently disable Chromium's sandbox.
    """
    try:
        version = subprocess.run([binary, "--version"], capture_output=True, timeout=PROBE_SECONDS)
        if version.returncode:
            raise LocalBrowserError("Could not read the selected browser's version.")
        key = hashlib.sha256(json.dumps([str(Path(binary).absolute()), str(Path(binary).resolve()),
                                        version.stdout.decode(errors="replace").strip()]).encode()).hexdigest()
        cache = profile_root / ".sandbox-probes"
        cache.mkdir(parents=True, exist_ok=True, mode=0o700)
        with (cache / (key + ".lock")).open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            result_file = cache / (key + ".json")
            try:
                result = json.loads(result_file.read_text())
                if type(result.get("usable")) is bool:
                    return result["usable"]
            except (OSError, ValueError, AttributeError):
                pass
            # Snap's own app data is writable under its confinement; hidden home
            # directories are not, including the normal Chief data directory.
            probe_root = browser_profile_root(profile_root, binary)
            probe_root.mkdir(parents=True, exist_ok=True, mode=0o700)
            with tempfile.TemporaryDirectory(prefix=".sandbox-probe-", dir=probe_root) as profile:
                env = {**os.environ, "HOME": str(Path.home()) if snap_name(binary) else profile,
                       "XDG_CONFIG_HOME": str(Path(profile) / "config"),
                       "XDG_CACHE_HOME": str(Path(profile) / "cache")}
                process = subprocess.Popen([
                    binary, "--headless", f"--user-data-dir={profile}", "--no-first-run",
                    "--no-default-browser-check", "--disable-background-networking",
                    "--disable-component-update", "--disable-crash-reporter",
                    "--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>",
                    "--dump-dom", "data:text/html,<title>Sandbox probe</title>",
                ], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                    start_new_session=True, env=env)
                try:
                    _, stderr = process.communicate(timeout=PROBE_SECONDS)
                finally:
                    # Also reap Chromium children when its launcher exits first.
                    with contextlib.suppress(ProcessLookupError):
                        os.killpg(process.pid, signal.SIGKILL)
                    process.communicate()
                if process.returncode == 0:
                    usable = True
                elif any(error in stderr.lower() for error in (
                    b"no usable sandbox", b"running as root without --no-sandbox is not supported",
                    b"the suid sandbox helper binary was found, but is not configured correctly",
                )):
                    usable = False
                else:
                    raise LocalBrowserError("The selected browser could not start its sandbox probe. Check the browser installation and profile permissions.")
            result_file.write_text(json.dumps({"usable": usable}))
            result_file.chmod(0o600)
            return usable
    except subprocess.TimeoutExpired:
        raise LocalBrowserError("The selected browser's sandbox probe timed out. Check the browser installation.") from None
    except (OSError, subprocess.SubprocessError):
        raise LocalBrowserError("The selected browser's sandbox probe could not run. Check the browser installation and profile permissions.") from None


def free_port() -> int:
    # Brokers start Chromium lazily. Keep their ports distinct even before the
    # first tool call makes Chromium bind its debugging listener.
    with _PORT_LOCK:
        for _ in range(100):
            with socket.socket() as probe:
                probe.bind(("127.0.0.1", 0))
                port = probe.getsockname()[1]
            if port not in _PORTS:
                _PORTS.add(port)
                return port
    raise LocalBrowserError("No browser debugging port is available. Try again.")


class LocalBrowser:
    """One agent's browser. `request` starts it on first use; `release` ends it."""

    def __init__(
        self,
        profile_root: Path,
        agent: str,
        *,
        proxy_server: str | None = None,
        chrome: str | None = None,
        idle_seconds: int = 1800,
        registry: Path | None = None,
        state_dir: Path | None = None,
        max_browsers: int | None = None,
        held: Callable[[Path], bool] = lambda state: False,
        popen: Callable = subprocess.Popen,
    ) -> None:
        if not _AGENT.fullmatch(agent):
            raise LocalBrowserError("Invalid agent name for a browser profile.")
        self.profile_root = Path(profile_root)
        self.agent = agent
        self.profile = self.profile_root / agent
        self.proxy_server = proxy_server
        self.chrome = chrome
        self.idle_seconds = idle_seconds
        self.popen = popen
        self.registry, self.state_dir, self.max_browsers, self.held = registry, state_dir, max_browsers, held
        self.profile_lock = None
        self.process: subprocess.Popen | None = None
        self.runtime: Path | None = None
        self.port = 0
        self.no_sandbox: bool | None = None  # the recorded sandbox decision, once started

    @property
    def socket_path(self) -> Path:
        assert self.runtime is not None
        return self.runtime / "broker.sock"

    def running(self) -> bool:
        return self.process is not None and self.process.poll() is None

    def start(self) -> None:
        if self.running():
            return
        host_exec.ensure_allowed("a browser")
        chrome = self.chrome or find_chrome()
        if not chrome:
            raise LocalBrowserError("No Chrome or Chromium is installed here.")
        broker = broker_path()
        if not broker.is_file():
            raise LocalBrowserError("The browser broker is missing.")
        self.release()
        self.no_sandbox = not sandbox_usable(chrome, self.profile_root)
        self.profile = browser_profile_root(self.profile_root, chrome) / self.agent
        lock_root = self.state_dir or self.profile.parent
        lock_root.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.profile_lock = (lock_root / (self.profile.name + ".lock")).open("a")
        try:
            fcntl.flock(self.profile_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self.profile_lock.close()
            self.profile_lock = None
            raise LocalBrowserError("This agent's browser is in use by another conversation.") from None
        if self.registry and self.max_browsers:
            refusal = guard.make_room(self.registry, self.profile.name, self.max_browsers, held=self.held)
            if refusal:
                raise LocalBrowserError(refusal)
        self.profile.mkdir(parents=True, exist_ok=True, mode=0o700)
        os.chmod(self.profile, 0o700)
        # A short, private folder: unix socket paths are limited to about 100 characters.
        self.runtime = Path(tempfile.mkdtemp(prefix="odb"))
        self.port = free_port()
        browser_home = self.profile / "browser-home"
        browser_home.mkdir(mode=0o700, exist_ok=True)
        env = engine_processes.mark({
            **{k: v for k, v in os.environ.items() if k in {"PATH", "HOME", "LANG", "LC_ALL", "TMPDIR"}},
            "HOME": str(Path.home()) if snap_name(chrome) else str(browser_home),
            "XDG_CONFIG_HOME": str(browser_home / "config"),
            "XDG_CACHE_HOME": str(browser_home / "cache"),
            "OD_BROWSER_SOCKET": str(self.socket_path),
            "OD_BROWSER_LOCK": str(self.runtime / "start.lock"),
            "OD_BROWSER_PROFILE": str(self.profile),
            "OD_BROWSER_PORT": str(self.port),
            "OD_BROWSER_CHROME": chrome,
            "OD_BROWSER_HEADLESS": "1",
            "OD_BROWSER_NO_SANDBOX": "1" if self.no_sandbox else "0",
            "OD_BROWSER_IDLE_SECONDS": str(self.idle_seconds),
        })
        if self.proxy_server:
            env["OD_BROWSER_PROXY"] = self.proxy_server
        self.process = self.popen(
            [sys.executable, str(broker), "--serve"], env=env, cwd=str(self.runtime),
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
        _bookkeeping(engine_processes.record, self.process.pid, "od-browser")
        guard.protect_app(self.process.pid)  # the broker's children (Chromium) inherit the raised score
        if self.registry:
            guard.register(self.registry, self.profile.name, self.process.pid, self.state_dir or self.runtime)
        deadline = time.monotonic() + START_SECONDS
        while time.monotonic() < deadline:
            if not self.running():
                self.release()
                raise LocalBrowserError("The browser broker exited at start.")
            if self.socket_path.exists():
                self._publish_port()
                return
            time.sleep(.05)
        self.release()
        raise LocalBrowserError("The browser broker did not start.")

    def _publish_port(self, target: str | None = None) -> None:
        """Tell the app which loopback port Chromium listens on, so the person can watch and take over.
        The file lives in the private state folder and goes away with the browser."""
        if not self.state_dir or not self.process:
            return
        try:
            self.state_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
            tmp = self.state_dir / f".{CDP_FILE}.{os.getpid()}"
            tmp.write_text(json.dumps({"port": self.port, "pid": self.process.pid, "socket": str(self.socket_path), **({"target": target} if target else {})}))
            tmp.chmod(0o600)
            os.replace(tmp, self.state_dir / CDP_FILE)
        except OSError:
            pass

    def request(self, payload: dict) -> dict:
        """Send one broker request (name, args, owner, epoch) and return its MCP-shaped result."""
        self.start()
        if self.registry:
            guard.touch(self.registry, self.profile.name, self.process.pid, self.state_dir or self.runtime)
        data = json.dumps(payload).encode() + b"\n"
        if len(data) > 65537:
            raise LocalBrowserError("Browser request too large.")
        try:
            with socket.socket(socket.AF_UNIX) as connection:
                connection.settimeout(REQUEST_SECONDS)
                connection.connect(str(self.socket_path))
                connection.sendall(data)
                with connection.makefile("rb") as reply:
                    raw = reply.readline(MAX_REPLY_BYTES)
        except (OSError, TimeoutError) as exc:
            raise LocalBrowserError("The browser did not answer.") from exc
        try:
            result = json.loads(raw)
        except ValueError as exc:
            raise LocalBrowserError("Invalid browser response.") from exc
        if not isinstance(result, dict) or "content" not in result:
            raise LocalBrowserError("Invalid browser response.")
        target = result.pop("_active_target", None)
        if isinstance(target, str) and target.isalnum():
            self._publish_port(target)
        return result

    def release(self) -> None:
        """End the broker and Chromium together. Safe to call twice."""
        process, self.process = self.process, None
        if process is not None:
            pid = process.pid
            for sig in (signal.SIGTERM, signal.SIGKILL):
                try:
                    os.killpg(pid, sig)
                except (ProcessLookupError, PermissionError, OSError):
                    break
                try:
                    process.wait(timeout=5 if sig == signal.SIGTERM else 2)
                    break
                except subprocess.TimeoutExpired:
                    continue
            # Chromium may outlive a broker that died first; the group is still ours.
            try:
                os.killpg(pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError, OSError):
                pass
            _bookkeeping(engine_processes.forget, pid)
            if self.registry:
                guard.unregister(self.registry, self.profile.name)
            if self.state_dir:
                (self.state_dir / CDP_FILE).unlink(missing_ok=True)
        runtime, self.runtime = self.runtime, None
        if runtime is not None:
            shutil.rmtree(runtime, ignore_errors=True)
        if self.profile_lock is not None:
            self.profile_lock.close()
            self.profile_lock = None
        with _PORT_LOCK:
            _PORTS.discard(self.port)
        self.port = 0
