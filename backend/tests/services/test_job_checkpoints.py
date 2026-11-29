import os
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.services import job_checkpoints as cp


@pytest.fixture
def workspace(tmp_path):
    root = tmp_path / "workspace"
    root.mkdir()
    return root


def job(root, identity):
    return SimpleNamespace(id=1, workspace=str(root), identity=identity)


def entry(path, before, after, number=1):
    return SimpleNamespace(id=number, path=path, before=before.get(path), after=after.get(path))


def test_manifest_diff_and_exact_undo(workspace):
    (workspace / "changed.txt").write_text("before\n")
    (workspace / "deleted").write_bytes(b"deleted")
    (workspace / "mode").write_text("mode")
    (workspace / "binary").write_bytes(b"\x00\xff")
    os.chmod(workspace / "mode", 0o640)
    identity, before = cp.snapshot(str(workspace), 1, copy=True)
    (workspace / "changed.txt").write_text("after\n")
    (workspace / "deleted").unlink()
    (workspace / "created").write_text("new")
    (workspace / "binary").write_bytes(b"\0\x01")
    os.chmod(workspace / "mode", 0o600)
    _, after = cp.snapshot(str(workspace), 1, copy=False)
    changes = {p: cp.change(before.get(p), after.get(p)) for p in before.keys() | after.keys()}
    assert changes == {"changed.txt": "changed", "deleted": "deleted", "created": "created", "mode": "changed", "binary": "changed"}
    current_job = job(workspace, identity)
    diff = cp.text_diff(current_job, entry("changed.txt", before, after))
    assert "-before" in diff["text"] and "+after" in diff["text"]
    assert cp.text_diff(current_job, entry("binary", before, after))["reason"] == "binary"
    for i, path in enumerate(changes):
        row = entry(path, before, after, i)
        assert cp.restore(current_job, row) == "restored"
        assert cp.restore(current_job, row, resuming=True) == "restored"
    _, restored = cp.snapshot(str(workspace), 1, copy=False)
    assert before == restored


def test_bounds_dedup_and_symlinks_are_explicit(workspace, monkeypatch):
    (workspace / "a").write_text("same")
    (workspace / "b").write_text("same")
    (workspace / "large").write_bytes(b"x" * (cp.MAX_FILE + 1))
    (workspace / "link").symlink_to("a")
    (workspace / "escape").symlink_to(workspace.parent, target_is_directory=True)
    _, before = cp.snapshot(str(workspace), 1, copy=True)
    assert before["large"]["skipped"] == "file_too_large"
    assert len(before["large"]["sha256"]) == 64
    assert before["link"]["kind"] == "symlink"
    assert set(before) == {"a", "b", "large", "link", "escape"}
    assert len(list(cp.storage(1).iterdir())) == 1
    monkeypatch.setattr(cp, "MAX_FILES", 1)
    _, manifest = cp.snapshot(str(workspace), 2, copy=True)
    assert manifest["b"]["skipped"] == "checkpoint_limit"
    monkeypatch.setattr(cp, "MAX_BYTES", 3)
    _, manifest = cp.snapshot(str(workspace), 3, copy=True)
    assert manifest["a"]["skipped"] == "checkpoint_limit"


@pytest.mark.parametrize("path", ["../outside", "/outside", "a/../../outside", "a//b", "a/./b", "a\\b", "a\x00b"])
def test_traversal_refused(workspace, path):
    with cp.directory(str(workspace)) as (fd, _):
        with pytest.raises(cp.UnsafePath):
            with cp.parent(fd, path):
                pass


def test_undo_preserves_later_edits_and_refuses_escape(workspace):
    folder = workspace / "nested"
    folder.mkdir()
    file = folder / "data"
    file.write_text("original")
    identity, before = cp.snapshot(str(workspace), 1, copy=True)
    file.write_text("job result")
    _, after = cp.snapshot(str(workspace), 1, copy=False)
    row = entry("nested/data", before, after)
    current_job = job(workspace, identity)
    file.write_text("later edit")
    assert cp.restore(current_job, row) == "edited_after_job"
    outside = workspace.parent / "outside"
    folder.rename(outside)
    folder.symlink_to(outside, target_is_directory=True)
    assert cp.restore(current_job, row) == "unsafe_path"
    assert (outside / "data").read_text() == "later edit"


def test_workspace_replacement_refused(workspace):
    (workspace / "data").write_text("original")
    identity, before = cp.snapshot(str(workspace), 1, copy=True)
    workspace.rename(workspace.parent / "old")
    workspace.mkdir()
    (workspace / "data").write_text("new workspace")
    assert cp.restore(job(workspace, identity), entry("data", before, before)) == "unsafe_path"


def test_diff_is_bounded_and_new_versions_are_checked(workspace):
    file = workspace / "data"
    file.write_text("old\n" * 3000)
    identity, before = cp.snapshot(str(workspace), 1, copy=True)
    file.write_text("new\n" * 3000)
    _, after = cp.snapshot(str(workspace), 1, copy=False)
    current_job, row = job(workspace, identity), entry("data", before, after)
    diff = cp.text_diff(current_job, row)
    assert diff["truncated"] and len(diff["text"].splitlines()) == 2000
    assert cp.new_content(current_job, row) == b"new\n" * 3000
    file.write_text("edited again")
    with pytest.raises(cp.UnsafePath):
        cp.new_content(current_job, row)


def test_storage_in_workspace_refused(tmp_path, monkeypatch):
    monkeypatch.setattr(cp.attachments, "root_dir", lambda: tmp_path / "attachments")
    with pytest.raises(cp.UnsafePath):
        cp.snapshot(str(tmp_path), 1, copy=True)


def test_skipped_changed_file_is_never_restored(workspace, monkeypatch):
    monkeypatch.setattr(cp, "MAX_FILE", 4)
    file = workspace / "large"
    file.write_text("large original")
    identity, before = cp.snapshot(str(workspace), 1, copy=True)
    file.write_text("large changed")
    _, after = cp.snapshot(str(workspace), 1, copy=False)
    assert cp.restore(job(workspace, identity), entry("large", before, after)) == "file_too_large"
    assert file.read_text() == "large changed"


def test_large_text_diff_uses_bounded_prefix(workspace):
    file = workspace / "large-text"
    file.write_text("old first line\n" + "context\n" * 50000)
    identity, before = cp.snapshot(str(workspace), 1, copy=True)
    file.write_text("new first line\n" + "context\n" * 50000)
    _, after = cp.snapshot(str(workspace), 1, copy=False)
    diff = cp.text_diff(job(workspace, identity), entry("large-text", before, after))
    assert diff["truncated"]
    assert "-old first line" in diff["text"] and "+new first line" in diff["text"]
