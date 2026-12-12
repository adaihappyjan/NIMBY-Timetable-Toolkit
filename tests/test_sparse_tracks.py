"""Track registry holes must survive both station renames and blueprint appends."""
import pytest

import toolkit_autotrack as at
import toolkit_coordedit as coords
import toolkit_workspace as ws
from toolkit_binary import SAVE_1204, Zstd, uvarint, read_uvarint
from test_toolkit_autotrack import fixture_raw
from test_toolkit_coordedit import _station_bytes_noname


def hole(slot, generation=1, kind=0xffff):
    signed = (kind << 48 | slot << 16 | generation) - (1 << 64)
    return uvarint(-2 * signed - 1)


def sparse(slots):
    """Synthetic four-node paired tracks with holes and nontrivial generations."""
    raw = fixture_raw()
    old, _, end, _ = at.layout(raw)
    live = [(1 << 48) | (slot << 16) | (i + 1) for i, slot in enumerate(slots)]
    registry = {slot: at.ident_bytes(ident) for slot, ident in zip(slots, live)}
    size = max(slots) + 2
    block = b''.join(registry.get(i, hole(i, 3)) for i in range(size))
    records = b''.join(
        at.record(ident, [None, live[i^2]] if i<2 else [live[i^2], None],
                  (10+i//2*.001, 20+i%2*.00005), 0, live[i^1], bool(i%2))
        for i,ident in enumerate(live))
    station = (2 << 48) + 1
    suffix = (uvarint(1) + at.ident_bytes(station) + uvarint(1)
              + _station_bytes_noname(station, -81.7, 47.6)
              + raw[raw.index(b'\x0ewaw_track_hs_1', end):])
    return uvarint(size)+block+uvarint(len(old))+records+suffix, block


@pytest.mark.parametrize('slots', [(0,1,2,3), (1,3,4,7), (0,5,120,125), (0,65535,65767,66028)])
def test_new_tracks_append_after_all_slots(slots):
    raw, block = sparse(slots)
    old, start, end, _ = at.layout(raw)
    assert len(old) == 4
    assert [i>>16 & 0xffffffff for i in old] == list(slots)
    size = slots[-1]+2
    for lon in (13, 14):
        data = dict(type='LineString', coordinates=[[lon,23],[lon+.002,23]])
        result = at.patch(raw, at.prepare(raw, dict(preset='custom', geojson=data)))
        ids, ns, ne, nodes = at.layout(result)
        after_slots, offset = read_uvarint(result, 0)
        assert after_slots == size+4
        assert result[offset:offset+len(block)] == block
        assert ids[:len(old)] == old and len(nodes) == len(old)+4
        assert ids[-4:] == [(1<<48)+(i<<16)+1 for i in range(size, size+4)]
        assert result[ns:ns+end-start] == raw[start:end] and result[ne:] == raw[end:]
        old, start, end, raw, size = ids, ns, ne, result, after_slots


@pytest.mark.parametrize('invalid', [
    hole(2), hole(0, 0), hole(0, kind=0xfffe),
    at.ident_bytes((2<<48)+1), at.ident_bytes(1<<48),
    uvarint(1<<64), b'\x80'*11, hole(0)[:-1]+b'\x81\x00'
])
def test_unverified_slots_are_rejected(invalid):
    raw, _ = sparse((1,3,4,7))
    with pytest.raises(ValueError):
        at.layout(raw[:1]+invalid+raw[1+len(hole(0,3)):])


def test_mismatched_live_count_and_dangling_reference_are_rejected():
    raw, _ = sparse((1,3,4,7))
    ids,start,end,nodes = at.layout(raw)
    with pytest.raises(ValueError,match='数量'):
        at.layout(raw[:start-1]+uvarint(9)+raw[start:])
    part = raw[start:nodes[ids[1]].position]
    wrong = part.replace(at.ident_bytes(ids[2]),at.ident_bytes((1<<48)+3))
    with pytest.raises(ValueError,match='邻接'):
        at.layout(raw[:start]+wrong+raw[start+len(part):])
    with pytest.raises(ValueError,match='不完整'):
        at.registry(raw[:start-2],0,1)


def test_sparse_station_rename_never_touches_tracks(tmp_path):
    raw, _ = sparse((1,3,4,7))
    src, dst = tmp_path/'src.nimbyrails5', tmp_path/'named.nimbyrails5'
    source = SAVE_1204 + bytes(4) + (246).to_bytes(4,'little') + Zstd().compress(raw)
    src.write_bytes(source)
    assert ws.readiness(src)['track'] == dict(count=4, free_slots=5, planned=4)
    catalog = at.dispatch(dict(operation='catalog', save=str(src)))
    station, = catalog['stations']
    names = {station['id']: 'North Terminal'}
    preview = coords.set_station_names(src,dst,names,preview=True)
    assert preview['changed_count']==1 and not dst.exists()
    result = coords.set_station_names(src,dst,names,expected_fingerprint=preview['fingerprint'])
    assert result['reverse_decompress_verified'] and src.read_bytes()==source
    after = Zstd().decompress(at.split_save(dst)[1])
    off = at.layout(raw)[2]
    assert after[:off]==raw[:off] and at.station_catalog(after)[0]['name']=='North Terminal'


def test_slot_limit_includes_free_slots(monkeypatch):
    raw, _ = sparse((1,3,4,7))
    plan = at.prepare(raw, dict(preset='custom', geojson=dict(type='LineString',coordinates=[[13,23],[13.002,23]])))
    monkeypatch.setattr(at, 'MAX_REGISTRY_SLOTS', 12)
    with pytest.raises(ValueError,match='超过上限'):
        at.patch(raw,plan)
