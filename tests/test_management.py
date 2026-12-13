"""No real saves needed for the management and service-check regressions."""
from types import SimpleNamespace as Row

import pytest

import toolkit_deadlock as dl
import toolkit_roster as roster
import toolkit_savereader as sr
import toolkit_servicecheck as service
import toolkit_webapp as web
import toolkit_workspace as ws
import toolkit_yard as yard
from toolkit_linestyle import string, uv


def registry(kind, rows):
    ids = [uv(((kind << 48) + (j << 16) + 1)*2) for j in range(len(rows))]
    return (uv(len(ids)) + b''.join(ids) + uv(len(ids))
            + b''.join(key + data for key, data in zip(ids,rows)))


def train(name, code):
    return uv(10) + string(name) + string(code) + bytes([0,0,0,1,0,0,0,4,90,0])


def fleet():
    return registry(5, [train('A','EX 01'), train('A','EX 01'), train('B','')])+registry(6,[bytes(60)])


def test_train_edits_by_generation_not_by_name():
    raw = fleet()
    rows = roster.vehicles(raw)
    a,b,c = rows
    assert next(t for t in sr.read_trains_from_raw(raw) if t.id==a).code == 'EX 01'
    out,r = roster.plan(raw, True, rows, {}, '', {b:dict(name='新车 42')})
    assert not r['blocked'] and len(r['duplicates']['code'])==1
    assert out == registry(5,[train('A','EX 01'),train('新车 42','EX 01'),train('B','')])+registry(6,[bytes(60)])
    assert roster.vehicles(out)[b].code=='EX 01'
    changed,r = roster.plan(raw,True,rows,{},'',{c:dict(code='ｅｘ 01')})
    assert r['blocked'] and raw==changed
    for edits in [{hex(int(c,16)+1):dict(name='C')},{c:dict(name='')},
                  {c:dict(code='X\nY')},{a:dict(code='中'*14)},{a:dict(model=8)}]:
        with pytest.raises(ValueError):
            roster.plan(raw,True,rows,{},'',edits)


def test_duplicates_independent_and_remain_visible():
    old=roster.conflicts({'a':('A','X'),'b':('B','X'),'c':('C','')})
    new=roster.conflicts({'a':('A','X'),'b':('A',''),'c':('C','')})
    assert not old['name'] and not new['code']
    assert roster.new_conflicts(old,new)
    assert not roster.new_conflicts(old,old)


def test_preview_is_bound_to_source_and_plan(monkeypatch, tmp_path):
    raw=fleet()
    header=roster.binary.SAVE_1204+bytes(4)+(246).to_bytes(4,'little')
    monkeypatch.setattr(roster,'read_save',lambda _: ('hash',header,raw,len(header)))
    key=next(iter(roster.vehicles(raw)))
    req=dict(operation='fleetNames',edits={key:{'code':'EX 8'}},source_fingerprint='hash')
    preview=roster.dispatch(tmp_path,req)
    assert preview['preview_hash']
    with pytest.raises(ValueError):
        roster.dispatch(tmp_path,dict(req,source_fingerprint='stale'))
    with pytest.raises(ValueError):
        roster.dispatch(tmp_path,dict(req,apply=True,preview_hash=preview['preview_hash'],
                                       edits={key:{'code':'EX 9'}}))


def test_station_owner_preserves_unrelated_tags():
    tags={'0x1':dict(root='0x1',leaf=False),'0x2':dict(root='0x1',leaf=True),
          '0x3':dict(root='0x1',leaf=True),'0x4':dict(root='0x4',leaf=True)}
    assert roster.replace_owner((105,2,4,1),tags,'0x1','0x3')==(105,4,3)
    assert roster.replace_owner((2,105,4),tags,'0x1','0x2')==(2,105,4)
    for owner in ('0x4','0x1','0x0'):
        with pytest.raises(ValueError):
            roster.replace_owner((2,4),tags,'0x1',owner)


def test_station_recommendations_obey_assignments_and_selectors(monkeypatch):
    entries=[Row(line_id='L',parameters=(2,1,2,4,6),days_mask=1)]
    monkeypatch.setattr(roster.sc,'read_operating_groups',lambda _: [
        Row(schedule_id='assigned',readonly_reason='',all_entries=entries),
        Row(schedule_id='idle',readonly_reason='',all_entries=[Row(line_id='L',parameters=(2,1,2,1,1),days_mask=1)])])
    selectors=[Row(selector=4,route_index=1),Row(selector=6,route_index=2)]
    monkeypatch.setattr(roster.sc,'read_operating_lines',lambda *_:[Row(line_id='L',selectors=selectors)])
    monkeypatch.setattr(roster.sr,'read_lines_from_raw',lambda _:[Row(id='0x1',stops=['a','b','c','d'])])
    rows={k:Row(name=k,tags=()) for k in ('a','b','c','d','0x9')}
    result=roster.station_catalog(None,rows,{'0x2':dict(leaf=True)},
        {'L':Row(name='Service',depot=False,schedule=1,tags=(2,)),
         'D':Row(name='Yard',depot=True,schedule=3,tags=(2,),station=Row(id=9))},
        [Row(schedule_id='assigned',train_ids=['train'])])
    assert [r['id'] for r in result['rows'] if r['candidates']]==['b','c','0x9']
    assert result['rows'][-1]['depot']


def timetable(cycle=480):
    return sr.TimetableRecord('schedule','KG',None,cycle,[
        sr.TimetableStop('a',0,10,10),sr.TimetableStop('b',100,117,17),
        sr.TimetableStop('c',210,245,35),sr.TimetableStop('b',350,367,17)],450)


def test_compare_order_cycle_margin_and_wrong_generation():
    a,b=timetable(),timetable(465)
    b.stops[1].departure=121
    b.stops[2].departure=248
    c=timetable()
    c.stops.reverse()
    out=service.compare({'kg':a,'old':a,'bad':a},{'kg':b,'new':a,'bad':c},{'b':'Burrard'})
    assert len(out['skipped'])==3
    stops=out['lines'][0]['stops']
    assert stops[0]['before'][3]-stops[0]['after'][3]==15
    assert stops[1]['after'][4]==4 and stops[1]['name']=='Burrard'
    assert stops[2]['terminal'] and stops[2]['after'][4]==3
    assert stops[3]['after'][4]==0


def test_week_boundary_and_unrelated_single_stops(monkeypatch):
    def order(k,days,seconds,params):
        return Row(line_id=k,days_mask=days,time_seconds=seconds,parameters=params,
                   offset_group_index=0,order_id=22,line_name=k,repeat_count=1,
                   stacked_entries=(),continue_into_next=True)
    last=order('L',64,86250,(2,1,2,8,10,1,0,0))
    first=order('D',1,5000,(2,1,2,1,1,1,0,0))
    other=order('X',1,7000,(2,1,2,1,1,1,0,0))
    group=Row(schedule_id='service',entries=[first,other,last],group_name='Test',readonly_reason='',
              schedule_name='Expo',selection_key='service/2')
    selectors=[Row(selector=k,station_id=s,route_index=i) for i,(k,s) in enumerate([(8,'a'),(10,'b')])]
    lines=[Row(line_id='L',stop_count=4,route_schedule_id='schedule',selectors=selectors),
           Row(line_id='D',stop_count=1,route_schedule_id='yard',selectors=[])]
    monkeypatch.setattr(service.sc,'read_operating_groups',lambda _:[group])
    monkeypatch.setattr(service.sc,'read_operating_lines',lambda *_:lines)
    monkeypatch.setattr(service.sr,'read_line_timetables',lambda _:[timetable()])
    monkeypatch.setattr(service.sr,'read_schedule_assignments',lambda _:[Row(schedule_id='service',train_ids=['t'])])
    monkeypatch.setattr(service.sr,'read_stations_from_raw',lambda _:[])
    monkeypatch.setattr(service.ls,'read_routes',lambda _:{'D':Row(depot=True),'X':Row(depot=False)})
    r=service.wait_report(None,3600,600)
    assert r['checked']==1 and len(r['warnings'])==1
    w=r['warnings'][0]
    assert (w['arrival'],w['current'],w['suggested'])==(service.WEEK-60,5000,540)
    first.parameters=(2,1,4,1,1,1,0,0)
    assert service.wait_report(None,3600,600)['deadlines']==1
    first.parameters=(2,1,2,1,1,1,0,0)
    last.repeat_count=None
    assert service.wait_report(None,3600,600)['skipped']==1


def test_one_way_and_overlapping_limits():
    posts=[(1,dl.Signal(1,.4,1,0)),(2,dl.Signal(1,.35,0,6)),(3,dl.Signal(1,.9,1,8))]
    assert yard.permitted(posts,0,1)
    assert not yard.permitted(posts,1,0)
    assert yard.permitted(posts,1,.6)
    geo=Row(detail=lambda _:({2:[(.2,.6,.1,.3)]},{}))
    hits,ids=yard.risks(geo,{1:posts},[{1:{(.1,.8):{0}}},{1:{(.5,.2):{1},(.1,.5):{2}},
                                                            2:{(.5,.7):{3},(.1,.2):{4}}}])
    assert len(hits)==2 and ids=={2}
    assert {x['outbound'][0] for x in hits}=={1,4}


def test_yard_paths_check_both_endpoints_and_reverse_search(monkeypatch):
    tokens = {i:Row(connections=links, state_code=0, lon=i*.001, lat=0)
              for i, links in [(1,(None,2)), (2,(1,3)), (3,(2,None))]}
    def port(track, next_track):
        side = tokens[track].connections.index(next_track)
        return side, side
    net = Row(nodes=tokens, switches=lambda: {}, port=port)
    for k, at in [(1,.8),(2,.2),(3,.4)]:
        signals = {k:[(k,dl.Signal(k,at,1,0))]}
        assert yard.paths(net,signals,1,{3}) == ({3:[3,2,1]},False)
        assert yard.paths(net,signals,1,{3},reverse=True) == ({},False)
        assert yard.paths(net,signals,3,{1},reverse=True) == ({1:[3,2,1]},False)
    tokens[2].state_code=1
    assert yard.paths(net,{},1,{3}) == ({},False)
    tokens[2].state_code=0
    monkeypatch.setattr(yard,'MAX_STATES',1)
    assert yard.paths(net,{},1,{3}) == ({},True)


def test_other_save_must_be_local_and_service_checks_are_readonly(tmp_path,monkeypatch):
    source=tmp_path/'saves'
    source.mkdir()
    original=source/'a.nimbyrails5'
    other=tmp_path/'b.nimbyrails5'
    for p in [original,other]:
        p.write_bytes(b'untouched')
    monkeypatch.setattr(web,'SAVE_DIR',source)
    req=dict(operation='serviceCheck',mode='compare',save=str(original),second_save=str(other))
    with pytest.raises(RuntimeError):
        web.TaskManager()._build_args('workspace',req)
    with pytest.raises(ValueError,match='只读取'):
        ws.dispatch(dict(req,apply=True))
