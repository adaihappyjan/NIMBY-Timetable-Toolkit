"""Large 1.20 registries generated in memory. No player data required."""
import struct

import pytest

import toolkit_autotrack as track
import toolkit_coordedit as coords
import toolkit_demand as demand
import toolkit_savereader as reader
import toolkit_scheduleconfig as config
from toolkit_binary import Zstd, encoded_id, uvarint as uv
from test_compatibility_1204 import HEADER, ident, table
from test_demand import table as demand_table
from test_modded_save import modded, multi_schedule, track_table
from test_toolkit_scheduleconfig import AIRPORT, _entry, _text


def large_registry():
    tracks = [('waw_track_hs_1', 'High speed'), ('waw_track_tram_1', 'Tram'),
              ('waw_track_mid_1', 'Medium speed')]
    tracks.extend((f'rail_{n}', f'自定义 {n}') for n in range(4, 136))
    # Non-default textures, 4 references per layer. Deliberately no diamond.
    layers = b''.join(uv(layer) + b'\4' + _text('mod') + _text('new.png') + bytes(9)
                      for layer in range(0, 12, 2))
    profiles = b''.join(uv(flag) + struct.pack('<8d', 90-flag, 5, 2, 1, 1, 1, 1, 1)
                        + bytes(6) + layers for flag in (0, 2, 4))
    meta = b''.join(b'\4' + _text(key) + _text(name) for key, name in tracks[:-1])
    data = b''.join(_text(key) + uv(int(n != 134)) + uv(n*2) + _text(name)
                    + _text('loc') + profiles for n, (key, name) in enumerate(tracks, 1))
    return (modded().split(track_table(), 1)[0] + meta + data
            + b'\x1fwaw_internal_footprint_building\x01\x02')


@pytest.mark.parametrize('mode', ['ground', 'bridge', 'tunnel'])
def test_large_mod_registry_roundtrip(mode):
    raw = large_registry()
    materials = reader.track_definitions(raw)
    assert len(materials) == 135 and materials[260]['speeds'] == [316.8, 309.6, 324]
    assert materials[260]['available']
    ids, start, end, _ = track.layout(raw)
    plan = track.prepare(raw, dict(preset='vandry-dessane', variant=260,
                                  bridge_variant=262, tunnel_variant=264, structure_mode=mode))
    changed = track.patch(raw, plan)
    new_ids, new_start, new_end, nodes = track.layout(changed)
    assert new_ids[:len(ids)] == ids
    assert changed[new_start:new_start+end-start] == raw[start:end]
    assert changed[new_end:] == raw[end:]
    variants = {nodes[i].variant for i in new_ids[len(ids):]}
    assert {'ground':260, 'bridge':262, 'tunnel':264}[mode] in variants


def test_disabled_undeclared_and_corrupt_tracks_are_not_selectable():
    raw = large_registry()
    materials = reader.track_definitions(raw)
    for v in (268, 270):
        assert not materials[v]['available']
        with pytest.raises(ValueError, match='未启用'):
            track.prepare(raw, dict(preset='vandry-dessane', variant=v))
    corrupt = raw.replace(_text('rail_88') + b'\1' + uv(176), _text('rail_88') + b'\1' + uv(178))
    assert not reader.track_definitions(corrupt)


def test_mod_track_ids_belong_to_one_save(tmp_path):
    source = tmp_path / 'test.nimbyrails5'
    source.write_bytes(HEADER + Zstd().compress(large_registry()))
    req = dict(save=str(source), preset='vandry-dessane', variant=260)
    with pytest.raises(ValueError, match='读取模组轨道'):
        track.dispatch(req)
    with pytest.raises(ValueError, match='另一份存档'):
        track.dispatch(dict(req, track_source_sha256='a'*64))


def test_long_timetable_and_broken_reference_in_sibling():
    raw = multi_schedule().replace(b'\x0c\0\3', uv(64800) + b'\2\3')
    raw = raw.replace(uv(1) + _entry(31, 127, 502, AIRPORT, 2),
                      uv(50) + b''.join(_entry(31+i, 127, 700+i*2, AIRPORT, 2020) for i in range(50)))
    first, second, empty = config.read_operating_groups(raw)
    assert len(first.entries) == 50 and config.group_to_dict(first)['editable']
    assert config.group_to_dict(second)['editable']
    assert not config.group_to_dict(empty)['editable']
    damaged = raw.replace(encoded_id(AIRPORT), b'\0', 1)
    broken, valid, _ = config.read_operating_groups(damaged)
    assert not config.group_to_dict(broken)['editable']
    # Siblings share the schedule header and offsets. Protect the entire schedule.
    assert valid.readonly_reason == broken.readonly_reason and valid.readonly_reason


def test_station_multiline_and_variable_metadata():
    raw = (table(2, 1) + ident(2) + uv(20000000) + b'\1' + struct.pack('<dd', 0, 0)
           + _text('一层\n二层') + bytes(4) + table(3, 1) + ident(3))
    station, = coords.registered_stations(raw)
    assert station.name == '一层\n二层' and station.lon == station.lat == 0


def test_unlinked_custom_curve_with_resource_and_source_trailer():
    raw = demand_table(True).replace(b'\1\1\4'+_text('mod'), b'\0\1\4'+_text('mod'), 1)
    trailer = struct.pack('<d', 1.25)
    raw = raw.replace(bytes(3)+trailer, b'\0\1'+_text('source')+b'\1\0\0\0'+trailer)
    curve = demand.locate(raw, True)[-1]
    assert curve['name'] == 'Workshop' and not curve['linked']


def test_track_generation_is_not_limited_by_name_scan():
    from test_sparse_tracks import sparse
    raw, _ = sparse((0, 1, 2, 3))
    old = (1 << 48) + 1
    new = (1 << 48) + 0xfffe
    raw = raw.replace(track.ident_bytes(old), track.ident_bytes(new))
    ids, _, _, nodes = track.layout(raw)
    assert ids[0] == new and nodes[ids[2]].connections[0] == new


def test_depot_with_explicit_builtin_station_icon():
    import toolkit_linestyle as style
    from test_compatibility_1204 import depot_network, LINE_ID, KEY, REF
    raw = depot_network(station_icon=b'\0\5icons!textures/station/icon_station.svg\1')
    routes = style.read_routes(raw)
    assert routes[LINE_ID].public()['paired']
    changed, _ = style.plan(raw, routes, style.verified_tags(raw), {KEY:{'station':True}},
                            dict(icon_assignments={LINE_ID:KEY}))
    assert changed == depot_network(station_icon=REF+b'\1', line_icon=REF+b'\0\1',
                                    schedule_icon=REF+b'\0\0')


@pytest.mark.parametrize('name', ['A\tB', ' A', 'A\nB', '\t', 'A\t'])
def test_preserve_leading_tab_tags_only(name):
    import toolkit_tags as tags
    tags.validate([['\tA'], ['\t\tB']])
    with pytest.raises(ValueError):
        tags.validate([[name]])


def test_same_name_does_not_change_score_or_attribute_ambiguous_trains():
    from types import SimpleNamespace as Row
    import toolkit_backend as backend
    rows = [dict(id=x, name='Same', cycle_seconds=600) for x in ('a','b')]
    result = backend._overview_health(rows, [], 0, 4, 3)
    assert result['health_score'] == 100 and result['severity_counts']['info'] == 1
    def group(schedule, owner, *lines, reason=''):
        return Row(schedule_id=schedule, owner_line_id=owner, readonly_reason=reason,
                   all_entries=[Row(line_id=line) for line in lines])
    groups = [group('a', 'x'), group('b', 'y'), group('one', None, 'x', 'x'),
              group('shared', None, 'x', 'y'), group('bad', None, 'y', reason='missing')]
    assignments = [Row(schedule_id=k, train_ids=[k]) for k in ('one', 'shared', 'bad')]
    assert backend._service_trains([Row(**r) for r in rows], groups, assignments) == {'a':{'one'}}


def _timing_leg(i, arrival, departure, *, override=0, dwell=60):
    return (b'\1\1'+uv(2*i)+b'\0'+uv(0)+uv(2*arrival)+uv(2*departure)+uv(0)
            +struct.pack('<ffBfBBB', 0, 108, 0, 1, 0, 1, override)+uv(dwell))


def test_timing_blocks_preserve_turnback_and_long_origin_dwell():
    import toolkit_timetable_writer as writer
    raw = _timing_leg(0, 0, 3642) + _timing_leg(1, 3880, 3910)
    rows = reader._indexed_stop_fields(raw, 0, len(raw), 2)
    assert [row[:2] for row in rows] == [(0,3642), (3880,3910)]
    assert not reader._indexed_stop_fields(raw, 0, len(raw), 3)
    assert not reader._indexed_stop_fields(raw+raw, 0, 2*len(raw), 2)
    assert not reader._indexed_stop_fields(raw, 0, len(raw)-1, 2)
    line = writer.LineTiming('0x1', 'Line', 0, len(raw), writer._indexed_dwell(raw, rows))
    result, _, _ = writer.set_stop_times(raw, line, [50, None])
    new = writer._indexed_dwell(result, reader._indexed_stop_fields(result, 0, len(result), 2))
    assert [s.half for s in new] == [100, 60]
    assert [s.is_manual for s in new] == [True, False]
    assert all(result[s.mode_off+6] == 1 for s in new)
    raw = _timing_leg(0, 0, 30)+_timing_leg(1, 50, 50, override=2, dwell=0)
    rows = reader._indexed_stop_fields(raw,0,len(raw),2)
    assert len(rows) == 2 and writer._indexed_dwell(raw, rows) == []


def test_null_train_default_requires_verified_settings():
    import toolkit_timetable_writer as writer
    raw = struct.pack('<BfBf',1,.7,1,1.25)+b'\0'+uv(180)+b'\xc0\xd1\x02\0\xa0\xfa\x03'
    assert writer._indexed_default(raw,0,len(raw)).half == 180
    assert writer._indexed_default(raw,0,len(raw)-1) is None
    assert writer._indexed_default(raw*2,0,2*len(raw)) is None
