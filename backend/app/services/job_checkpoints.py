"""Bounded content copies with unbounded, explicit manifests and no symlink walks.

All workspace IO uses directory descriptors opened one component at a time.
Unsupported platforms fail closed instead of falling back to a path-based write.
"""
import contextlib
import codecs
import difflib
import hashlib
import itertools
import os
from pathlib import Path, PurePosixPath
import shutil
import stat
import tempfile

from app.services import attachments

MAX_FILE = 25 * 1024 * 1024
MAX_BYTES = 500 * 1024 * 1024
MAX_FILES = 20_000
TEXT_BYTES = 256 * 1024
DIFF_LINES = 2_000


class UnsafePath(ValueError):
    pass


def supported():
    return os.name == "posix" and hasattr(os, "O_NOFOLLOW") and os.open in os.supports_dir_fd


def storage(job_id: int) -> Path:
    return attachments.root_dir().parent / "job-checkpoints" / str(int(job_id))


def validate_storage(workspace: str):
    root = Path(workspace)
    data = storage(0).parent.resolve()
    if data == root or root in data.parents or data in root.parents:
        raise UnsafePath("The job workspace and checkpoint data directory must be separate.")


def _parts(path):
    p = PurePosixPath(path)
    if not path or p.is_absolute() or "\\" in path or "\x00" in path or any(x in ("", ".", "..") for x in path.split("/")):
        raise UnsafePath("unsafe_path")
    return p.parts


@contextlib.contextmanager
def directory(path: str, identity=None):
    if not supported() or not os.path.isabs(path):
        raise UnsafePath("Safe workspace file access is unavailable on this platform.")
    fd = os.open("/", os.O_RDONLY | os.O_DIRECTORY)
    try:
        for part in Path(path).parts[1:]:
            if part in (".", ".."):
                raise UnsafePath("unsafe_path")
            child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
            os.close(fd)
            fd = child
        s = os.fstat(fd)
        current = {"dev": s.st_dev, "ino": s.st_ino}
        if identity is not None and current != identity:
            raise UnsafePath("workspace_replaced")
        yield fd, current
    finally:
        os.close(fd)


@contextlib.contextmanager
def parent(root_fd, path):
    parts = _parts(path)
    fd = os.dup(root_fd)
    try:
        for part in parts[:-1]:
            child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
            os.close(fd)
            fd = child
        yield fd, parts[-1]
    finally:
        os.close(fd)


def _stamp(s):
    return (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns, s.st_mode)


def read_entry(fd, name, *, content=False, prefix_bytes=None):
    try:
        s = os.stat(name, dir_fd=fd, follow_symlinks=False)
    except FileNotFoundError:
        return None, None
    entry = {"size": s.st_size, "mode": stat.S_IMODE(s.st_mode), "mtime_ns": s.st_mtime_ns}
    if stat.S_ISLNK(s.st_mode):
        return dict(entry, kind="symlink", target=os.readlink(name, dir_fd=fd), skipped="symlink"), None
    if stat.S_ISDIR(s.st_mode):
        return dict(entry, kind="directory"), None
    if not stat.S_ISREG(s.st_mode):
        return dict(entry, kind="special", skipped="special"), None
    handle = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
    try:
        if _stamp(os.fstat(handle)) != _stamp(s):
            raise UnsafePath("file_changed_during_read")
        digest = hashlib.sha256()
        chunks = [] if content and (s.st_size <= MAX_FILE or prefix_bytes is not None) else None
        remaining = prefix_bytes if prefix_bytes is not None else MAX_FILE
        while chunk := os.read(handle, 1024 * 1024):
            digest.update(chunk)
            if chunks is not None and remaining:
                chunks.append(chunk[:remaining])
                remaining = max(0, remaining - len(chunk))
        if _stamp(os.fstat(handle)) != _stamp(s) or _stamp(os.stat(name, dir_fd=fd, follow_symlinks=False)) != _stamp(s):
            raise UnsafePath("file_changed_during_read")
        return dict(entry, kind="file", sha256=digest.hexdigest()), b"".join(chunks) if chunks is not None else None
    finally:
        os.close(handle)


def snapshot(workspace: str, job_id: int, *, copy: bool, identity=None):
    validate_storage(workspace)
    folder = storage(job_id)
    if copy:
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.chmod(folder.parent, 0o700)
        os.chmod(folder, 0o700)
    manifest = {}
    copied_bytes = copied_files = 0
    exhausted = False
    with directory(workspace, identity) as (root_fd, root_identity):
        def walk(fd, prefix):
            nonlocal copied_bytes, copied_files, exhausted
            # Failure to list a directory aborts the checkpoint: no exclusions.
            for name in sorted(os.listdir(fd)):
                path = f"{prefix}/{name}" if prefix else name
                entry, data = read_entry(fd, name, content=copy and not exhausted)
                if entry is None:
                    raise UnsafePath("file_changed_during_read")
                manifest[path] = entry
                if entry["kind"] == "directory":
                    child = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
                    try:
                        walk(child, path)
                    finally:
                        os.close(child)
                elif entry["kind"] == "file" and copy:
                    if entry["size"] > MAX_FILE:
                        entry["skipped"] = "file_too_large"
                    elif exhausted or copied_files >= MAX_FILES or copied_bytes + entry["size"] > MAX_BYTES:
                        exhausted = True
                        entry["skipped"] = "checkpoint_limit"
                    else:
                        if data is None:
                            raise UnsafePath("file_changed_during_read")
                        target = folder / entry["sha256"]
                        if not target.exists():
                            with tempfile.NamedTemporaryFile(dir=folder, delete=False) as temp:
                                temp.write(data)
                                temp.flush()
                                os.fsync(temp.fileno())
                            os.replace(temp.name, target)
                        copied_bytes += entry["size"]
                        copied_files += 1
        walk(root_fd, "")
    if copy:
        fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    return root_identity, manifest


def same(left, right, *, timestamps=True):
    if left is None or right is None:
        return left is right
    keys = ["kind", "mode", "sha256", "target"]
    if left.get("kind") != "directory":
        keys += ["size"]
        if timestamps:
            keys += ["mtime_ns"]
    return all(left.get(k) == right.get(k) for k in keys)


def change(before, after):
    if same(before, after):
        return None
    return "created" if before is None else "deleted" if after is None else "changed"


def current(workspace, identity, path, *, content=False, prefix_bytes=None):
    with directory(workspace, identity) as (root_fd, _):
        try:
            with parent(root_fd, path) as (fd, name):
                return read_entry(fd, name, content=content, prefix_bytes=prefix_bytes)
        except FileNotFoundError:
            return None, None


def new_content(job, entry):
    actual, data = current(job.workspace, job.identity, entry.path, content=True)
    if not same(actual, entry.after) or data is None:
        raise UnsafePath("new_version_unavailable")
    return data


def unified_lines(old, new, path):
    """Bounded text inputs; retain repeated context instead of auto-junk edits."""
    def span(start, stop):
        size = stop - start
        return str(start + 1) if size == 1 else f"{start if size == 0 else start + 1},{size}"
    groups = difflib.SequenceMatcher(None, old, new, autojunk=False).get_grouped_opcodes(3)
    first = True
    for group in groups:
        if first:
            yield "--- before/" + path
            yield "+++ after/" + path
            first = False
        yield f"@@ -{span(group[0][1], group[-1][2])} +{span(group[0][3], group[-1][4])} @@"
        for tag, i, end_i, j, end_j in group:
            if tag == "equal":
                yield from (" " + line for line in old[i:end_i])
            if tag in ("replace", "delete"):
                yield from ("-" + line for line in old[i:end_i])
            if tag in ("replace", "insert"):
                yield from ("+" + line for line in new[j:end_j])


def text_diff(job, entry):
    if any(e and e.get("kind") != "file" for e in (entry.before, entry.after)):
        return {"text": None, "reason": "not_text", "truncated": False}
    if entry.before and entry.before.get("skipped"):
        return {"text": None, "reason": entry.before["skipped"], "truncated": False}
    old, new = b"", b""
    if entry.before:
        with (storage(job.id) / entry.before["sha256"]).open("rb") as stream:
            old = stream.read(TEXT_BYTES)
    if entry.after:
        actual, new = current(job.workspace, job.identity, entry.path, content=True, prefix_bytes=TEXT_BYTES)
        if not same(actual, entry.after) or new is None:
            raise UnsafePath("new_version_unavailable")
    truncated = max((e or {}).get("size", 0) for e in (entry.before, entry.after)) > TEXT_BYTES
    try:
        if b"\0" in old or b"\0" in new:
            raise UnicodeError()
        def text_lines(data):
            return codecs.getincrementaldecoder("utf-8")().decode(data, final=not truncated).splitlines()
        old_lines, new_lines = text_lines(old), text_lines(new)
        truncated = truncated or max(len(old_lines), len(new_lines)) > DIFF_LINES
        lines = list(itertools.islice(unified_lines(old_lines[:DIFF_LINES], new_lines[:DIFF_LINES], entry.path), DIFF_LINES + 1))
    except UnicodeError:
        return {"text": None, "reason": "binary", "truncated": False}
    text = "\n".join(lines[:DIFF_LINES])
    return {"text": text[:TEXT_BYTES], "reason": None, "truncated": truncated or len(lines) > DIFF_LINES or len(text) > TEXT_BYTES}


def restore(job, entry, *, resuming=False):
    """One journaled operation. The caller commits pending BEFORE calling us."""
    before, after = entry.before, entry.after
    if before and before.get("skipped"):
        return before["skipped"]
    if any(e and e.get("kind") in ("symlink", "special") for e in (before, after)):
        return "unsafe_path"
    try:
        with directory(job.workspace, job.identity) as (root_fd, _):
            with parent(root_fd, entry.path) as (fd, name):
                actual, _ = read_entry(fd, name)
                if resuming and same(actual, before):
                    return "restored"
                if not same(actual, after):
                    return "edited_after_job"
                if before is None:
                    if actual is not None:
                        if actual["kind"] == "directory":
                            os.rmdir(name, dir_fd=fd)
                        elif actual["kind"] == "file":
                            os.unlink(name, dir_fd=fd)
                        else:
                            return "unsafe_path"
                elif before["kind"] == "directory":
                    if actual is None:
                        os.mkdir(name, before["mode"], dir_fd=fd)
                    elif actual["kind"] != "directory":
                        return "type_changed"
                    child = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
                    try:
                        os.fchmod(child, before["mode"])
                    finally:
                        os.close(child)
                else:
                    if actual and actual["kind"] != "file":
                        return "type_changed"
                    blob = (storage(job.id) / before["sha256"]).read_bytes()
                    if hashlib.sha256(blob).hexdigest() != before["sha256"]:
                        return "checkpoint_damaged"
                    temporary = f".chief-undo-{job.id}-{entry.id}"
                    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW
                    try:
                        target = os.open(temporary, flags, 0o600, dir_fd=fd)
                    except FileExistsError:
                        # A crash can leave our temporary content. Never delete an
                        # unrecognized file at this name.
                        leftover, _ = read_entry(fd, temporary)
                        if not resuming or not leftover or leftover.get("sha256") != before["sha256"]:
                            return "temporary_conflict"
                        os.unlink(temporary, dir_fd=fd)
                        target = os.open(temporary, flags, 0o600, dir_fd=fd)
                    try:
                        with os.fdopen(target, "wb") as stream:
                            stream.write(blob)
                            stream.flush()
                            os.fchmod(stream.fileno(), before["mode"])
                            os.utime(stream.fileno(), ns=(before["mtime_ns"], before["mtime_ns"]))
                            os.fsync(stream.fileno())
                        again, _ = read_entry(fd, name)
                        if not same(again, after):
                            return "edited_after_job"
                        os.replace(temporary, name, src_dir_fd=fd, dst_dir_fd=fd)
                    finally:
                        try:
                            os.unlink(temporary, dir_fd=fd)
                        except FileNotFoundError:
                            pass
                os.fsync(fd)
                return "restored"
    except (OSError, UnsafePath):
        return "unsafe_path"


def remove(job_id):
    shutil.rmtree(storage(job_id), ignore_errors=False) if storage(job_id).exists() else None
