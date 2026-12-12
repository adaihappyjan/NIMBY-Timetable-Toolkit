"""Exercise real save serialization, worker transport and exclusive publication."""
import json
import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import Mock

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import toolkit_backend as backend
import toolkit_binary as binary
import toolkit_coordedit as coord
import toolkit_scheduleconfig as sc
import toolkit_webapp as web
import toolkit_workspace as ws
from test_toolkit_coordedit import _make_save, _make_raw
from test_toolkit_scheduleconfig import _raw, _raw_with_allocator, _group, _entry, DAILY, AIRPORT, DEPOT


@pytest.fixture
def paths(tmp_path, monkeypatch):
    monkeypatch.setattr(web, "TASK_DIR", tmp_path / "tasks")
    monkeypatch.setattr(web, "SAVE_DIR", tmp_path)
    monkeypatch.setattr(web, "SETTINGS_DIR", tmp_path / "settings")
    src = _make_save(tmp_path, _make_raw())
    return dict(save=str(src), output=str(tmp_path / "out.nimbyrails5"), fingerprint=ws.fingerprint(src))


def test_snapshot_matches_all_read_views(paths):
    args = backend.build_parser()
    for action, read in [("network-read", backend.command_network_read),
                         ("line-timetable", backend.command_line_timetable),
                         ("track-geometry", backend.command_track_geometry)]:
        result = read(args.parse_args([action, "--save", paths["save"]]))
        assert result["save"] == paths["save"]
        assert result["fingerprint"] == paths["fingerprint"]


@pytest.mark.parametrize("action,params,run", [
    ("align-coords", dict(updates=["0x2000000010001=-73.56,45.50"]), backend.command_align_coords),
    ("timetable-write", dict(route="0x40000000d0001", dwell=30), backend.command_timetable_write),
])
def test_replaced_same_name_same_ids_refused(paths, action, params, run):
    manager = web.TaskManager()
    with pytest.raises(RuntimeError, match="重新读取"):
        manager._build_args(action, {**paths, **params, "fingerprint": ""})
    args = manager._build_args(action, {**paths, **params})
    src = Path(paths["save"])
    _make_save(src.parent, _make_raw().replace(b"Bloor GO", b"Other St"))
    before = src.read_bytes()
    with pytest.raises(RuntimeError, match="已变化"):
        run(backend.build_parser().parse_args(args))
    assert before == src.read_bytes() and not Path(paths["output"]).exists()


@pytest.mark.parametrize("values,expected", [
    (["", 30, None], "-,30.0,-"), ([20, "", 45], "20.0,-,45.0"), ([None, None, 60], "-,-,60.0")
])
def test_inherit_first_or_middle_stop(paths, values, expected):
    args = web.TaskManager()._build_args("timetable-write", {**paths, "route": "-Subway", "dwell_list": values})
    parsed = backend.parse_worker_args(args)
    assert parsed.dwell_list == expected and parsed.route == "-Subway"


@pytest.mark.parametrize("race", ["save", "manifest", "partial", "manifest-partial"])
def test_publish_does_not_overwrite_concurrent_output(tmp_path, monkeypatch, race):
    src = _make_save(tmp_path, _make_raw())
    before = src.read_bytes()
    target = tmp_path / "out.nimbyrails5"
    manifest = target.with_suffix(".manifest.json")
    other = {"save": target, "manifest": manifest,
             "partial": Path(str(target) + ".partial"), "manifest-partial": Path(str(manifest) + ".partial")}[race]
    publish = "rename" if os.name == "nt" else "link"
    real = getattr(os, publish)

    def intercept(first, second, *args, **kwargs):
        if second == other:
            other.write_bytes(b"another task")
        return real(first, second, *args, **kwargs)

    monkeypatch.setattr(os, publish, intercept)
    if "partial" in race:
        other.write_bytes(b"another task")
    header, _, offset = binary.split_save(src)
    with pytest.raises(RuntimeError, match="已经存在"):
        backend.write_output(src, target, header, _make_raw(), b"test", {}, offset, 3)
    assert other.read_bytes() == b"another task"
    assert set(tmp_path.iterdir()) == {src, other}
    assert src.read_bytes() == before


def test_coord_publish_non_clobber(paths, monkeypatch):
    src = Path(paths["save"])
    target = Path(paths["output"])
    real = binary.publish_save

    def racing(path, data):
        path.write_bytes(b"previous result")
        return real(path, data)

    monkeypatch.setattr(coord, "publish_save", racing)
    with pytest.raises(FileExistsError):
        coord.set_station_coordinates(src, target, {"Bloor GO": (-73.56, 45.5)})
    assert target.read_bytes() == b"previous result"


@pytest.mark.parametrize("reverse", [True, False])
def test_mixed_batch_skips_only_already_matching_tables(tmp_path, reverse):
    other = "0x60000003e0001"
    raw = _raw() + _group(other, "Weekdays", [
        _entry(3600, 31, 7600, DEPOT, 2), _entry(19800, 31, 7602, AIRPORT, 0)
    ], AIRPORT) + bytes(32)
    src = _make_save(tmp_path, raw)
    selected = [DAILY, other]
    if reverse:
        selected.reverse()
    req = dict(save=str(src), operation="batch", selected=selected,
               fingerprint=ws.fingerprint(src), preset={"days_mask": 31})
    preview = ws.dispatch(req)
    assert [c["schedule_id"] for c in preview["changes"]] == [DAILY]
    assert [c["schedule_id"] for c in preview["unchanged"]] == [other]
    out = tmp_path / "new.nimbyrails5"
    write = dict(req, apply=True, output=str(out), preview_hash=preview["preview_hash"])
    with pytest.raises(ValueError, match="预览"):
        ws.dispatch(dict(write, selected=[DAILY]))
    assert not out.exists()
    result = ws.dispatch(write)
    assert result["compressed_readback_verified"]
    after = binary.Zstd().decompress(binary.split_save(out)[1])
    assert all(e.days_mask == 31 for e in sc.get_operating_group(after, DAILY).entries)
    assert sc.group_to_dict(sc.get_operating_group(after, other)) == sc.group_to_dict(sc.get_operating_group(raw, other))
    assert ws.fingerprint(src) == req["fingerprint"]
    same = ws.dispatch(dict(req, save=str(out), fingerprint=ws.fingerprint(out)))
    assert same["no_changes"] and not same["changes"] and len(same["unchanged"]) == 2
    with pytest.raises(ValueError, match="无需写入"):
        ws.dispatch(dict(write, save=str(out), fingerprint=ws.fingerprint(out),
                         preview_hash=same["preview_hash"], output=str(tmp_path / "unnecessary.nimbyrails5")))
    assert not (tmp_path / "unnecessary.nimbyrails5").exists()


@pytest.mark.parametrize("action", ["operating-rule-write", "station-name-write", "align-coords"])
def test_large_validated_args_reach_real_worker(paths, action):
    row = dict(line_id=AIRPORT, time_seconds=28800, days_mask=31, repeat_is_max=True)
    params = {
        "operating-rule-write": dict(schedule=DAILY, entry_plan=[dict(row, stacked_entries=[row]*3) for _ in range(32)]),
        "station-name-write": dict(preview=True, fingerprint=None, pairs=[f"{hex((2<<48)|(i<<16)|1)}=Green Park {i}" for i in range(5000)]),
        "align-coords": dict(updates=[f"0x2000000010001=-73.567,45.545" for _ in range(2000)])
    }[action]
    if action == "station-name-write":
        import toolkit_autotrack as at
        from test_toolkit_autotrack import fixture_raw
        from test_toolkit_coordedit import _station_bytes_noname
        raw = fixture_raw()
        _, _, offset, _ = at.layout(raw)
        ids = [(2 << 48) | (i << 16) | 1 for i in range(5000)]
        registry = at.uvarint(len(ids)) + b"".join(map(at.ident_bytes, ids)) + at.uvarint(len(ids))
        stations = b"".join(_station_bytes_noname(sid, -81.7, 47.6) for sid in ids)
        _make_save(Path(paths["save"]).parent, raw[:offset] + registry + stations)
    if action == "operating-rule-write":
        raw = _raw_with_allocator()
        src = _make_save(Path(paths["save"]).parent, raw)
        paths["fingerprint"] = ws.fingerprint(src)
        # Retain the original two orders and allocate the other 126 in this save.
        for i, order in enumerate(sc.get_operating_group(raw, DAILY).entries):
            params["entry_plan"][i].update(order_id=order.order_id, line_id=order.line_id)
    manager = web.TaskManager()
    manager.start(action, {**paths, **params}, 1)
    task = manager.task
    task["process"].wait(timeout=30)
    assert task["request_path"].stat().st_size > 32767
    assert len(subprocess.list2cmdline(task["process"].args)) < 3000
    parsed = backend.parse_worker_args(task["process"].args[2:])
    if action == "operating-rule-write":
        assert sum(1 + len(r["stacked_entries"]) for r in json.loads(parsed.entry_plan_json)) == 128
    elif action == "station-name-write":
        assert len(parsed.pair) == 5000
    else:
        assert len(parsed.update) == 2000
    assert task["result_path"].is_file()
    status = manager.status()
    assert status["state"] == "complete", str(status["result"].get("error"))[:240]
    if action == "station-name-write":
        assert len(status["result"]["changes"]) == 5000
    if action == "operating-rule-write":
        raw = binary.Zstd().decompress(binary.split_save(Path(paths["output"]))[1])
        entries = sc.get_operating_group(raw, DAILY).all_entries
        assert len(entries) == len({e.order_id for e in entries}) == 128
        assert sc.roundtrip_identity(raw, DAILY)
    if action == "align-coords":
        assert Path(paths["output"]).is_file()
    assert not task["request_path"].exists()


def test_spawn_failure_cleans_request(paths, monkeypatch):
    monkeypatch.setattr(web.subprocess, "Popen", Mock(side_effect=OSError("busy")))
    with pytest.raises(OSError):
        web.TaskManager().start("timetable-write", dict(paths, route="L", dwell_list=["", 30]), 1)
    assert not list(web.TASK_DIR.iterdir())


def test_station_names_reserve_manifest_before_publishing(tmp_path):
    from test_station_names import save, SID
    source = save(tmp_path)
    out = tmp_path / 'renamed.nimbyrails5'
    manifest = out.with_suffix('.manifest.json')
    manifest.write_bytes(b'previous job')
    with pytest.raises(FileExistsError):
        coord.set_station_names(source, out, {SID: 'Gogama'})
    assert not out.exists() and manifest.read_bytes() == b'previous job'


def test_group_scan_reuses_parsed_records_for_simple_edits(monkeypatch):
    def unexpected(*args):
        pytest.fail('Day-only edit should not rescan route selectors')
    monkeypatch.setattr(sc, 'read_operating_lines', unexpected)
    before = _raw()
    after, _, group, fields = sc.set_operating_group(before, DAILY, entry_updates={1: {'days_mask': 31}})
    assert fields == 1 and group.entries[1].days_mask == 31
    assert group.entries[1].parameters == sc.get_operating_group(before, DAILY).entries[1].parameters
    assert sc.roundtrip_identity(after, group)


def test_save_scanner_preserves_all_named_occurrences():
    import toolkit_savereader as reader
    from random import Random
    rng = Random(191)
    sample = _raw()
    for tail in (b"", b"\x06", sample, sample[:64]):
        raw = rng.randbytes(8192) + sample + tail
        expected = []
        i = 0
        while i < len(raw) - 12:
            if raw[i + 7] == reader.TYPE_SCHEDULE:
                record = reader._is_id(raw, i, {reader.TYPE_SCHEDULE})
                if record:
                    ident, end = record
                    name = reader._name_after_id(raw, end)
                    if name:
                        expected.append((i, ident, name[0], name[1]))
                        i = end
                        continue
            i += 1
        assert sc._all_schedule_names(raw) == expected


def test_picker_and_worker_agree_on_canonical_path(paths, monkeypatch):
    source = Path(paths['save'])
    alias = source.parent / 'subdir'
    alias.mkdir()
    monkeypatch.setattr(web, 'SAVE_DIR', alias / '..')
    selected = web.recent_files()['saves'][0]['path']
    assert str(web.validate_input_path(selected, '.nimbyrails5')) == selected
