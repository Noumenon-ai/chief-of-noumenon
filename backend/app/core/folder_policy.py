"""One policy for user-selected workspaces, folder browsing and sandbox grants."""
import os
from pathlib import Path

from app.core.config import settings


def contains(parent: Path, child: Path) -> bool:
    return parent == child or parent in child.parents


def canonical(value: str | Path) -> Path:
    text = str(value)
    if not text or len(text) > 4096 or any(ord(c) < 32 for c in text):
        raise ValueError("Choose an absolute folder path.")
    path = Path(text).expanduser()
    if not path.is_absolute():
        raise ValueError("Choose an absolute folder path.")
    return path.resolve()


def protected_folders() -> list[Path]:
    from app.computers.service import state_root
    from app.desktop import profile
    home = Path.home()
    roots = [Path(p) for p in ('/proc', '/sys', '/dev', '/run', '/etc', '/usr', '/bin', '/sbin',
                              '/lib', '/lib32', '/lib64', '/libx32', '/boot', '/var', '/opt', '/srv', '/root')]
    roots += list(Path('/').glob('lib*'))
    roots += [home / p for p in ('.open-dots', '.ssh', '.gnupg', '.aws', '.azure', '.kube', '.docker', '.password-store',
                                '.local/share/keyrings', '.config', '.mozilla', '.cache/mozilla',
                                'Library/Application Support/Google/Chrome', 'Library/Application Support/Chromium',
                                'Library/Application Support/Firefox', 'Library/Safari',
                                'AppData/Local/Google/Chrome', 'AppData/Local/Microsoft/Edge',
                                'AppData/Roaming/Mozilla')]
    roots += [settings.SQLITE_FILE.parent, state_root(),
              Path(os.environ.get('CHIEF_CONFIG_DIR') or str(Path(os.environ.get('XDG_CONFIG_HOME') or home / '.config') / 'chief-of-noumenon')),
              Path(os.environ.get('CONNECTOR_DATA_DIR') or str(home / '.local/share/chief-of-noumenon/connector'))]
    for value in (settings.ENGINE_PROCESS_DIR, settings.DECISION_LOG_DIR, settings.ATTACHMENTS_DIR,
                  os.environ.get('DOCKER_CONFIG', ''), os.environ.get('XDG_CONFIG_HOME', '')):
        if value.strip():
            roots.append(Path(value).expanduser())
    if os.environ.get('DOCKER_HOST', '').startswith('unix://'):
        roots.append(Path(os.environ['DOCKER_HOST'][7:]))
    if profile.current() is not None:
        roots.append(profile.current().data_dir)
    # Snap profiles can be installed under any package name.
    snap = home / 'snap'
    if snap.is_dir():
        roots += [package / 'common/chief-of-noumenon' for package in snap.iterdir() if package.is_dir()]
        roots += list(snap.glob('*/common/.mozilla')) + list(snap.glob('*/common/chromium')) + list(snap.glob('*/common/.config'))
    return list(dict.fromkeys(p.expanduser().resolve() for p in roots))


def refusal(path: Path, *, browse: bool = False) -> str | None:
    from app.core import app_settings
    from app.services.workspaces import canonical_workspace
    path = canonical(path)
    home = Path.home().resolve()
    # Ancestors can be browsed to reach ordinary folders, but never selected.
    for root in protected_folders():
        if contains(root, path) or (not browse and contains(path, root)):
            return "This folder exposes system files, credentials or application data. Choose a narrower work folder."
    shared = canonical_workspace(app_settings.get('LOCAL_WORKSPACE_ROOT'))
    if not browse and (path in (Path('/'), Path('/tmp'), home) or contains(path, shared / 'agents')):
        return "Choose a work folder, not the whole home, filesystem or shared workspace."
    return None


def require_allowed(path: str | Path) -> Path:
    folder = canonical(path)
    reason = refusal(folder)
    if reason:
        raise ValueError(reason)
    if not folder.is_dir() or not os.access(folder, os.R_OK | os.W_OK | os.X_OK):
        raise ValueError("The folder does not exist or cannot be read and written.")
    return folder
