"""Real table encodings, fake coordinates. Never touch a game directory."""
from types import SimpleNamespace
import struct

import pytest

import toolkit_autotrack as at
import toolkit_binary as binary
import toolkit_deadlock as dl
import toolkit_linestyle as ls
import toolkit_trackplan as tp
from test_toolkit_autotrack import fixture_raw, multi_route, save_fixture

TRAIN = (5 << 48) + 1
SIGNAL = (8 << 48) + 1
TRACK = (1 << 48) + 1
HEADER = binary.SAVE_1204+bytes(4)+(246).to_bytes(4,'little')
OLD = (at.ident_bytes(SIGNAL)+bytes([1,0,8,0])+at.ident_bytes(TRACK)
       +struct.pack('<dbb',.38,-1,1)+bytes.fromhex('02000000901c0101000000'))


def fixture(tmp_path):
    data = fixture_raw()
    first = at.layout(data)[3][TRACK]
    p = tp._ref_offset(first)
    data = data[:p]+b'\x01'+at.ident_bytes(SIGNAL)+data[p+1:]
    data = data[:p-39]+struct.pack('<f',40/3.6)+data[p-35:]
    data += b'\x01'+at.ident_bytes(TRAIN)+b'\x01'+at.ident_bytes(TRAIN)+bytes(60)
    data += b'\x01'+at.ident_bytes(SIGNAL)+b'\x01'+OLD+b'\x01'+at.ident_bytes(TRAIN)+bytes(30)
    source = tmp_path/'plan.nimbyrails5'
    source.write_bytes(HEADER+binary.Zstd().compress(data))
    return dict(save=str(source),geojson=dict(type='LineString',coordinates=[[30,20],[30.015,20]]))


def apply(tmp_path, req, preview, name='test', **extra):
    output = tmp_path/(name+'.nimbyrails5')
    at.dispatch(dict(req,apply=True,output=str(output),fingerprint=preview['fingerprint'],**extra))
    return binary.Zstd().decompress(binary.split_save(output)[1])


@pytest.mark.parametrize('direction',['left','right'])
@pytest.mark.parametrize('mode',['path','oneway','beacon'])
def test_plan_both_directions(tmp_path,direction,mode):
    req = dict(fixture(tmp_path),signal_mode=mode,track_direction=direction)
    preview = at.dispatch(req)
    plan = preview['signal_plan']
    n = plan['counts']['path']
    assert n >= 4 and plan['counts'] == dict(path=n,oneway=0 if mode=='path' else n,beacon=2 if mode=='beacon' else 0)
    assert at.dispatch(req)['fingerprint'] == preview['fingerprint']
    with pytest.raises(ValueError,match='请先核对双线'):
        apply(tmp_path,req,preview)
    with pytest.raises(ValueError,match='重新预览'):
        apply(tmp_path,dict(req,signal_spacing_m=900),preview,allow_signals=True)
    data = apply(tmp_path,req,preview,allow_signals=True)
    ids,_,_,nodes = at.layout(data)
    _,z,signals,motion,*_ = tp._table(data)
    assert len(signals) == 1+len(plan['posts'])
    assert data[z:z+41] == OLD and nodes[TRACK].speed_limit_kmh == 40
    records = {k:dl.signal_record(rec) for k,rec in dl.records(data,z,signals,motion)}
    for post in plan['posts']:
        sid = int(post['id'],16)
        rec = records[sid]
        assert rec.track in ids[4:] and rec.track == int(post['track'],16)
        assert rec.direction == {0:1,8:-1,6:0}[rec.kind]
        assert sid in ls.Reader(data,tp._ref_offset(nodes[rec.track])).vector(8)
        assert 120 <= post['along_m'] <= preview['length_m']-120
        assert (post['coord'][1]>20) == ((direction=='left') ^ bool(post['lane']))
        assert (nodes[nodes[rec.track].connections[1]].lon > nodes[rec.track].lon) == (not post['lane'])
    with pytest.raises(ValueError):
        at.dispatch(dict(req,save=str(tmp_path/'test.nimbyrails5')))
    with pytest.raises(ValueError):
        tp._append(data,set(ids[4:]),nodes,plan['posts'],preview)


def test_limits_are_read_only(tmp_path):
    req = fixture(tmp_path)
    assert at.dispatch(dict(req,operation='catalog'))['speed_limits'] == [dict(kmh=40,nodes=1)]
    base = apply(tmp_path,req,at.dispatch(req))
    req['speed_sections'] = [dict(leg=1,start_m=0,end_m=300,kmh=25),dict(leg=1,start_m=300,kmh=80)]
    preview = at.dispatch(req)
    assert not preview['speed_plan']['write']
    assert preview['speed_plan']['sections'][-1]['end_m']==preview['length_m']
    assert apply(tmp_path,req,preview,'speed') == base
    for item in (dict(kmh=True),dict(leg=2),dict(end_m=10000),dict(start_m=-1),dict(start_m=200)):
        with pytest.raises(ValueError,match='限速'):
            at.dispatch(dict(req,speed_sections=[req['speed_sections'][0],dict(req['speed_sections'][1],**item)]))


def test_partial_plan_keeps_original_leg_numbers(tmp_path,multi_route):
    req = dict(save=fixture(tmp_path)['save'],preset='auto',from_coord=[30,20],
               via=[{'station':'bad'},{'coord':[30.03,20]},{'coord':[30.045,20]}],
               to_coord=[30.06,20],signal_mode='path',speed_sections=[dict(leg=4,start_m=0,kmh=60)])
    result = at.dispatch(req)
    assert result['requires_partial_confirmation']
    assert {x['leg'] for x in result['signal_plan']['posts']} == {3,4}
    apply(tmp_path,req,result,allow_signals=True,allow_partial=True)


def test_guard_station_ends_junctions_and_oneway(tmp_path,monkeypatch):
    req = dict(fixture(tmp_path),signal_mode='path')
    monkeypatch.setattr(at,'station_catalog',lambda data:[dict(lon=30.0075,lat=20)])
    plan = at.dispatch(req)['signal_plan']
    assert all(abs(s['coord'][0]-30.0075)>.001 for s in plan['posts'])
    assert plan['posts']
    part = dict(coordinates=[[30+i*.001,20] for i in range(8)],length_m=730)
    nodes = {i:SimpleNamespace(connections=(None,1-i),lon=30.003,lat=20.001*(1 if i else -1)) for i in range(2)}
    assert (1,3) in tp._guard({1:part},nodes,set(),[])
    result = dict(interfaces=[dict(selected=dict(id='0x0'),track='0x1',outbound=True)])
    with pytest.raises(ValueError,match='单向标'):
        tp._check_approaches(result,nodes,{1:{-1}})
    tp._check_approaches(result,nodes,{1:{1}})
    short = at.dispatch(dict(req,signal_clearance_m=950))
    assert not short['signal_plan']['posts'] and any('无合适' in w for w in short['warnings'])


def test_unknown_structure_fails_closed(tmp_path):
    req = dict(fixture(tmp_path),signal_mode='path')
    with pytest.raises(ValueError,match='单线'):
        at.dispatch(dict(req,track_count=1))
    with pytest.raises(ValueError,match='1.20.4'):
        at.dispatch(dict(req,save=str(save_fixture(tmp_path))))
    with pytest.raises(ValueError,match='信号表'):
        tp._table(fixture_raw())
    with pytest.raises(ValueError,match='信号间距'):
        at.dispatch(dict(req,signal_spacing_m=False))
