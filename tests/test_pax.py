"""Independent model-246 fixture and regression coverage for passenger settings."""
import struct
import pytest

import toolkit_binary as core
import toolkit_demand as demand
import toolkit_pax as pax
import toolkit_roster as roster
from toolkit_linestyle import string, uv
from test_demand import table
from test_management import registry, train


def block():
    cats = string('Default') + bytes(4) + bytes(19 * 5)
    paths = (b'\0' + struct.pack('<f', 60) + bytes(11)) * 4
    return cats + paths + b'\0'


def fixture(tmp_path, prefix=core.SAVE_1205, model=246):
    raw = (struct.pack('<fff', 5, 2, .77) + block() + b'\4\0\1' + uv(300) + uv(32)
           + table(True)[4:])
    path = tmp_path / 'Base.nimbyrails5'
    path.write_bytes(prefix + bytes(4) + model.to_bytes(4,'little') + bytes(40) + core.Zstd().compress(raw))
    return path, raw


@pytest.mark.parametrize('prefix', core.MODERN_SAVE_PREFIXES)
def test_pax_and_commuter_combined_copy(tmp_path, prefix):
    source, raw = fixture(tmp_path, prefix)
    initial = demand.dispatch(source, {})
    assert len(initial['pax']['categories']) == 20 and len(initial['pax']['paths']) == 4
    assert initial['pax']['categories'][0]['name'] == 'Default'
    assert initial['pax']['weights'] == {}
    weights = [100,36] + [0]*18
    edits = [['name',1,'通勤'],['icon',1,'builtin'],['profile',1,1],['path_name',1,'快车'],
             ['bias',1,119],['delay',1,600],['fare_km',1,1.04],['fare_allowance',1,20],
             ['speed',1,45],['slow_s',1,3600],['weights',0,weights]]
    req = dict(curve='0x0', changes=[['return_s',0,28800],['commuter_p',167,37]],
               pax_changes=edits, fingerprint=initial['fingerprint'])
    preview = demand.dispatch(source, req)
    assert len(preview['pax_changes']) == len(edits)
    out = tmp_path / 'New.nimbyrails5'
    req.update(preview_hash=preview['preview_hash'], output=str(out), apply=True)
    with pytest.raises(ValueError):
        demand.dispatch(source, dict(req,pax_changes=edits[:-1]))
    assert not out.exists()
    demand.dispatch(source, req)
    data = demand.dispatch(out,{})
    assert data['pax']['categories'][1] == dict(name='通勤',icon='builtin',profile=1)
    assert data['pax']['paths'][1]['fare_km'] == pytest.approx(1.04)
    assert data['pax']['weights'] == {'0x0':weights}
    assert data['curves'][0]['data']['return_s'][0] == '28800'
    assert float(data['curves'][0]['data']['commuter_p'][-1]) == pytest.approx(37)
    assert data['curves'][1:] == initial['curves'][1:]
    assert core.Zstd().decompress(core.split_save(source)[1]) == raw
    expected = (string('通勤') + b'\1\0' + string('icons') + string('textures/pax_category/icon_sax_0.svg'))
    payload = core.Zstd().decompress(core.split_save(out)[1])
    assert expected in payload
    assert string('快车') + struct.pack('<f',119) + uv(1200) + struct.pack('<ff',1.04,20) + uv(90)+uv(7200) in payload
    assert uv(1)+uv(0)+uv(200)+uv(72)+bytes(18)+b'\4\0\1'+uv(300)+uv(32) in payload


def test_bad_pax_data_and_stale_references(tmp_path):
    source, raw = fixture(tmp_path)
    initial = demand.dispatch(source, {})
    req = dict(fingerprint=initial['fingerprint'],curve='0x0')
    for invalid in [[['name',0,'a\nb']], [['name',0,'a'],['name',0,'b']], [['weights',0,[0]*20]],
                    [['weights',0,[99]*19]], [['profile',1,4]], [['name',20,'1']], [['speed',1,4]],
                    [['slow_s',0,3601]], [['bias',1,float('nan')]], [['icon',0,'local:fake/path']],
                    [['fare_km',1,True]], [['name',-1,'changed']], [['paths',0,'x']]]:
        with pytest.raises(ValueError):
            demand.dispatch(source,dict(req,pax_changes=invalid))
    for field,value in [('commuter_p',101), ('return_s',86401)]:
        with pytest.raises(ValueError):
            demand.dispatch(source,dict(req,changes=[[field,0,value]]))
    with pytest.raises(ValueError):
        demand.dispatch(source,dict(req,curve='0xe',changes=[['return_s',0,15]]))
    header = core.split_save(source)[0]
    source.write_bytes(header+core.Zstd().compress(raw.replace(block(),block()+b'\xff')))
    read = demand.dispatch(source,{})
    assert 'pax_warning' in read and 'pax' not in read and len(read['curves']) == 3
    with pytest.raises(ValueError):
        demand.dispatch(source,dict(req,fingerprint=read['fingerprint'],pax_changes=[['name',0,'a']]))


def test_unverified_model_blocked(tmp_path):
    p, _ = fixture(tmp_path, model=247)
    with pytest.raises(RuntimeError):
        demand.dispatch(p,{})


def test_passenger_resource_round_trip():
    for key in ['local:tkt_icons_123456abcdef/icons/乘客.png','123456/icons/work.png']:
        r = pax.Reader(block(),0)
        data = dict(categories=[pax._category(r) for _ in range(20)],
                    paths=[pax._profile(r) for _ in range(4)], weights={})
        changed, _, resources = pax.revise(data,dict(id='0xc'),[['icon',0,key],['weights',0,[1]*20]],
                                            {key:dict(digest='accepted')})
        assert resources == {key:'accepted'}
        buf = pax.encode(changed)+bytes(3)
        assert pax._parse(buf,0,len(buf))[2] == changed


def test_all_four_vehicle_variants_and_strict_following_flag():
    def sample(kind, flag=0):
        row = bytearray(train('Vehicle','001'))
        row[-9] = kind
        row[-7] = flag
        return registry(5,[bytes(row)]) + registry(6,[bytes(60)])
    for kind in range(4):
        assert len(roster.vehicles(sample(kind))) == 1
    for kind,flag in [(4,0),(1,2)]:
        with pytest.raises(ValueError):
            roster.vehicles(sample(kind,flag))
