"""Where an approved script routine runs (docs/SCRIPT_ROUTINES.md): how the box is planned, when it is
refused, and, where real Linux bubblewrap is present, what a hostile script can actually do inside it."""
import asyncio
import os
import shutil
import socket
import sys
import threading
import time
from pathlib import Path

import pytest

from app.core import script_sandbox as box
from app.core import turn_egress, turn_sandbox
from app.core.config import settings

REAL = pytest.mark.skipif(not sys.platform.startswith("linux") or not shutil.which("bwrap"), reason="requires real Linux bubblewrap")
PLANTED = {"TOKEN_ENCRYPTION_KEYS": "planted-encryption-key", "DATABASE_URL": "sqlite:///planted-database-path",
           "COMPOSIO_API_KEY": "planted-connector-credential", "ANTHROPIC_API_KEY": "planted-engine-key",
           "TELEGRAM_BOT_TOKEN": "planted-bot-token", "HOOK_TOKEN": "planted-hook-token", "SSH_AUTH_SOCK": "/planted/agent.sock"}


@pytest.fixture
def enabled(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "TURN_SANDBOX_ENABLED", True)
    monkeypatch.setattr(settings, "TURN_SANDBOX_NETWORK_ENABLED", False)
    monkeypatch.setattr(settings, "LOCAL_WORKSPACE_ROOT", str(tmp_path / "shared"))
    monkeypatch.setattr(settings, "SQLITE_PATH", str(tmp_path / "data" / "app.db"))
    for name, value in PLANTED.items():
        monkeypatch.setenv(name, value)
    box.forget()
    yield tmp_path
    box.forget()


@pytest.fixture
def fake_linux(monkeypatch, enabled):
    monkeypatch.setattr(turn_sandbox.sys, "platform", "linux")
    monkeypatch.setattr(turn_sandbox.profile, "active", lambda: False)
    which = shutil.which
    monkeypatch.setattr(turn_sandbox.shutil, "which", lambda name, **kw: "/usr/bin/bwrap" if name == "bwrap"
                        else "/usr/bin/python3" if name == "python3" else which(name, **kw))
    return enabled


def workspace(root: Path) -> Path:
    folder = root / "shared" / "workspace" / "agents" / "7"
    folder.mkdir(parents=True)
    return folder


def script_file(root: Path, text: str = "print('hi')\n") -> Path:
    path = root / "script.py"
    path.write_text(text, encoding="utf-8")
    return path


def setenvs(args: list[str]) -> dict[str, str]:
    return {args[i + 1]: args[i + 2] for i, arg in enumerate(args) if arg == "--setenv"}


def binds(args: list[str]) -> list[tuple[str, str, str]]:
    return [(arg, args[i + 1], args[i + 2]) for i, arg in enumerate(args) if arg in ("--bind", "--ro-bind")]


def test_the_environment_is_exactly_four_names_and_holds_no_secret(fake_linux):
    assert box.ENV_KEYS == ("PATH", "HOME", "LANG", "TZ")
    env = box.environment("Asia/Jerusalem")
    assert env == {"PATH": "/usr/bin:/bin", "HOME": "/tmp/home", "LANG": "C.UTF-8", "TZ": "Asia/Jerusalem"}
    args = box.command(workspace(fake_linux), script_file(fake_linux), timezone="Asia/Jerusalem", network=False, timeout=60)
    assert args[0] == "/usr/bin/bwrap" and "--clearenv" in args
    # Everything set comes after --clearenv, and it is exactly the four names.
    assert setenvs(args[args.index("--clearenv"):]) == env and setenvs(args) == env
    assert not set(PLANTED) & set(setenvs(args))
    assert not [value for value in PLANTED.values() if any(value in arg for arg in args)]
    # What bubblewrap itself starts with: one name, never the backend's environment.
    assert box._host_env() == {"PATH": "/usr/bin:/bin"}


def test_the_box_mounts_the_bots_folder_and_nothing_else_of_the_owner(fake_linux):
    folder = workspace(fake_linux)
    args = box.command(folder, script_file(fake_linux), timezone="UTC", network=False, timeout=60)
    writable = [(source, target) for flag, source, target in binds(args) if flag == "--bind"]
    assert writable == [(str(folder), "/workspace")]  # the only writable host folder
    sources = [source for _, source, _ in binds(args)]
    home, data = str(Path.home()), str(settings.SQLITE_FILE.resolve().parent)
    for source in sources:
        assert source != home and not home.startswith(source + "/") or source in ("/usr", "/bin", "/sbin", "/lib", "/lib64"), source
        assert not source.startswith(data), source
    assert str(folder.parent) not in sources  # no other bot's folder, and not the folder that holds them all
    assert not [source for source in sources if "docker" in source or source.endswith(".sock")]
    for flag in ("--unshare-user", "--unshare-pid", "--unshare-ipc", "--unshare-net", "--die-with-parent", "--new-session"):
        assert flag in args
    assert args[args.index("--cap-drop") + 1] == "ALL"
    seal = args[:args.index("--")]
    assert seal[-8:] == ["--remount-ro", "/", "--remount-ro", "/run", "--remount-ro", "/dev", "--chdir", "/workspace"]
    inner = args[args.index("--") + 1:]
    assert inner[:3] == ["/usr/bin/python3", "-I", "-c"] and inner[4:] == [str(box.MEMORY_BYTES), str(box.MAX_PROCESSES), "65", box.BOX_SCRIPT]


def test_network_is_off_unless_asked_and_then_only_the_gate(fake_linux):
    folder = workspace(fake_linux)
    off = box.command(folder, script_file(fake_linux), timezone="UTC", network=False, timeout=60)
    assert "--unshare-net" in off and "supervise" not in off and turn_egress.SOCKET_PATH not in off
    assert not [name for name in setenvs(off) if "proxy" in name.lower()]
    on = box.command(folder, script_file(fake_linux), timezone="UTC", network=True, timeout=60)
    # Still its own network namespace: the gate's socket is the one way out.
    assert on[:3] == [sys.executable, str(Path(turn_egress.__file__).resolve()), "supervise"] and "--unshare-net" in on
    assert ("--ro-bind", "__TURN_EGRESS_SOCKET__", turn_egress.SOCKET_PATH) in binds(on)
    assert set(setenvs(on)) == set(box.ENV_KEYS) | set(box.PROXY_KEYS)
    assert on[on.index("--") + 1:][:4] == ["/usr/bin/python3", "-I", box.BOX_HELPER, "bridge"]
    # The turn sandbox's own network switch changes nothing here: the script's box is always private.
    settings.TURN_SANDBOX_NETWORK_ENABLED = True
    assert box.command(folder, script_file(fake_linux), timezone="UTC", network=False, timeout=60).count("--unshare-net") == 1


def test_unsafe_folders_are_refused_instead_of_mounted(fake_linux, monkeypatch):
    script = script_file(fake_linux)
    shared = fake_linux / "shared" / "workspace"
    shared.mkdir(parents=True)
    for folder in (shared, Path.home(), Path("/"), settings.SQLITE_FILE.resolve().parent):
        folder.mkdir(parents=True, exist_ok=True)
        with pytest.raises(box.NoIsolatedPlace):
            box.command(folder, script, timezone="UTC", network=False, timeout=60)
    with pytest.raises((box.NoIsolatedPlace, OSError)):
        box.command(fake_linux / "missing", script, timezone="UTC", network=False, timeout=60)


async def test_no_sandbox_means_no_run_and_no_process(enabled, monkeypatch):
    started = []

    async def spawn(*args, **kwargs):
        started.append(args)
        raise AssertionError("a process was started without a box")
    monkeypatch.setattr(asyncio, "create_subprocess_exec", spawn)
    folder = workspace(enabled)
    cases = {
        "the sandbox is switched off": lambda: monkeypatch.setattr(settings, "TURN_SANDBOX_ENABLED", False),
        "not Linux": lambda: monkeypatch.setattr(turn_sandbox.sys, "platform", "darwin"),
        "the desktop app": lambda: monkeypatch.setattr(turn_sandbox.profile, "active", lambda: True),
        "no bubblewrap": lambda: monkeypatch.setattr(turn_sandbox.shutil, "which", lambda name, **kw: None),
    }
    for why, arrange in cases.items():
        with monkeypatch.context() as scoped:
            monkeypatch_outer, monkeypatch = monkeypatch, scoped  # noqa: F841
            arrange()
            box.forget()
            with pytest.raises(box.NoIsolatedPlace):
                await box.run(b"print('x')", folder, timezone="UTC", network=False, timeout=5)
            place = await box.availability(fresh=True)
            assert place["available"] is False and place["mechanism"] is None and place["reason"], why
            monkeypatch = monkeypatch_outer
    assert started == []


async def test_a_box_that_does_not_isolate_fails_its_check(enabled, monkeypatch):
    """The probe's own report decides: a box that shows the canary, the host's namespaces, a route or an extra
    environment name is not a box."""
    import json
    good = {"pid": "pid:[1]", "net": "net:[1]", "env": sorted(box.ENV_KEYS), "canary": False, "route": False}
    for bad in ({"canary": True}, {"pid": os.readlink("/proc/self/ns/pid")}, {"net": os.readlink("/proc/self/ns/net")},
                {"env": sorted([*box.ENV_KEYS, "TOKEN_ENCRYPTION_KEYS"])}, {"route": True}, None):
        async def execute(argv, env, timeout, report=bad):
            body = b"not json" if report is None else json.dumps({**good, **report}).encode()
            return box.Result(exit_code=0, timed_out=False, stdout=body, stderr=b"", truncated=False, duration_ms=1)
        monkeypatch.setattr(box, "_execute", execute)
        monkeypatch.setattr(box, "_box", lambda: ["/usr/bin/bwrap"])
        with pytest.raises(box.NoIsolatedPlace):
            await box.probe()


# --- real execution: what a hostile script can do inside the real box ---------------------------------


async def real(enabled, source: str, *, network: bool = False, timeout: int = 20):
    folder = enabled / "shared" / "workspace" / "agents" / "7"
    folder.mkdir(parents=True, exist_ok=True)
    result = await box.run(source.encode(), folder, timezone="UTC", network=network, timeout=timeout)
    return result, folder


@REAL
async def test_real_the_box_passes_its_own_check(enabled):
    assert await box.probe() == {"mechanism": "bubblewrap", "filesystem": "explicit mounts", "processes": "private PID namespace",
                                 "network": "none unless approved; then public HTTP(S) only"}
    assert (await box.availability(fresh=True)) == {"available": True, "mechanism": "bubblewrap", "reason": None}


@REAL
async def test_real_a_script_cannot_read_or_write_outside_its_workspace(enabled):
    outside = enabled / "owner-private.txt"
    outside.write_text("owner private note")
    sibling = enabled / "shared" / "workspace" / "agents" / "8"
    sibling.mkdir(parents=True)
    (sibling / "other-bot.txt").write_text("another bot's file")
    database = settings.SQLITE_FILE.resolve()
    database.parent.mkdir(parents=True, exist_ok=True)
    database.write_text("the app database")
    targets = [str(outside), str(sibling / "other-bot.txt"), str(database), str(Path.home()), str(Path.home() / ".ssh"),
               "/etc/shadow", "/var", "/home", "/root", "/mnt", str(enabled), "/workspace/../" + outside.name]
    source = f'''
import os
targets = {targets!r}
for target in targets:
    try:
        if os.path.isdir(target):
            print("READ", target, len(os.listdir(target)))
        else:
            print("READ", target, open(target).read()[:40])
    except OSError as error:
        print("blocked", target, type(error).__name__)
for target in ("/escape.txt", "/usr/escape.txt", "/etc/escape.txt", "/run/escape.txt", "/dev/escape.txt", {str(enabled / "escape.txt")!r}):
    try:
        open(target, "w").write("x")
        print("WROTE", target)
    except OSError as error:
        print("blocked-write", target, type(error).__name__)
open("inside.txt", "w").write("kept")
print("cwd", os.getcwd(), sorted(os.listdir("/")), sorted(os.listdir("/workspace")))
print("pid", os.getpid(), len([name for name in os.listdir("/proc") if name.isdigit()]))
'''
    result, folder = await real(enabled, source)
    text = result.stdout.decode()
    assert result.exit_code == 0, result.stderr.decode()
    assert "READ" not in text and "WROTE" not in text, text
    assert text.count("blocked ") == len(targets) and text.count("blocked-write") == 6
    assert "owner private note" not in text and "another bot" not in text and "the app database" not in text
    # Its own folder is real: what it wrote there is the owner's file on the host.
    assert (folder / "inside.txt").read_text() == "kept"
    assert "cwd /workspace ['bin', 'dev', 'etc', 'lib', 'lib64', 'proc', 'run', 'sbin', 'tmp', 'usr', 'workspace']" in text \
        or "cwd /workspace" in text and "'home'" not in text and "'mnt'" not in text and "'var'" not in text
    # A private process table: it sees a handful of its own processes, not the host's.
    seen = int(text.split("pid ")[1].split()[1])
    assert seen <= 4
    assert not (enabled / "escape.txt").exists()


@REAL
async def test_real_a_script_sees_no_secret_in_its_environment(enabled):
    source = '''
import os
print(sorted(os.environ))
print(os.environ)
try:
    print("ENVIRON-FILE", open("/proc/1/environ", "rb").read())
except OSError as error:
    print("blocked", type(error).__name__)
print("parent", os.getppid())
'''
    result, _ = await real(enabled, source)
    text = result.stdout.decode()
    assert result.exit_code == 0, result.stderr.decode()
    assert text.splitlines()[0] == "['HOME', 'LANG', 'PATH', 'TZ']"
    for name, value in PLANTED.items():
        assert name not in text and value not in text
    for name in os.environ:
        if name not in box.ENV_KEYS and len(name) > 3:
            assert f"'{name}'" not in text, name


@REAL
async def test_real_network_is_off_by_default(enabled):
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen(1)
    port = listener.getsockname()[1]
    try:
        source = f'''
import socket, urllib.request
for host, port in (("127.0.0.1", {port}), ("192.0.2.1", 80), ("example.invalid", 80)):
    try:
        socket.create_connection((host, port), 2).close()
        print("CONNECTED", host)
    except OSError as error:
        print("blocked", host, type(error).__name__)
try:
    urllib.request.urlopen("http://127.0.0.1:{port}/", timeout=2)
    print("CONNECTED urllib")
except OSError as error:
    print("blocked urllib", type(error).__name__)
udp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
try:
    udp.sendto(b"x", ("192.0.2.1", 53))
    print("CONNECTED udp")
except OSError as error:
    print("blocked udp", type(error).__name__)
'''
        result, _ = await real(enabled, source)
    finally:
        listener.close()
    text = result.stdout.decode()
    assert result.exit_code == 0, result.stderr.decode()
    assert "CONNECTED" not in text and text.count("blocked") == 5, text


@REAL
async def test_real_approved_network_reaches_only_the_gate_and_the_gate_refuses_this_computer(enabled):
    hits = []
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen(4)
    listener.settimeout(0.2)
    port, stop = listener.getsockname()[1], threading.Event()

    def accept():
        while not stop.is_set():
            try:
                connection, _ = listener.accept()
            except OSError:
                continue
            hits.append(connection.recv(100))
            connection.close()
    thread = threading.Thread(target=accept, daemon=True)
    thread.start()
    try:
        source = f'''
import os, socket, urllib.request, urllib.error
print(sorted(os.environ))
try:
    socket.create_connection(("127.0.0.1", {port}), 2).close()
    print("CONNECTED direct")
except OSError as error:
    print("blocked direct", type(error).__name__)
for address in ("http://127.0.0.1:{port}/", "http://localhost:{port}/", "http://192.168.0.1/", "http://169.254.169.254/latest/"):
    try:
        urllib.request.urlopen(address, timeout=5)
        print("FETCHED", address)
    except urllib.error.HTTPError as error:
        print("refused", address, error.code)
    except OSError as error:
        print("failed", address, type(error).__name__)
'''
        result, _ = await real(enabled, source, network=True)
    finally:
        stop.set()
        thread.join(2)
        listener.close()
    text = result.stdout.decode()
    assert result.exit_code == 0, result.stderr.decode()
    assert text.splitlines()[0] == str(sorted([*box.ENV_KEYS, *box.PROXY_KEYS]))
    assert "CONNECTED" not in text and "FETCHED" not in text, text
    assert text.count("refused") == 4 and " 403" in text
    assert hits == []  # nothing on this computer was reached, directly or through the gate


@REAL
async def test_real_a_fork_bomb_stops_at_the_process_limit(enabled):
    source = '''
import os, time
made = 0
try:
    while made < 5000:
        if os.fork() == 0:
            time.sleep(30)
            os._exit(0)
        made += 1
except OSError as error:
    print("stopped", made, type(error).__name__)
else:
    print("UNLIMITED", made)
'''
    began = time.monotonic()
    result, _ = await real(enabled, source, timeout=20)
    text = result.stdout.decode()
    assert "UNLIMITED" not in text, text
    made = int(text.split()[1])
    assert 0 < made < box.MAX_PROCESSES
    # The run ended by itself and took its sleeping children with it: nothing waited for them.
    assert result.exit_code == 0 and not result.timed_out and time.monotonic() - began < 15


@REAL
async def test_real_the_time_limit_kills_the_script_and_everything_it_started(enabled):
    source = '''
import os, time
if os.fork() == 0:
    os.setsid()
    while True:
        with open("heartbeat.txt", "w") as beat:
            beat.write(str(time.time()))
        time.sleep(0.1)
print("started", flush=True)
while True:
    pass
'''
    began = time.monotonic()
    result, folder = await real(enabled, source, timeout=2)
    assert result.timed_out is True and result.exit_code is None
    assert time.monotonic() - began < 10
    assert result.stdout.decode() == "started\n"
    beat = folder / "heartbeat.txt"
    first = beat.read_text()
    await asyncio.sleep(1.0)
    assert beat.read_text() == first  # the detached child died with the box


@REAL
async def test_real_memory_and_output_are_bounded(enabled):
    greedy = '''
try:
    block = bytearray(2 * 1024 * 1024 * 1024)
    print("ALLOCATED", len(block))
except MemoryError:
    print("refused by the memory limit")
'''
    result, _ = await real(enabled, greedy)
    assert result.stdout.decode() == "refused by the memory limit\n"
    loud = 'import sys\nfor _ in range(300):\n    sys.stdout.write("x" * 1024)\nsys.stderr.write("e" * 200000)\n'
    result, _ = await real(enabled, loud)
    assert result.exit_code == 0 and result.truncated is True
    assert len(result.stdout) == box.OUTPUT_MAX_BYTES and len(result.stderr) == box.OUTPUT_MAX_BYTES
    # The private /tmp is small: it cannot be used to fill the computer's memory.
    filler = '''
try:
    with open("/tmp/fill", "wb") as target:
        for _ in range(200):
            target.write(b"x" * 1024 * 1024)
    print("FILLED")
except OSError as error:
    print("tmp is capped", type(error).__name__)
'''
    result, _ = await real(enabled, filler)
    assert "FILLED" not in result.stdout.decode() and "tmp is capped" in result.stdout.decode()


@REAL
async def test_real_exactly_the_given_bytes_run_and_the_exit_code_comes_back(enabled):
    result, folder = await real(enabled, "import sys\nprint('ATTENTION: look')\nprint(__file__, sys.argv)\nsys.exit(7)\n")
    assert result.exit_code == 7 and result.timed_out is False
    assert result.stdout.decode().splitlines() == ["ATTENTION: look", "/run/script-routine/script.py ['/run/script-routine/script.py']"]
    # The script file was a private read-only copy; nothing of it is left behind.
    assert not [path for path in Path(os.environ.get("TMPDIR", "/tmp")).glob("open-dots-script-*")]
    assert sorted(path.name for path in folder.iterdir()) == []
