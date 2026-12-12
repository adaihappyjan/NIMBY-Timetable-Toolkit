"""Small, synthetic regressions for the workbench, with no player assets."""
import pytest

import toolkit_autoroute as routes
import toolkit_autotrack as at
import toolkit_binary as binary
import toolkit_iconpack as icons
import toolkit_scheduleconfig as config
import toolkit_workspace as ws
from test_modded_save import multi_schedule
from test_toolkit_autoroute import feature, ll
from test_toolkit_autotrack import save_fixture
from test_toolkit_scheduleconfig import _entry, _group, DAILY, AIRPORT, DEPOT
from test_toolkit_workspace import objects, run


LINES = [{'id': AIRPORT, 'stop_count': 2}, {'id': DEPOT, 'stop_count': 1}]


def test_child_depot_keeps_repeat_and_original_group():
    raw = _group(DAILY, 'Daily', [
        _entry(60, 127, 500, AIRPORT, 0, stacked_count=1)
        + _entry(120, 127, 502, DEPOT, 6)], DEPOT)
    groups = config.read_operating_groups(raw)
    row = config.group_to_dict(groups[0])
    options = dict(days_mask=31, depot_ids=[DEPOT], interval=420)
    with pytest.raises(ValueError, match='子指令'):
        ws.preset_updates(row, options, LINES)
    options.update(include_stacked=True)
    with pytest.raises(ValueError, match='共用'):
        ws.preset_updates(row, options, LINES)
    plan = ws.preset_updates(row, dict(options, split_offsets=True), LINES)
    patched, _ = config.apply_presets(raw, groups, {row['selection_key']: plan})
    result = config.read_operating_groups(patched)[0]
    service, child = result.all_entries
    assert child.days_mask == service.days_mask == 31
    assert child.repeat_count == 3 and child.offset_group_index == 0
    assert service.offset_group_index == 1
    assert result.distributions[1].fixed_interval_seconds == 420
    assert result.distributions[0].mode == groups[0].distributions[0].mode
    one = ws.preset_updates(row, dict(depot_once=True, depot_ids=[DEPOT]), LINES)
    assert one['child_updates'][0, 0]['repeat_count'] == 1


def test_entire_family_and_skip_mode(tmp_path, monkeypatch):
    source = save_fixture(tmp_path)
    header, _, _ = binary.split_save(source)
    source.write_bytes(header + binary.Zstd().compress(multi_schedule()))
    mark = ws.fingerprint(source)
    monkeypatch.setattr(config, 'read_operating_lines', lambda *args: [
        type('Line', (), dict(line_id=AIRPORT, name='Airport', stop_count=2, selectors=[]))()])
    groups = config.read_operating_groups(multi_schedule())
    keys = [g.selection_key for g in groups]
    opts = dict(interval=480, whole_schedule=True)
    request = dict(selected=keys[:1], fingerprint=mark, preset=opts)
    with pytest.raises(ValueError, match='时间边界'):
        ws.batch(source, dict(request, preset=dict(days_mask=31, periods=[])))
    with pytest.raises(ValueError, match='整表'):
        ws.batch(source, request)
    res = ws.batch(source, dict(request, skip_ineligible=True))
    assert res['no_changes'] and len(res['skipped']) == 1
    request.update(selected=keys[:2])
    res = ws.batch(source, request)
    assert [c['selection_key'] for c in res['changes']] == keys
    assert res['changes'][-1]['empty_sibling']
    out = tmp_path/'out.nimbyrails5'
    request.update(apply=True, output=str(out), preview_hash=res['preview_hash'])
    with pytest.raises(ValueError, match='预览'):
        ws.batch(source, dict(request, preset=dict(opts, interval=421)))
    assert not out.exists()
    assert ws.batch(source, request)['compressed_readback_verified']
    assert ws.fingerprint(source) == mark
    assert all(g.distributions[0].fixed_interval_seconds == 480
               for g in config.read_operating_groups(ws.read_save(out)[2]))


@pytest.mark.parametrize('coords,indices', [
    ([[12, 22], [12.005, 22], [12, 22]], [0, 1]),
    ([[12, 22], [12.005, 22.005], [12, 22.005], [12.005, 22]], [0, 2]),
])
def test_map_conflicts_never_authorize_writing(tmp_path, coords, indices):
    source = save_fixture(tmp_path)
    payload = dict(save=str(source), preset='custom', map_conflicts=True,
                   geojson=dict(type='Feature', properties=None,
                                geometry=dict(type='LineString', coordinates=coords)))
    res = at.dispatch(payload)
    assert not res['can_apply'] and res['conflicts'] == indices
    out = tmp_path/'out.nimbyrails5'
    with pytest.raises(at.RouteConflict):
        at.dispatch(dict(payload, apply=True, fingerprint=res['fingerprint'], output=str(out)))
    assert not out.exists()


def test_close_parallel_return_requires_approval(tmp_path, monkeypatch):
    start, end = ll(450, 100), ll(1500, 110)
    route = feature([(100,100), (3300,100), (1200,110)])
    geo, info = routes.route_graph([route], start, end)
    assert info['trimmed_terminals'] == [1]
    assert 0 < info['snap_m'][1] <= 12
    monkeypatch.setattr(routes, 'automatic_route', lambda *a, **kw: (geo, info))
    req = dict(save=str(save_fixture(tmp_path)), preset='auto')
    res = at.dispatch(req)
    assert res['requires_snap_confirmation']
    write = dict(req, apply=True, output=str(tmp_path/'out.nimbyrails5'), fingerprint=res['fingerprint'])
    with pytest.raises(ValueError, match='端点'):
        at.dispatch(write)
    assert at.dispatch(dict(write, allow_snap=True))['appended_nodes'] == res['nodes']


def test_timeline_week_wrap_and_bad_reversal():
    data = objects([run(60, 180), run(240, 450), run(604700, 100, 'D'), run(800, 799)])
    result = ws.train_timeline(data, 'T', {'D'})
    assert [e['kind'] for e in result['events']] == ['service','turn','service','turn','depot','overlap']
    assert result['events'][-2]['end'] == 604900
    assert len(result['issues']) == 1
    assert any(i.get('seconds') == 40 for i in ws.continuity(data)['issues'])
    other = ws.train_timeline(objects([run(100,200), run(600000,600020,'D')]), 'T', {'D'})
    assert other['events'][-1]['kind'] == 'idle'
    assert other['events'][-1]['end'] == 604900


def test_train_marker_index_maintains_uniqueness():
    trains = [dict(id=hex((5<<48)+(i<<16)+1), name='T') for i in range(80)]
    def record(t):
        return binary.encoded_id(t['id']) + b'\x00\x01T'
    raw = b''.join(record(t) for t in trains) + record(trains[1])
    idx = binary.index_train_markers(raw, trains)
    assert idx is not None
    for t in trains[2:]:
        assert binary.locate_train_record(raw,t) == binary.locate_train_record(raw,t,marker_index=idx)
    with pytest.raises(RuntimeError, match='found 2'):
        binary.locate_train_record(raw, trains[1], marker_index=idx)


def test_dark_badge_keeps_short_hex_recipe():
    recipe = dict(bg='#123', fg='#fff', shape='round', text='X1')
    assert icons._badge(recipe) == {**recipe, 'bg':'#112233', 'fg':'#ffffff'}
    assert recipe['fg'] == '#fff'


def test_overlapping_blueprint_and_occupied_bridge_preview(tmp_path):
    initial = dict(save=str(save_fixture(tmp_path)), preset='custom', map_conflicts=True,
                   geojson=dict(type='LineString', coordinates=[[12+i*.001, 22] for i in range(31)]))
    base, upper = (tmp_path/name for name in ('base.nimbyrails5', 'upper.nimbyrails5'))
    at.dispatch(dict(initial, apply=True, output=str(base), fingerprint=at.dispatch(initial)['fingerprint']))
    req = dict(initial, save=str(base), player_obstacle_mode='bridge')
    preview = at.dispatch(req)
    assert preview['requires_overlap_confirmation']
    write = dict(req, apply=True, output=str(upper), fingerprint=preview['fingerprint'])
    with pytest.raises(ValueError, match='重叠'):
        at.dispatch(write)
    assert not upper.exists()
    assert at.dispatch(dict(write, allow_overlap=True))['appended_nodes'] == preview['nodes']
    blocked = at.dispatch(dict(req, save=str(upper)))
    assert not blocked['can_apply'] and blocked['conflicts'] == [0]
    assert 2 in blocked['levels'] and '目标高度' in blocked['warnings'][0]


def test_audit_sample_prioritizes_errors_and_keeps_totals():
    full = dict(issues=[dict(status='unknown', train=i) for i in range(501)]
                        + [dict(status='error', train=700)], coverage=[dict(train=1)])
    preview = ws.summarize_audit(full)
    assert preview['issue_counts'] == {'unknown': 501, 'error': 1}
    assert len(preview['issues']) == 500 and preview['issues'][0]['train'] == 700
    assert len(full['issues']) == 502 and preview['coverage'] == full['coverage']


def test_timeline_uses_only_a_matching_save_export_pair(tmp_path):
    source, export = tmp_path/'save', tmp_path/'export'
    source.write_bytes(b'first')
    export.write_bytes(b'second')
    args = dict(operation='timeline', save=str(source), export=str(export), train='T',
                _cache_dir=str(tmp_path), fingerprint=ws.fingerprint(source),
                export_fingerprint=ws.fingerprint(export))
    cache = ws.plan_cache(args, args['fingerprint'], args['export_fingerprint'])
    ws.atomic_store(cache, ws.compact_plan(objects([run(10,20)])))
    assert ws.dispatch(args)['events'][0]['kind'] == 'service'
    export.write_bytes(b'third')
    with pytest.raises(ValueError, match='重新检查'):
        ws.dispatch(args)
