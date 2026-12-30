"""Small structural fixtures. No player data or Workshop assets are bundled."""
import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import toolkit_backend as backend
import toolkit_binary as binary
import toolkit_linestyle as style
import toolkit_savereader as sr
import toolkit_scheduleconfig as sc
import toolkit_workspace as ws
from toolkit_binary import uvarint as u
from test_toolkit_scheduleconfig import _raw, DAILY

HEADER = bytes.fromhex('4e4d425902000100140004001c726b08f6000000') + bytes(40)
KEY = '9876/Rail/badge.png'
REF = b'\x04\x049876\x0eRail/badge.png'
LINE_ID = hex((4 << 48) + 1)
SECOND = hex((4 << 48) + 65537)


def ident(kind, index=0):
    return u(((kind << 48) + (index << 16) + 1) * 2)


def table(kind, count):
    return u(count) + b''.join(ident(kind, i) for i in range(count)) + u(count)


def network():
    lines = table(4, 2)
    schedules = table(6, 2)
    for i in range(2):
        # Identical names and opposite Schedule slot order guard against positional pairing.
        label = b'\x05Route\x01R'
        color = u(0xff112233)
        tags = b'\x01\xce\x01' if i else b'\x00'
        lines += (ident(4, i) + b'\x02\0\0\0' + ident(6, 1-i) + label + b'\0' + color +
                  b'\x01\0\x01' + tags + bytes(4) + b'\x04' + b'payload' + bytes.fromhex('0000000101'))
        schedules += (ident(6, i) + b'\x02' + label + color + b'\x01\0\x02' + ident(4, 1-i)
                      + b'shifts\0\x05icons\x1ctextures/line/icon_line2.svg\0\x01')
    tags = u(20000) + u(2)
    for tag, name in ((103, b'Bus'), (104, b'Rail')):
        tags += u(2*tag)*2 + b'\0' + u(len(name)) + name + bytes.fromhex('ffffffff0f010200')
    tags += b'\x02\x00\xce\x01\x00\xd0\x01'
    return (lines + table(5, 1) + ident(5) + b'rolling-stock' + schedules +
            table(7, 1) + ident(7) + b'asset' + tags)


def test_map_tags_from_inline_route_fields_and_long_utf8_names():
    name = '大城市轨道交通运营管理有限公司'.encode()
    raw = network().replace(b'\x03Bus', u(len(name)) + name)
    raw = raw.replace(b'payload', b'\x02' + ident(2) + ident(2, 1))
    raw = raw.replace(b'\x01R\0', u(len(name)) + name + b'\0')
    routes = sr.read_lines_from_raw(raw, map_metadata=True)
    assert [ln.tags for ln in routes] == [[], ['0x67']]
    assert all(ln.code == name.decode() and len(ln.stops) == 2 for ln in routes)
    assert style.tag_table(raw, max_name=256).tags['0x67']['name'] == name.decode()
    assert style.tag_table(raw, max_name=256).tags['0x68']['name'] == 'Rail'
    damaged = raw.replace(b'\x01\xce\x01', b'\x01\xcf\x01', 1)
    assert sr.read_lines_from_raw(damaged, map_metadata=True)[1].tags is None


def test_map_export_line_tags_keep_hierarchy_and_ignore_schedule_and_station_tags(tmp_path):
    import argparse
    import json
    path = tmp_path / 'export.json'
    path.write_text(json.dumps([
        dict(id='0x11', name='城市', **{'class': 'Tag'}),
        dict(id='0x12', name='地铁', parent_id='0x11', **{'class': 'Tag'}),
        dict(id='a', name='A', lonlat=[20, 10], tags=['0x11'], **{'class': 'Station'}),
        dict(id='b', name='B', tags=['0x11'], **{'class': 'Schedule'}),
        *[dict(id=str(i), name='同名', stops=[dict(station_id='a')], **{'class': 'Line'}, **fields)
          for i, fields in enumerate([dict(tags=['0x12','0x12']), dict(tags=[]), {}, dict(tags='invalid')])]
    ]), encoding='utf8')
    result = backend.command_map_data(argparse.Namespace(export=path))
    assert result['tags'][1]['parent'] == '0x11'
    assert [l['tags'] for l in result['lines']] == [['0x12'], [], None, None]


def depot_network(*, station_icon=b'\0\0\0\1', line_icon=b'\0\0\0\1\1',
                  schedule_icon=b'\0\x05icons\x21textures/line/icon_line_depot.svg\0\1',
                  track=0, shared=False, station_setting=0):
    def station(i, icon):
        return (ident(2, i) + u(20198) + b'\1' + bytes(16) + b'\x04Yard' + bytes(3)
                + b'\1' + ident(1, i+track) + b'\0\1' + ident(8, i) + bytes(8) + u(station_setting)
                + b'\x32\1\0' + icon)
    # Two stations have the same name. Only the second owns the depot track.
    stations = (table(2, 2) + station(0, b'\0\0\0\1') + station(1, station_icon)
                + table(3, 1) + ident(3))
    stop = b'\1\1' + u(302) + ident(2, 1) + b'\1\1' + bytes(10)
    stop += b'\0\0\1' + ident(2, 1) + b'\1\0\1' + u(302) + bytes(2)
    depot = b'\2\2\0\2\0\0\1' + ident(1, 1) + stop + line_icon
    raw = network().replace(b'\4payload' + style.DEFAULT, depot, 1)
    if shared:
        raw = raw.replace(b'\4payload', b'\4payload' + ident(2, 1))
    prefix, tail = raw.rsplit(b'\0\x05icons\x1ctextures/line/icon_line2.svg\0\1', 1)
    return stations + prefix + schedule_icon + tail


def test_depot_writes_all_three_icons_and_repairs_previously_partial_assignments():
    icons = {KEY: {'station': True}}
    raw = depot_network()
    partial = depot_network(line_icon=REF+b'\0\1', schedule_icon=REF+b'\0\0')
    complete = depot_network(station_icon=REF+b'\1', line_icon=REF+b'\0\1', schedule_icon=REF+b'\0\0')
    def assign(source, icon):
        return style.plan(source, style.read_routes(source), style.verified_tags(source), icons,
                          dict(icon_assignments={LINE_ID: icon}))
    assert assign(raw, KEY)[0] == complete
    repaired, changes = assign(partial, KEY)
    assert repaired == complete and len(changes) == 1
    before, after = changes[0]['before'], changes[0]['after']
    assert before['station_id'] == hex((2 << 48) + 65537) and before['station_name'] == 'Yard'
    assert before['icon'] == after['icon'] == KEY
    assert before['station_icon'] == '' and after['station_icon'] == KEY
    assert assign(complete, KEY) == (complete, [])
    assert assign(complete, '')[0] == raw
    assert assign(depot_network(station_icon=REF+b'\1'), '')[0] == raw


@pytest.mark.parametrize('setting', [0, 4, 8])
def test_tagged_stations_preserve_tags_on_rename_and_depot_icon_round_trip(tmp_path, setting):
    import toolkit_coordedit as coords
    tags = style._tag_list([104, 103])
    raw = depot_network(station_setting=setting).replace(b'\x04Yard' + bytes(3), b'\x04Yard' + bytes(2) + tags)
    source, output = [tmp_path / (x + '.nimbyrails5') for x in ('source', 'out')]
    source.write_bytes(HEADER + binary.Zstd().compress(raw))
    stations = coords.verified_name_stations(raw)
    assert len(stations) == 2
    names = {stations[0].id: 'New yard'}
    preview = coords.set_station_names(source, output, names, only_unnamed=False, preview=True)
    coords.set_station_names(source, output, names, only_unnamed=False,
                             expected_fingerprint=preview['fingerprint'])
    assert ws.read_save(output)[2] == raw.replace(b'\x04Yard', b'\x08New yard', 1)
    assert ws.read_save(source)[2] == raw

    def assign(data, key):
        return style.plan(data, style.read_routes(data), style.verified_tags(data),
                          {KEY: {'station': True}}, dict(icon_assignments={LINE_ID: key}))[0]
    patched = assign(raw, KEY)
    assert patched.count(REF) == 3 and patched.count(tags) == 2
    assert assign(patched, '') == raw


@pytest.mark.parametrize('bad', [style._tag_list([999]), style._tag_list([0]), style._tag_list([103, 103]),
                                 b'\1' + u(207), b'\1' + ident(2), u(16385)])
def test_invalid_station_tag_references_block_writes(bad):
    import toolkit_coordedit as coords
    raw = depot_network().replace(b'\x04Yard' + bytes(3), b'\x04Yard' + bytes(2) + bad, 1)
    with pytest.raises(style.StructureError, match='STATION-(TAGS|RECORD)'):
        coords.verified_name_stations(raw)
    assert not style.read_routes(raw)[LINE_ID].public()['paired']


def test_depot_rejects_unsupported_station_icons_and_unverified_station_links():
    for raw in [depot_network(shared=True), depot_network(track=2), depot_network(station_setting=6),
                depot_network(station_icon=b'\0\0\0\0'),
                depot_network().replace(b'\1\1'+u(302)+ident(2,1), b'\1\1'+u(302)+ident(2))]:
        rows = style.read_routes(raw)
        assert not rows[LINE_ID].public()['paired'] and rows[SECOND].public()['paired']
        with pytest.raises(ValueError):
            style.plan(raw, rows, style.verified_tags(raw), {KEY:{'station':True}},
                       dict(icon_assignments={LINE_ID:KEY}))
    raw = depot_network()
    with pytest.raises(ValueError):
        style.plan(raw, style.read_routes(raw), style.verified_tags(raw), {KEY:{'station':False}},
                   dict(icon_assignments={LINE_ID:KEY}))


def test_model_gates():
    meta = lambda n: [{'class':'ExportMeta','model_version':n}]
    assert backend.detect_game_version(meta(246), HEADER)['safe_to_write']
    assert backend.detect_game_version(meta(246), binary.SAVE_1205+HEADER[12:])['safe_to_write']
    for modified in (HEADER[:12], HEADER[:10]+b'\x06\0'+HEADER[12:], HEADER[:16]+bytes(20)):
        assert not binary.save_version_info(modified)['safe_to_write']
    for n in (230, 231, 245, 247, '246'):
        assert not backend.detect_game_version(meta(n), HEADER)['safe_to_write']
        with pytest.raises(RuntimeError):
            backend.validate_save_export(b'', meta(n), HEADER)


def test_two_icon_tails_and_tags_are_reversible():
    raw = network()
    rows = style.read_routes(raw)
    tags = style.verified_tags(raw)
    assert set(tags) == {'0x67', '0x68'}
    request = dict(selected=[LINE_ID, SECOND], mode='add', tags=['0x68'], icon=KEY)
    patched, changes = style.plan(raw, rows, tags, {KEY:{}}, request)
    assert len(changes) == 2
    assert patched.count(REF + b'\0\x01') == patched.count(REF + b'\0\0') == 2
    readback = style.read_routes(patched)
    assert readback[SECOND].tags == (103,104)
    assert readback[LINE_ID].icon == KEY
    restored, _ = style.plan(patched, readback, tags, {}, dict(request, mode='remove', icon=''))
    assert restored == raw
    for invalid in (dict(icon='999/other.png'), dict(tags=['0x123']), dict(selected=[LINE_ID,LINE_ID])):
        with pytest.raises(ValueError):
            style.plan(raw, rows, tags, {KEY:{}}, dict(request, **invalid))


def test_assign_different_icons_in_one_copy(tmp_path, monkeypatch):
    other = '9876/Rail/special-long-name.png'
    catalog = {KEY: {'digest': 'one'}, other: {'digest': 'two'}}
    monkeypatch.setattr(style, 'icon_catalog', lambda raw, **kwargs: catalog)
    source = tmp_path / 'sample.nimbyrails5'
    output = tmp_path / 'combined.nimbyrails5'
    original = HEADER + binary.Zstd().compress(network())
    source.write_bytes(original)
    req = dict(operation='line-style', save=str(source), fingerprint=ws.fingerprint(source),
               selected=[], icon_assignments={LINE_ID: KEY, SECOND: other})
    preview = ws.dispatch(req)
    assert {row['id']: row['after']['icon'] for row in preview['changes']} == req['icon_assignments']
    req.update(apply=True, preview_hash=preview['preview_hash'], output=str(output))
    for change in ({SECOND: KEY, LINE_ID: other}, {LINE_ID: KEY}, {LINE_ID: KEY, SECOND: ''}):
        with pytest.raises(ValueError):
            ws.dispatch(dict(req, icon_assignments=change))
    catalog[other]['digest'] = 'changed'
    with pytest.raises(ValueError):
        ws.dispatch(req)
    assert not output.exists()
    catalog[other]['digest'] = 'two'
    result = ws.dispatch(req)
    assert result['compressed_readback_verified'] and result['atomic_write_verified']
    assert source.read_bytes() == original
    raw = binary.Zstd().decompress(binary.split_save(output)[1])
    rows = style.read_routes(raw)
    assert {k: v.icon for k, v in rows.items()} == req['icon_assignments']
    restored, _ = style.plan(raw, rows, style.verified_tags(raw), {},
                             dict(icon_assignments={LINE_ID: '', SECOND: ''}))
    assert restored == network()


def test_icons_and_tags_have_independent_scopes():
    raw = network()
    rows, tags = style.read_routes(raw), style.verified_tags(raw)
    icons = {KEY: {}}
    req = dict(selected=[SECOND], mode='add', tags=['0x68'], icon_assignments={LINE_ID: KEY})
    patched, changes = style.plan(raw, rows, tags, icons, req)
    assert len(changes) == 2
    result = style.read_routes(patched)
    assert result[SECOND].tags == (103,104) and result[SECOND].icon == ''
    assert result[LINE_ID].tags == () and result[LINE_ID].icon == KEY
    mixed, changes = style.plan(patched, result, tags, icons,
                                dict(selected=[LINE_ID], mode='add', tags=['0x68'],
                                     icon_assignments={LINE_ID: '', SECOND: KEY}))
    assert len(changes) == 2 and style.read_routes(mixed)[LINE_ID].tags == (104,)
    for invalid in (None, [], {'0x0': KEY}, {LINE_ID: None}, {SECOND: 'unknown'}, {SECOND: {}}):
        with pytest.raises(ValueError):
            style.plan(raw, rows, tags, icons, dict(req, icon_assignments=invalid))
    for invalid in (dict(icon=KEY), dict(selected=[])):
        with pytest.raises(ValueError):
            style.plan(raw, rows, tags, icons, dict(req, **invalid))


def test_corrupt_links_are_not_writable():
    raw = network()
    corrupt = raw.replace(b'icon_line2.svg', b'icon_broke.svg', 1)
    rows = style.read_routes(corrupt)
    assert not rows[SECOND].icon_spans and rows[LINE_ID].icon_spans
    with pytest.raises(ValueError):
        style.plan(corrupt, rows, style.verified_tags(raw), {KEY:{}}, dict(selected=[SECOND], icon=KEY))
    assert not style.verified_tags(raw[:-1]+b'\x03')
    with pytest.raises(ValueError):
        style.read_routes(raw.replace(ident(4,1)+b'shifts', ident(4)+b'shifts'))
    rows[LINE_ID].children = (int(SECOND,16),)
    with pytest.raises(ValueError):
        style.plan(raw, rows, style.verified_tags(raw), {}, dict(selected=[LINE_ID], mode='add', tags=['0x68']))


def test_save_copy_requires_preview_and_fingerprint(tmp_path):
    source = tmp_path / 'sample.nimbyrails5'
    original = HEADER + binary.Zstd().compress(network())
    source.write_bytes(original)
    req = dict(operation='line-style',save=str(source))
    catalog = ws.dispatch(req)
    output = tmp_path / 'new.nimbyrails5'
    req.update(fingerprint=catalog['fingerprint'],selected=[SECOND], mode='replace', tags=['0x68'])
    preview = ws.dispatch(req)
    assert not output.exists()
    req.update(apply=True, output=str(output), preview_hash=preview['preview_hash'])
    for mismatch in (dict(fingerprint='other'), dict(preview_hash='other'), dict(mode='add')):
        with pytest.raises(ValueError):
            ws.dispatch(dict(req, **mismatch))
    assert not output.exists()
    result = ws.dispatch(req)
    assert result['compressed_readback_verified'] and result['atomic_write_verified']
    header, frame, _ = binary.split_save(output)
    assert header == HEADER
    assert style.read_routes(binary.Zstd().decompress(frame))[SECOND].tags == (104,)
    with pytest.raises(RuntimeError):
        ws.dispatch(req)
    assert source.read_bytes() == original


def test_pack_requires_enabled_line_section_and_safe_path(tmp_path):
    root = tmp_path/'steamapps/workshop/content/1134710/9876'
    (root/'Rail').mkdir(parents=True)
    (root/'mod.txt').write_text('[ModMeta]\nname=Pack\n[Icons]\nname=Group\nmodel=line,schedule\nfolder=Rail\n'
                                '[Icons]\nname=Group\nmodel=station\nfolder=Rail\n'
                                '[Icons]\nname=Group\nmodel=line\nfolder=../other\n')
    (root/'Rail/badge.png').write_bytes(bytes.fromhex('89504e470d0a1a0a0000000d494844520000004000000040')+bytes(9))
    assert not style.icon_catalog(network(),[tmp_path])
    assert list(style.icon_catalog(b'\x04\x049876\x04Pack\x0e\x05Group\x05Group',[tmp_path])) == [KEY]


def test_real_list_key_survives_localization_and_edit():
    from test_toolkit_scheduleconfig import _group, _entry, AIRPORT
    legacy = _group(DAILY, "Airport", [_entry(3600, 127, 7102, AIRPORT, 2)], AIRPORT)
    header = (b'\0' + u(0xff112233) + b'\x01\0\x02\0\x0c\0\x01' + u(7100)*2)
    raw = legacy.replace(style.string(sc.DEFAULT_GROUP_NAME), header + style.string("Default"))
    before = sc.get_operating_group(raw, DAILY)
    assert before.order_list_id_raw == 7100 and before.group_name == "Default"
    _, _, after, _ = sc.set_operating_group(raw, DAILY, {0: {"days_mask":31}})
    assert sc.group_to_dict(after)['order_list_id_raw'] == 7100
    assert not sc.read_operating_groups(raw.replace(u(7100)*2, u(7100)+u(7102)))


def test_mod_count_and_used_ids_are_independent():
    raw = _raw() + u(8752) + u(123456) + u(987654) + b'\0\0' + u(33) + b'\0\x09buildings\x12Built-in buildings\x0dWeird and Wry'
    plan = sc.group_to_dict(sc.get_operating_group(raw, DAILY))['entries']
    extra = {'line_id':plan[-1]['line_id'],'time_seconds':30000}
    plan.append(dict(extra,stacked_entries=[dict(extra,time_seconds=30420)]))
    result, _, after, _ = sc.set_operating_group(raw, DAILY, entry_plan=plan)
    assert [e.order_id for e in after.all_entries[-2:]] == [8754,8756]
    assert sc._order_counter_field(result,8756).raw == 8756


def test_skipped_stop_and_unassigned_waypoint_preserve_indices():
    data = bytes.fromhex('02 01 28 50 64 08 04 01 00 00 00 00 06 01 28 8c01 a001 08')
    assert sr._extract_stop_times(data, 0, len(data), 4) == [(0,20),(40,50),(0,0),(70,80)]
    stops = u(3) + ident(1) + ident(2) + u(3320) + b'\0\1\1\0\0' + ident(1,1) + ident(2,1)
    assert sr._collect_stops(stops,0,len(stops)) == [(2<<48)+1,0,(2<<48)+65537]


def test_real_1204_pair():
    save, export = os.environ.get('NIMBY_TEST_1204'), os.environ.get('NIMBY_TEST_1204_EXPORT')
    if not (save and export):
        pytest.skip('Set NIMBY_TEST_1204 and NIMBY_TEST_1204_EXPORT for a paired read-only test')
    header, frame, _ = binary.split_save(Path(save))
    raw = binary.Zstd().decompress(frame)
    objs = backend.load_objects(Path(export))
    assert backend.validate_save_export(raw,objs,header)['all_schedule_records_verified']
    routes = style.read_routes(raw)
    tags = style.verified_tags(raw)
    assert set(tags) == {o['id'] for o in objs if o['class']=='Tag'}
    direct = {route.name:route for route in sr.read_line_timetables(raw)}
    for line in (o for o in objs if o['class']=='Line'):
        row = routes[line['id']].public()
        if len(line['stops']) >= 2:
            observed = direct[line['name']]
            assert [(s.station_id, s.arrival, s.departure) for s in observed.stops] == [
                (s['station_id'], s['arrival'], s['departure']) for s in line['stops']]
        assert (row['name'],row['code'],set(row['tags'])) == (line['name'],line['code'],set(line['tags']))

def test_inherited_branch_reference_does_not_grant_write_permission():
    tail = REF + bytes(2)
    n = len(tail)
    for parent, other, expected in [(2, tail, KEY), (0, tail, ''), (2, tail[:-1]+b'\x01', '')]:
        route = style.Route(0, 1, parent, (), 3, 'REMA3', 'A3', 0, (), (), (), False)
        style._icon(tail + other, route, n, n, 2*n)
        assert route.icon == expected
        assert not route.icon_spans and not route.public()['paired']
