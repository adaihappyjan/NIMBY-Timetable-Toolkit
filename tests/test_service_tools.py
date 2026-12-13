"""Regression fixtures for route extension, weekly exports and platform joins."""
from types import SimpleNamespace

import pytest

import toolkit_autoroute as ar
import toolkit_autotrack as at
import toolkit_extension as ex
import toolkit_platforms as pl
import toolkit_savereader as sr
from toolkit_departures import report


def test_closing_leg_needs_consistent_totals_and_station():
    prefix = ex.numbers(0, 1, 9546, 0, 300, 240)
    suffix = ex.numbers(0, 0, 123456, 88, 1, 1, 0, 0, 0, 0, 359762, 350216, 403200, 393654)
    raw = prefix+bytes(50)+suffix
    rows = [(0,150,len(prefix),(60,0)), (196800,196827,0,(54,len(prefix)+50))]
    assert sr._cycle_summary(raw,rows,44,len(raw)) == (201600,4773,len(raw),179881)
    assert sr._cycle_summary(raw,rows,45,len(raw)) is None
    assert sr._cycle_summary(raw,rows,44,len(raw)-1) is None
    assert sr._cycle_summary(raw[:-1]+b'\x00',rows,44,len(raw)) is None


def test_station_report_handles_reverse_fragments_and_week_wrap():
    objects = [{'class':'Station','id':k,'name':k} for k in 'ABC']
    stops = [dict(station_id=k,leg_distance=500) for k in 'ABCB']
    def run(i,j,times):
        return dict(line_id='line', enter_stop_idx=i, exit_stop_idx=j, arrival_departure=times)
    runs = [run(0,0,[0,1]), run(2,3,[3539,3540,3570,3580]), run(2,3,[3650,3660,3690,3695]),
            run(0,1,[4900,5000,5100,5200]),run(0,3,[6000,6010,6020,6030,6040,6050,6060,6070])]
    objects += [{'class':'Line','id':'line','stops':stops},
                {'class':'Schedule','id':'s','name':'S','trains':{'1':['a'],'2':['a']},
                 'tz_delta_s':-3600,'shifts':[dict(id=k,runs=runs) for k in 'ab']}]
    d = report(objects,dict(station='C'))
    assert d['total']==3 and d['days'][6]['first']==86340
    assert d['days'][6]['hours'][1]['minimum']==120
    assert report(objects,dict(station='B',direction='A'))['total']==1
    assert report(objects,dict(station='B',direction='C'))['total']==1
    assert report(objects,dict(station='A'))['total']==2
    assert report(objects,dict(station='C',day_start=0,utc=True))['days'][0]['first']==3540


def test_layer_confirmation_only_at_verified_tips():
    def feature(typ,layer,x,y):
        return dict(properties=dict(subclass='rail',layer=layer,brunnel=typ),
                    extent=4096,x=8192,y=8192,
                    geometry=dict(coordinates=[[dict(x=x,y=500),dict(x=y,y=500)]]))
    a,b = [ar.lonlat((8192*4096+x,8192*4096+500)) for x in (100,3500)]
    fs = [feature('bridge',1,100,1500),feature('tunnel',-1,1500,3500)]
    with pytest.raises(ar.LayerBreak) as exc:
        ar.route_graph(fs,a,b)
    detail = exc.value.detail
    assert detail['layers']==[1,-1] and detail['angle']==0
    token = ar._approved_break.set(detail)
    try:
        data,info = ar.route_graph(fs,a,b)
        assert info['layer_break']==detail and len(data['features'])==3
        with pytest.raises(ValueError):
            ar.route_graph(fs+[feature('bridge',1,1500,1800)],a,b)
    finally:
        ar._approved_break.reset(token)


def test_grade_check_only_for_direct_jumps():
    d = dict(coordinates=[(0,0),(.00008,0),(.00016,0),(.00024,0)],levels=[1,2,0,1],warnings=[])
    at.grade_check(d,dict(level_height_m=5))
    assert d['requires_grade_confirmation'] and len(d['grade_changes'])==1
    assert d['grade_changes'][0]['slope']>1000


def test_station_anchored_ports_do_not_select_bypass():
    def node(x,links):
        return SimpleNamespace(lon=x/111200, lat=0, direction=1, level_code=0, connections=links)
    net = pl.Network.__new__(pl.Network)
    net.nodes = {1:node(0,[None,2]),2:node(100,[1,3]),3:node(250,[2,None]),
                 4:node(949,[2,None]),5:node(1000,[None,6]),6:node(1100,[5,None])}
    net.groups = {88:{1:dict(id='0x1')}}
    net.station = {1:88,2:88}
    net.geo = SimpleNamespace(detail=lambda k:({},{}))
    ports = list(net.ports(88,5))
    assert len(ports)==1 and ports[0]['tip']=='0x3' and ports[0]['ok']
    assert 745 < ports[0]['gap'] < 755
    net.nodes[3].level_code = 2
    assert not next(net.ports(88,5))['ok']
    assert not list(net.ports(89,5))


def test_extension_rejects_non_mirrored_routes_and_duplicate_terminals():
    assert ex.mirrored([1,2,3,4,3,2])
    assert not ex.mirrored([1,2,3,4,2,3])
    assert not ex.mirrored([1,2,1,2])
    assert not ex.mirrored([1,2,3,2,1])
    assert not ex.mirrored([1,0,3,0])
    with pytest.raises(ValueError):
        pl.join(None,{},[dict(selected={'tip':'0x1'}, track='0x2'),
                         dict(selected={'tip':'0x1'},track='0x3')],{})
