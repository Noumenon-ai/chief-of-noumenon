"""Owner-only directory metadata. Never return files or their contents."""
import heapq
from contextlib import contextmanager
import os
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from starlette.requests import HTTPConnection
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.auth.middleware import principal_of
from app.core import folder_policy
from app.core.config import settings


def require_owner(request: HTTPConnection):
    principal = principal_of(request.scope)
    if principal is None:
        raise HTTPException(401, "Sign in as the owner.")
    if principal.kind not in ('browser', 'desktop', 'loopback') or not principal.is_admin or settings.HOST_EXECUTION_DISABLED:
        raise HTTPException(403, "Only the owner session on this computer can choose folders.")
    return principal


router = APIRouter(prefix='/folders', tags=['Folders'], dependencies=[Depends(require_owner)])


def _folder(value: str | None) -> Path:
    try:
        path = folder_policy.canonical(value if value is not None else Path.home())
        reason = folder_policy.refusal(path, browse=True)
        if reason:
            raise HTTPException(403, reason)
        if not path.is_dir() or not os.access(path, os.R_OK | os.X_OK):
            raise HTTPException(422, "This folder is missing or unreadable.")
        return path
    except (ValueError, OSError, RuntimeError):
        raise HTTPException(422, "Choose an existing absolute folder path.") from None


@contextmanager
def open_directory(path: Path):
    fd = os.open(path.anchor, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        for part in path.parts[1:]:
            child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
            os.close(fd)
            fd = child
        yield fd
    finally:
        os.close(fd)


def describe(path: Path) -> dict:
    try:
        resolved = path.resolve(strict=True)
        readable = os.access(resolved, os.R_OK | os.X_OK)
        reason = folder_policy.refusal(resolved)
        if not readable or not os.access(resolved, os.W_OK):
            reason = reason or "This folder cannot be read and written."
        return {'name': path.name, 'path': str(resolved), 'symlink': path.is_symlink(),
                'readable': readable, 'allowed': reason is None, 'reason': reason}
    except (OSError, RuntimeError):
        return {'name': path.name, 'path': str(path), 'symlink': path.is_symlink(),
                'readable': False, 'allowed': False, 'reason': 'This folder is unavailable.'}


@router.get('')
def list_folders(path: str | None = Query(None, max_length=4096), hidden: bool = False,
                 search: str = Query('', max_length=255)):
    folder = _folder(path)
    # nsmallest bounds memory even for a directory with millions of entries.
    def directories():
        with os.scandir(folder) as entries:
            for entry in entries:
                if (hidden or not entry.name.startswith('.')) and search.casefold() in entry.name.casefold():
                    try:
                        if entry.is_dir(follow_symlinks=True):
                            yield entry.name
                    except OSError:
                        continue
    try:
        names = heapq.nsmallest(2001, directories(), key=lambda name: (name.casefold(), name))
    except OSError:
        raise HTTPException(422, 'This folder cannot be read.') from None
    return {**describe(folder), 'home': str(Path.home().resolve()),
            'parent': str(folder.parent) if folder.parent != folder else None,
            'entries': [describe(folder / name) for name in names[:2000]], 'truncated': len(names) > 2000}


class FolderCreate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    path: str = Field(max_length=4096)
    name: str = Field(min_length=1, max_length=255)

    @field_validator('name')
    @classmethod
    def valid_name(cls, name):
        if name in ('.', '..') or '..' in name or name != name.strip() or any(c in name for c in '/\\') or any(ord(c) < 32 for c in name) or len(name.encode()) > 255:
            raise ValueError('Use a single folder name, without slashes or .., at most 255 bytes.')
        return name


@router.post('', status_code=201)
def create_folder(payload: FolderCreate):
    parent = _folder(payload.path)
    target = parent / payload.name
    reason = folder_policy.refusal(target)
    if reason:
        raise HTTPException(403, reason)
    try:
        # Hold the parent inode; a replaced parent or symlink must not redirect mkdir.
        with open_directory(parent) as fd:
            if os.stat(parent) != os.fstat(fd):
                raise OSError('Folder changed')
            os.mkdir(payload.name, mode=0o700, dir_fd=fd)
    except FileExistsError:
        raise HTTPException(409, 'A folder or file with this name already exists.') from None
    except OSError:
        raise HTTPException(422, 'The folder could not be created. Refresh and try again.') from None
    return describe(target)
