"""Signal waits are snapshot evidence, never a request to write the save."""
import json
import struct
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import toolkit_deadlock as dl
import toolkit_workspace as ws
import toolkit_webapp as web
from toolkit_linestyle import string, uv


def train(k, track, at, direction, route, wait, length=10):
    return dl.Train(k, str(k), track, at, direction, 0, length, [], route, wait)


def geometry(signals):
    nodes = {k: SimpleNamespace(position=k*100, connections=(k-1, k+1)) for k in range(1, 6)}
    g = dl.Geometry(b'', nodes, signals)
    g.lines = {k: ((k*100, 0), (k*100+100, 0), 100) for k in nodes}
    return g


def test_crossing_requires_both_ranges_and_ignores_self():
    g = geometry({})
    g.details[1] = ({3: [(.3, .5, .6, .7)]}, {})
    bodies = {3: [(7, .6, .65), (8, .3, .45), (2, .55, .61)]}
    assert dl.conflicts(g, 2, [(1, .5, .8)], bodies) == []
    hits = dl.conflicts(g, 2, [(1, .9, .4)], bodies)
    assert len(hits) == 1 and hits[0]['target'] == hex(7)
    assert hits[0]['meters'] is None and hits[0]['distance'] == 40


def test_loop_and_followers_are_separate_and_shorter_route_breaks_loop():
    signals = {1: dl.Signal(1, .1, -1, 8), 2: dl.Signal(2, .8, 1, 8),
               3: dl.Signal(2, .98, -1, 8), 4: dl.Signal(3, .7, 1, 8)}
    # Restrict the first train's path with a second signal on track 2.
    def scan(stop):
        signals[3] = dl.Signal(2, stop, -1, 8)
        trains = {1: train(1, 1, .1, 1, [1, 2], 1),
                  2: train(2, 2, .8, -1, [2, 1], 2),
                  3: train(3, 3, .7, -1, [3, 2], 4),
                  4: train(4, 5, .6, 1, [], 5)}
        signals[5] = dl.Signal(5, .6, -1, 8)
        return dl.analyze(geometry(signals), trains, signals, [], 0)
    old = scan(.895)
    assert old['waiting'] == 4
    assert old['cases'] == [{'kind': 'cycle', 'ids': ['0x1', '0x2']},
                            {'kind': 'queue', 'ids': ['0x3']},
                            {'kind': 'unknown', 'ids': ['0x4']}]
    assert old['trains']['0x1']['hits'][0]['meters'] == 9.5
    new = scan(.75)
    assert not any(c['kind'] == 'cycle' for c in new['cases'])
    assert not new['trains']['0x1']['hits']


def test_four_train_loop_and_moving_blocker():
    rows = {k: dict(name=k, wait=k!='moving', hits=[dict(target=t, meters=None) for t in ts])
            for k, ts in {'A':['B'], 'B':['C','moving'], 'C':['D'], 'D':['A'],
                          'tail':['A'], 'moving':[]}.items()}
    assert dl.group_cases(rows) == [{'kind':'cycle', 'ids':list('ABCD')},
                                    {'kind':'queue', 'ids':['tail']}]
    rows['D']['wait'] = False
    assert all(c['kind'] == 'queue' for c in dl.group_cases(rows))


def test_named_signal_and_route_generation():
    key = 1 << 48 | 17
    record = dl.encode(8 << 48 | 42) + uv(1) + string('出站') + uv(8) + uv(123456)
    record += dl.encode(key) + struct.pack('<dbb', .48, -1, 1) + bytes(11)
    assert dl.signal_record(record) == dl.Signal(key, .48, -1, 8, '出站')
    assert dl.signal_record(record+b'\0').special
    vector = uv(2) + dl.encode(key) + dl.encode(key+65536)
    assert dl.route_ids(vector, 0, key) == [key, key+65536]
    assert not dl.route_ids(vector, 0, key+1)
    assert not dl.route_ids(vector+b'\0'+vector, 0, key)


def test_daily_counters_and_unknown_boundary():
    key = 5 << 48 | 10
    day = 21440
    raw = dl.encode(key)+uv(1)+uv(5 << 48 | day << 16 | 19)+struct.pack('<d', 86401.2)
    assert dl.daily_wait(raw, key, day) == [['2028-09-13', 1440]]
    assert dl.daily_wait(raw[:-1], key, day) == []
    assert dl.daily_wait(raw, key, day-1) == []
    v = train(1, 1, .8, 1, [1,2,1], 10)
    assert geometry({}).future(v) == ([], None)


def test_dispatch_read_only_and_changed_save(tmp_path, monkeypatch):
    path = tmp_path/'test.nimbyrails5'
    path.write_bytes(b'untouched')
    monkeypatch.setattr(web, 'SAVE_DIR', tmp_path)
    monkeypatch.setattr(web, 'TASK_DIR', tmp_path/'tasks')
    payload = dict(operation='deadlock', save=str(path))
    args = web.TaskManager()._build_args('workspace', payload)
    req = json.loads(Path(args[-1]).read_text('utf8'))
    with pytest.raises(ValueError, match='只读取'):
        ws.dispatch(dict(req, apply=True))
    monkeypatch.setattr(dl, 'read_save', lambda _: ('abc', bytes(30), b'', 0))
    with pytest.raises(ValueError, match='1.20.4'):
        ws.dispatch(req)
    header = dl.binary.SAVE_1204 + bytes(4) + (246).to_bytes(4,'little') + bytes(8)
    monkeypatch.setattr(dl, 'read_save', lambda _: ('abc', header, b'', 0))
    monkeypatch.setattr(dl, 'read_objects', lambda _: ({}, {}, 0, 0))
    with pytest.raises(ValueError, match='文件已改变'):
        ws.dispatch(req)
    monkeypatch.setattr(dl, 'fingerprint', lambda _: 'abc')
    assert ws.dispatch(req)['waiting'] == 0
    assert path.read_bytes() == b'untouched'
