"""Where an approved script routine runs: a bubblewrap box, or nowhere (docs/SCRIPT_ROUTINES.md).

It reuses the per-turn Linux sandbox (turn_sandbox.py) and, when the owner approved network access,
its HTTP(S) egress gate (turn_egress.py). There is no other way to start a script here: when the box
cannot be built or does not pass its check, NoIsolatedPlace is raised and nothing runs.

What the box is:
  filesystem  a new, empty root. /usr, /bin, /lib and a few /etc files are read-only; the bot's own
              workspace folder is the only writable host folder, at /workspace; /tmp is a small private
              tmpfs. The owner's home, the app's database and settings, other bots' folders, Docker and
              every host socket are simply not there.
  environment exactly PATH, HOME, LANG and TZ (plus the proxy address when network was approved).
  network     a private network namespace with no interface. With approved network, the only way out
              is the gate, which reaches public HTTP(S) addresses on ports 80 and 443 and nothing local.
  processes   a private PID namespace, no capabilities, at most MAX_PROCESSES processes.
  memory      MEMORY_BYTES of address space per process; /tmp and /dev/shm are capped.
  time        the caller's wall-clock limit; the whole box is killed when it passes.
It is not a virtual machine: the script shares the host kernel, can read the read-only system folders,
and CPU and disk use inside the workspace are not capped beyond the time limit.
"""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import signal
import stat
import sys
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path

from app.core import turn_egress, turn_sandbox
from app.core.config import settings
from app.core.turn_sandbox import SandboxUnavailable

MECHANISM = "bubblewrap"
OUTPUT_MAX_BYTES = 64 * 1024
MEMORY_BYTES = 512 * 1024 * 1024
MAX_PROCESSES = 64
TMP_BYTES = 64 * 1024 * 1024
BOX_PATH = "/usr/bin:/bin"
BOX_HOME = "/tmp/home"
BOX_WORKSPACE = "/workspace"
BOX_SCRIPT = "/run/script-routine/script.py"
BOX_HELPER = "/run/script-routine/turn_egress.py"
# Everything the script's environment holds. Nothing of the backend's own environment is passed on.
ENV_KEYS = ("PATH", "HOME", "LANG", "TZ")
PROXY_KEYS = ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy")
NO_PLACE = "There is no isolated place to run this script on this computer, so it did not run."

# Sets the limits inside the box (where the process count is this box's own), then becomes the script.
_LAUNCHER = (
    "import os,resource,sys\n"
    "a,n,c,p=sys.argv[1:5]\n"
    "for k,v in((resource.RLIMIT_AS,int(a)),(resource.RLIMIT_NPROC,int(n)),(resource.RLIMIT_CPU,int(c)),(resource.RLIMIT_CORE,0)):\n"
    "    resource.setrlimit(k,(v,v))\n"
    "os.environ.pop('PWD',None)\n"
    "os.execv(sys.executable,[sys.executable,'-I',p,*sys.argv[5:]])\n"
)
# Reports what the box looks like from inside. A UDP "connect" sends nothing: it only asks for a route.
_PROBE = (
    "import json,os,socket,sys\n"
    "try:\n"
    "    socket.socket(socket.AF_INET,socket.SOCK_DGRAM).connect(('192.0.2.1',9)); route=True\n"
    "except OSError:\n"
    "    route=False\n"
    "print(json.dumps({'pid':os.readlink('/proc/self/ns/pid'),'net':os.readlink('/proc/self/ns/net'),"
    "'env':sorted(os.environ),'canary':os.path.exists(sys.argv[1]),'route':route}))\n"
)


class NoIsolatedPlace(Exception):
    """The box cannot be provided. The script must not run anywhere else."""


@dataclass(frozen=True)
class Result:
    exit_code: int | None
    timed_out: bool
    stdout: bytes
    stderr: bytes
    truncated: bool
    duration_ms: int


def environment(timezone: str, *, network: bool = False) -> dict[str, str]:
    """The whole environment of a run."""
    env = {"PATH": BOX_PATH, "HOME": BOX_HOME, "LANG": "C.UTF-8", "TZ": timezone or "UTC"}
    if network:
        proxy = f"http://127.0.0.1:{turn_egress.PROXY_PORT}"
        env.update({name: proxy for name in PROXY_KEYS})
    return env


def _python() -> str:
    found = shutil.which("python3", path=BOX_PATH)
    if found is None:
        raise NoIsolatedPlace("python3 is not installed in the system folders the isolated box can see.")
    return found


def _box() -> list[str]:
    """The turn sandbox's base box, always with its own network namespace and without its environment."""
    if not settings.TURN_SANDBOX_ENABLED:
        # The operator turned the Linux sandbox off (or this is not Linux server mode). There is no other box.
        raise NoIsolatedPlace("The Linux turn sandbox is off on this computer (TURN_SANDBOX_ENABLED).")
    try:
        base = turn_sandbox._base()
    except SandboxUnavailable as exc:
        raise NoIsolatedPlace(str(exc)) from None
    result, index = [], 0
    while index < len(base):
        if base[index] == "--setenv":
            index += 3
            continue
        if base[index] == "--tmpfs" and base[index + 1] == "/tmp":
            result += ["--size", str(TMP_BYTES)]
        result.append(base[index])
        index += 1
    if "--unshare-net" not in result:
        result.append("--unshare-net")
    return result


def command(workspace: Path, script_file: Path, *, timezone: str, network: bool, timeout: int, extra: tuple[str, ...] = ()) -> list[str]:
    """The exact argv of one run. Everything after `--` runs inside the box."""
    work = Path(workspace).resolve(strict=True)
    if not work.is_dir():
        raise NoIsolatedPlace("The bot's workspace folder is missing.")
    from app.core import app_settings
    from app.services.local_claude_runner import workspace_dir
    from app.services.workspaces import canonical_workspace
    if work == workspace_dir():
        raise NoIsolatedPlace("This bot shares its folder with other bots. Give it its own folder first.")
    managed = canonical_workspace(app_settings.get("LOCAL_WORKSPACE_ROOT")) / "agents"
    try:
        # The same checks a turn's workspace passes: never the home, the database, credentials or a socket.
        turn_sandbox._check_grant(work, runtime=work != managed and turn_sandbox._contains(managed, work))
    except SandboxUnavailable as exc:
        raise NoIsolatedPlace(str(exc)) from None
    return _assemble(work, Path(script_file).resolve(strict=True), environment(timezone, network=network),
                     network=network, timeout=timeout, extra=extra)


def _assemble(work: Path, script_file: Path, env: dict[str, str], *, network: bool, timeout: int, extra: tuple[str, ...] = ()) -> list[str]:
    python = _python()
    args = [*_box(), "--clearenv"]
    for name, value in env.items():
        args += ["--setenv", name, value]
    args += ["--size", str(TMP_BYTES), "--tmpfs", "/dev/shm", "--dir", BOX_HOME,
             "--bind", str(work), BOX_WORKSPACE, "--ro-bind", str(script_file), BOX_SCRIPT]
    inner = [python, "-I", "-c", _LAUNCHER, str(MEMORY_BYTES), str(MAX_PROCESSES), str(timeout + 5), BOX_SCRIPT, *extra]
    seal = ["--remount-ro", "/", "--remount-ro", "/run", "--remount-ro", "/dev", "--chdir", BOX_WORKSPACE, "--"]
    if not network:
        return [*args, *seal, *inner]
    helper = str(Path(turn_egress.__file__).resolve())
    args += ["--ro-bind", "__TURN_EGRESS_SOCKET__", turn_egress.SOCKET_PATH, "--ro-bind", helper, BOX_HELPER]
    # The supervisor (outside) owns the gate; the bridge (inside) is the box's only route to it.
    return [sys.executable, helper, "supervise", *args, *seal, python, "-I", BOX_HELPER, "bridge", *inner]


async def _drain(stream, limit: int) -> tuple[bytes, bool]:
    kept, total = bytearray(), 0
    while True:
        chunk = await stream.read(65536)
        if not chunk:
            return bytes(kept), total > limit
        total += len(chunk)
        if len(kept) < limit:
            kept += chunk[: limit - len(kept)]


def _stop(process, sig) -> None:
    try:
        os.killpg(process.pid, sig)
    except (ProcessLookupError, PermissionError):
        pass


async def _execute(argv: list[str], env: dict[str, str], timeout: float) -> Result:
    started = time.monotonic()
    process = await asyncio.create_subprocess_exec(
        *argv, stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        env=env, cwd="/", start_new_session=True)
    readers = asyncio.gather(_drain(process.stdout, OUTPUT_MAX_BYTES), _drain(process.stderr, OUTPUT_MAX_BYTES))
    timed_out = False
    try:
        try:
            await asyncio.wait_for(asyncio.shield(process.wait()), timeout)
        except TimeoutError:
            timed_out = True
    finally:
        if process.returncode is None:
            # The box dies with its parent, so stopping the group stops every process the script started.
            _stop(process, signal.SIGTERM)
            try:
                await asyncio.wait_for(asyncio.shield(process.wait()), 2)
            except (TimeoutError, asyncio.CancelledError):
                _stop(process, signal.SIGKILL)
                await process.wait()
    try:
        (stdout, cut_out), (stderr, cut_err) = await asyncio.wait_for(readers, 5)
    except TimeoutError:
        # Something inside kept a pipe open after the box was killed: keep nothing more.
        _stop(process, signal.SIGKILL)
        stdout, cut_out, stderr, cut_err = b"", True, b"", True
    return Result(exit_code=None if timed_out else process.returncode, timed_out=timed_out, stdout=stdout, stderr=stderr,
                  truncated=cut_out or cut_err, duration_ms=int((time.monotonic() - started) * 1000))


def _host_env() -> dict[str, str]:
    # What bubblewrap itself (and the gate's supervisor) start with. The box's environment is set by --setenv.
    return {"PATH": "/usr/bin:/bin"}


def _private_dir() -> Path:
    return Path(tempfile.mkdtemp(prefix="open-dots-script-"))


async def probe() -> dict:
    """Build the real box around a harmless check and confirm it isolates. NoIsolatedPlace when it does not."""
    if not sys.platform.startswith("linux"):
        raise NoIsolatedPlace("Script routines need the Linux sandbox (bubblewrap); this computer has none.")
    _box()  # refuses before anything is written when the sandbox is off or missing
    folder = _private_dir()
    try:
        work = folder / "work"
        work.mkdir()
        script = folder / "probe.py"
        script.write_text(_PROBE, encoding="utf-8")
        canary = folder / "canary"
        canary.write_text("private", encoding="utf-8")
        argv = _assemble(work, script, environment("UTC"), network=False, timeout=10, extra=(str(canary),))
        try:
            done = await _execute(argv, _host_env(), 10)
        except OSError as exc:
            raise NoIsolatedPlace(f"The Linux sandbox could not start: {type(exc).__name__}.") from None
        try:
            seen = json.loads(done.stdout.decode("utf-8"))
        except ValueError:
            seen = None
        if (done.exit_code != 0 or not isinstance(seen, dict) or seen.get("canary") is not False
                or seen.get("pid") == os.readlink("/proc/self/ns/pid") or seen.get("net") == os.readlink("/proc/self/ns/net")
                or seen.get("env") != sorted(ENV_KEYS) or seen.get("route") is not False):
            raise NoIsolatedPlace("The Linux sandbox did not pass its check. Install bubblewrap and enable unprivileged user namespaces.")
        return {"mechanism": MECHANISM, "filesystem": "explicit mounts", "processes": "private PID namespace",
                "network": "none unless approved; then public HTTP(S) only"}
    finally:
        shutil.rmtree(folder, ignore_errors=True)


_checked: tuple[float, dict | None, str | None] | None = None


async def availability(*, fresh: bool = False) -> dict:
    """{"available": bool, "mechanism", "reason"}; remembered for a minute. A run always checks again."""
    global _checked
    now = time.monotonic()
    if not fresh and _checked is not None and now - _checked[0] < 60:
        details, reason = _checked[1], _checked[2]
    else:
        try:
            details, reason = await probe(), None
        except NoIsolatedPlace as exc:
            details, reason = None, str(exc)
        _checked = (now, details, reason)
    return {"available": details is not None, "mechanism": MECHANISM if details is not None else None, "reason": reason}


def forget() -> None:
    global _checked
    _checked = None


async def run(script: bytes, workspace: Path, *, timezone: str, network: bool, timeout: int) -> Result:
    """Run exactly `script` in the box. Raises NoIsolatedPlace instead of running anywhere else."""
    await probe()
    folder = _private_dir()
    try:
        script_file = folder / "script.py"
        script_file.write_bytes(script)
        script_file.chmod(stat.S_IRUSR)
        argv = command(workspace, script_file, timezone=timezone, network=network, timeout=timeout)
        try:
            return await _execute(argv, _host_env(), timeout)
        except OSError as exc:
            raise NoIsolatedPlace(f"The Linux sandbox could not start: {type(exc).__name__}.") from None
    finally:
        shutil.rmtree(folder, ignore_errors=True)
