import hashlib
import json
import sys
from pathlib import Path
from unittest.mock import Mock

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import toolkit_updater as updater
import toolkit_webapp as web


def install_fixture(root, version):
    """A minimal complete portable installation including a zero-length file."""
    files = {}
    for name in sorted(updater.ESSENTIAL_FILES | {"optional.txt"}):
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        data = b"" if name == "optional.txt" else version.encode()
        path.write_bytes(data)
        files[name] = dict(sha256=hashlib.sha256(data).hexdigest(), size=len(data))
    manifest = dict(schema=1, version=version, files=files)
    (root / updater.MANIFEST_NAME).write_text(json.dumps(manifest), encoding="utf-8")


def upgrade(settings, root, version, number):
    folder = settings / "updates" / f"{version}-{number:08x}"
    install_fixture(folder / "package", version)
    archive = folder / updater.ARCHIVE_NAME_TEMPLATE.format(tag="v" + version)
    archive.write_bytes(b"archive")
    assert updater.apply_prepared_update(root, folder / "package", settings / "result.json",
                                         updater.read_current_version(root), version, restart=False)
    return folder


def test_cleanup_only_after_verified_startup_keeps_newest_backup(tmp_path):
    settings, root = tmp_path / "config", tmp_path / "app"
    install_fixture(root, "1.8.7")
    first = upgrade(settings, root, "1.9.0", 1)
    second = upgrade(settings, root, "1.9.1", 2)
    assert (first / "backup").exists() and (second / "package").exists()
    failed = settings / "updates" / "1.9.1-deadbeef"
    install_fixture(failed / "backup", "1.9.0")
    unrelated = first / "package" / "notes.txt"
    unrelated.write_bytes(b"my notes")
    lock = updater.acquire_update_lock(settings)
    updater.cleanup_installed_updates(settings, root)
    assert lock.is_file() and (first / "backup").exists()
    updater.release_update_lock(lock)
    (root / "launcher.bat").write_bytes(b"changed")
    updater.cleanup_installed_updates(settings, root)
    assert (second / "package").exists() and (first / "backup").exists()
    (root / "launcher.bat").write_bytes(b"1.9.1")
    for _ in range(2):
        updater.cleanup_installed_updates(settings, root)
        assert not (second / "package").exists()
        assert not list(first.glob("*.zip")) and not list(second.glob("*.zip"))
        assert not (first / "backup").exists()
        assert unrelated.read_bytes() == b"my notes"
        updater.validate_staged_package(failed / "backup", "1.9.0")
        updater.validate_staged_package(second / "backup", "1.9.0")
        updater.validate_staged_package(root, "1.9.1")


def test_cleanup_preserves_last_good_backup_and_other_installations(tmp_path):
    settings, root = tmp_path / "config", tmp_path / "app"
    install_fixture(root, "1.8.7")
    first = upgrade(settings, root, "1.9.0", 1)
    second = upgrade(settings, root, "1.9.1", 2)
    sibling = tmp_path / "second-install"
    install_fixture(sibling, "1.8.7")
    unrelated = upgrade(settings, sibling, "1.9.0", 3)
    (second / "backup" / "launcher.bat").write_bytes(b"damaged")
    updater.cleanup_installed_updates(settings, root)
    assert (first / "backup").exists() and (second / "backup").exists()
    assert (unrelated / "package").exists() and (unrelated / "backup").exists()
    assert not (settings / "update.lock").exists()


def test_failed_update_rolls_back_even_when_old_install_has_no_manifest(tmp_path, monkeypatch):
    root, stage = tmp_path / "old", tmp_path / "stage"
    install_fixture(root, "1.8.7")
    (root / updater.MANIFEST_NAME).unlink()
    install_fixture(stage / "package", "1.9.1")
    monkeypatch.setattr(updater, "read_current_version", lambda _: "1.8.7")
    result = tmp_path / "result.json"
    assert not updater.apply_prepared_update(root, stage / "package", result, "1.8.7", "1.9.1", restart=False)
    assert json.loads(result.read_text("utf-8"))["rollback_complete"]
    assert not (stage / ".installed.json").exists()
    assert not (root / updater.MANIFEST_NAME).exists()
    assert (root / "VERSION").read_bytes() == b"1.8.7"


@pytest.mark.parametrize("failure", ["download", "launch", None])
def test_update_reserves_task_slot_through_download_and_shutdown(monkeypatch, failure):
    tasks = web.TaskManager()
    monkeypatch.setattr(web, "TASKS", tasks)
    handler = Mock(path="/api/update/install")
    handler.read_json.return_value = {"version": "1.9.1"}
    thread = Mock()
    monkeypatch.setattr(web.threading, "Thread", thread)

    def phase(name):
        assert tasks.is_running()
        with pytest.raises(RuntimeError, match="更新正在进行"):
            tasks.start("timetable-write", {}, 1)
        with pytest.raises(RuntimeError, match="更新正在进行"):
            web.manual_cleanup_execute({})
        with pytest.raises(RuntimeError, match="已经在下载"):
            tasks.begin_update()
        if failure == name:
            raise OSError(name)
        return {"ok": True}

    prepare = Mock(side_effect=lambda *a, **kw: phase("download"))
    launch = Mock(side_effect=lambda *a, **kw: phase("launch"))
    monkeypatch.setattr(web, "prepare_update", prepare)
    monkeypatch.setattr(web, "launch_update_helper", launch)
    web.Handler.do_POST(handler)
    assert prepare.called and launch.called == (failure != "download")
    response = handler.send_json.call_args.args[0]
    assert response["ok"] == (failure is None), response
    assert tasks.is_running() == (failure is None)
    if failure:
        assert not thread.called
        tasks.begin_update()
    else:
        assert thread.call_args.kwargs["target"] is web._terminate_for_update
        with pytest.raises(RuntimeError, match="更新正在进行"):
            tasks.start("align-coords", {}, 1)


def test_update_rejected_during_worker():
    tasks = web.TaskManager()
    tasks.task = {"process": Mock()}
    tasks.task["process"].poll.return_value = None
    with pytest.raises(RuntimeError, match="存档任务"):
        tasks.begin_update()
    assert not tasks.updating
