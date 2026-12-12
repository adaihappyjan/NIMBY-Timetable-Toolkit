"""Generated data only. Regression coverage for large, modded 1.19 saves."""
import struct

import pytest

import toolkit_autotrack as track
import toolkit_backend as backend
import toolkit_coordedit as coords
import toolkit_savereader as reader
import toolkit_scheduleconfig as config
from toolkit_binary import assignment_bytes, encoded_id, uvarint as uv
from test_toolkit_autotrack import fixture_raw
from test_toolkit_scheduleconfig import AIRPORT, DAILY, _entry, _text


def track_table():
    mods = [
        ('waw_track_hs_1', 'High speed'), ('waw_track_tram_1', 'Tram'),
        ('waw_track_mid_1', 'Medium speed'), ('custom_rail', '自定义轨道'),
    ]
    marker = b'\x06tracks\x1acommon/base_diamond_bp.png' + bytes(6)
    sections = b''.join(bytes([flag]) + struct.pack('<8d', 90, 5, 2, 1, 1, 1, 1, 1) + marker
                        for flag in (0, 2, 4))
    metadata = b''.join(b'\x04' + _text(key) + _text(title) for key, title in mods)
    records = b''.join(_text(key) + bytes([1, 2*i]) + _text(title) + _text(key + '_name') + sections
                       for i, (key, title) in enumerate(mods, 1))
    return metadata + records + b'\x1fwaw_internal_footprint_building\x01\x02'


def modded(variant=8, level=uv(199), speed=12.5):
    raw = fixture_raw().split(b'\x0ewaw_track_hs_1', 1)[0]
    _, start = track.registry(raw, 0, 1)
    # First node has one null and one eight-byte connection.
    return (raw[:start+9] + uv(variant) + level + raw[start+11:start+22] +
            struct.pack('<f', speed) + raw[start+26:] + track_table())


def test_mod_tracks_are_preserved_when_appending():
    raw = modded()
    ids, start, end, nodes = track.layout(raw)
    assert (nodes[ids[0]].variant, nodes[ids[0]].level_code) == (8, 199)
    prepared = track.prepare(raw, {'preset': 'vandry-dessane'})
    result = track.patch(raw, prepared)
    ids2, start2, end2, _ = track.layout(result)
    assert ids2[:len(ids)] == ids and len(ids2) > len(ids)
    assert result[start2:start2+end-start] == raw[start:end]
    assert result[end2:] == raw[end:]
    with pytest.raises(ValueError, match='重复铺设'):
        track.prepare(result, {'preset': 'vandry-dessane'})


@pytest.mark.parametrize('invalid', [
    modded(10), modded(7), modded(level=uv(201)), modded(level=b'\x80\x00'),
    modded(speed=float('nan')), modded(speed=-1), modded(speed=0.0001),
    modded().replace(b'custom_rail', b'unknown_key', 1),
    modded().replace(b'\x01\x08'+_text('自定义轨道'), b'\x01\x0a'+_text('自定义轨道')),
    modded().replace(b'base_diamond_bp.png', b'bad_diamond_tex.png', 1),
])
def test_mod_track_write_stays_fail_closed(invalid):
    with pytest.raises(ValueError, match='未识别'):
        track.layout(invalid)


def test_bad_connections_and_duplicates_are_not_silently_dropped():
    raw = modded()
    ids, start, end, nodes = track.layout(raw)
    first = raw[start:nodes[ids[1]].position]
    with pytest.raises(ValueError, match='重复'):
        track.layout(raw[:end] + first + raw[end:])
    bad = first.replace(track.ident_bytes(ids[2]), track.ident_bytes(ids[3]), 1)
    with pytest.raises(ValueError, match='邻接'):
        track.layout(raw[:start] + bad + raw[start+len(first):])


def test_line_end_tolerated_only_in_stored_station_label():
    slot = _text('测试站\n')
    assert coords._read_name(slot, 0) is None
    assert coords._read_name(slot, 0, trim_line_end=True) == ('测试站', len(slot))
    assert coords._read_name(_text('测\n试'), 0, trim_line_end=True) is None
    assert not coords.valid_station_name('测试站\n')


def multi_schedule():
    header = (encoded_id(DAILY) + _text('同名') + _text('') + uv(0xff123456)
              + b'\x00\x02' + uv(202) + uv(20300) + b'\x02\x00\x0c\x00\x03')
    first = uv(500)*2 + _text('区间') + uv(1) + _entry(31, 127, 502, AIRPORT, 2)
    second = (uv(504)*2 + _text('区间') + uv(1) + _entry(180, 127, 506, AIRPORT, 2, stacked_count=1)
              + _entry(300, 31, 508, AIRPORT, 2))
    empty = uv(510)*2 + _text('空') + uv(0)
    return header + first + second + empty + bytes(40) + uv(1) + uv(512)*2


def test_tagged_schedule_preserves_siblings_and_shared_offsets():
    raw = multi_schedule()
    first, second, empty = config.read_operating_groups(raw)
    assert config.read_shift_counts(raw) == {DAILY: 1}
    assert first.group_line_id is None and first.order_list_count == 3
    assert config.group_to_dict(first)['kind'] == 'timetable'
    assert not config.group_to_dict(empty)['editable']
    assert len({g.selection_key for g in (first, second, empty)}) == 3
    for key in (DAILY, '同名'):
        with pytest.raises(ValueError, match='ambiguous'):
            config.set_operating_group(raw, key, {0: {'time_seconds': 4000}})
    new, _, after, n = config.set_operating_group(raw, first.selection_key, {0: {'time_seconds': 4000}})
    assert after.entries[0].time_seconds == 4000 and n == 1
    assert config.group_to_dict(config.get_operating_group(new, second.selection_key)) == config.group_to_dict(second)
    assert new.endswith(raw[first.entries_end:])
    with pytest.raises(ValueError, match='read-only'):
        config.set_operating_group(raw, empty.selection_key, {0: {'days_mask': 7}})
    with pytest.raises(ValueError, match='shared'):
        config.set_operating_group(raw, second.selection_key, offset_mode="fixed", fixed_interval_seconds=120)
    assert not config.read_operating_groups(raw.replace(uv(504)*2, uv(500)*2))
    assert not config.read_operating_groups(raw.replace(uv(504)*2, uv(504)+uv(502)))
    assert not config.read_operating_groups(raw[:-12])


def test_assignment_with_spare_shift_requires_consistent_inverse_maps():
    train_ids = ['0x5000000000001', '0x5000000010001']
    shift_ids = ['0x91', '0x92', '0x93']
    block = uv(3) + b''.join(encoded_id(i) for i in shift_ids)
    tail = assignment_bytes(train_ids, shift_ids[:2])
    raw = encoded_id(DAILY) + _text('同名') + bytes(12) + block + tail + bytes(8)
    assignment, = reader.read_schedule_assignments(raw)
    assert assignment.train_ids == train_ids and assignment.shift_ids == shift_ids
    assert not reader.read_schedule_assignments(raw[:-18] + bytes(18))


def test_same_name_uses_distinct_boundaries_and_name_only_writes_refuse():
    records = [{'class': 'Schedule', 'name': 'Same', 'id': key}
               for key in (DAILY, '0x60000003c0001')]
    data = [encoded_id(o['id']) + uv(0) + _text(o['name']) + bytes(22) for o in records]
    ends, starts, errors = backend.schedule_record_boundaries(b''.join(data), records, by_id=True)
    assert not errors and len(ends) == 2
    assert ends[DAILY] == starts[records[1]['id']] == len(data[0])
    with pytest.raises(RuntimeError, match='唯一'):
        backend.resolve_schedule_names(records, ['Same'])


def test_flagged_allocator_requires_full_anchor_and_unambiguous_counter():
    tail = uv(9000) + uv(123456) + uv(987654) + b'\x01\x01' + uv(38)
    anchor = b'\x00\x09buildings\x12Built-in buildings\x0dWeird and Wry'
    assert config._order_counter_field(tail+anchor, 8752).raw == 9000
    for invalid in (tail+anchor[:11], (tail+anchor)*2, tail[:-3]+b'\x01\x03\x26'+anchor):
        with pytest.raises(ValueError, match='ambiguous'):
            config._order_counter_field(invalid, 8752)


def test_tag_cluster_with_zero_flags_and_unassigned_shift():
    raw = b'\xff\xff\xff\xff\x0f\0\0\0' + uv(202)*2 + uv(0) + _text('区域')
    tag, = reader.read_tags_from_raw(raw)
    assert (tag.id, tag.name) == ('0x65', '区域')
    assert not reader.read_schedule_assignments(multi_schedule())
    assert config.read_shift_counts(multi_schedule())[DAILY] == 1


def test_route_and_standalone_with_identical_text_have_separate_keys():
    header = encoded_id('0x60000003c0001') + _text('同名') + _text('') + uv(0xff123456)
    template = (header + b'\x01\0\x02' + encoded_id(AIRPORT) + b'\x0c\0\x01'
                + uv(602)*2 + _text('默认') + uv(1) + _entry(0, 127, 604, AIRPORT, 0)
                + bytes(3) + encoded_id(AIRPORT) + bytes(37))
    raw = template + multi_schedule()
    groups = config.read_operating_groups(raw)
    assert len(groups) == 4 and config.group_to_dict(groups[0])['kind'] == 'template'
    with pytest.raises(ValueError, match='ambiguous'):
        config.get_operating_group(raw, '同名')
    assert config.get_operating_group(raw, groups[1].selection_key).owner_line_id is None
    assert config.get_operating_group(raw, groups[0].schedule_id).owner_line_id == AIRPORT
