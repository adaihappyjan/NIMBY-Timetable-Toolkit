import math
import pytest
import toolkit_obstacles as ob
import toolkit_autoroute as ar

def coord(x,y):return ar.lonlat((x,y))

def feature(kind,parts,layer='water',props=None):
    return {'x':8192,'y':6000,'extent':4096,'layer':layer,'properties':props or {'class':'lake' if layer=='water' else 'minor'},'geometry':{'type':kind,'coordinates':[[{'x':x,'y':y} for x,y in p] for p in parts]}}

def coords(points):return [coord(8192*4096+x,6000*4096+y) for x,y in points]

def test_crossing_water_between_vertices_elevates_both_ends():
    water=feature(2,[[(400,0),(600,0),(600,1000),(400,1000),(400,0)]])
    result,report=ob.apply_features(coords([(0,500),(1000,500),(2000,500)]),[0,0,0],[water],'bridge')
    assert result==[2,2,0] and report['changed_nodes']==4 and report['water_segments']==1

def test_polygon_hole_and_outside_stay_ground():
    water=feature(2,[[(0,0),(1000,0),(1000,1000),(0,1000),(0,0)],[(100,100),(900,100),(900,900),(100,900),(100,100)]])
    assert ob.apply_features(coords([(300,500),(700,500)]),[0,0],[water],'bridge')[0]==[0,0]
    assert ob.apply_features(coords([(1500,500),(2000,500)]),[0,0],[water],'bridge')[0]==[0,0]

def test_road_tunnel_choice_and_preserve_existing_structures():
    road=feature(1,[[(500,0),(500,1000)]],'transportation')
    assert ob.apply_features(coords([(0,500),(1000,500)]),[0,0],[road],'tunnel')[0]==[1,1]
    assert ob.apply_features(coords([(0,500),(1000,500)]),[2,1],[road],'tunnel')[0]==[2,1]
    road['properties']['brunnel']='tunnel'
    assert ob.apply_features(coords([(0,500),(1000,500)]),[0,0],[road],'bridge')[0]==[0,0]

def test_collinear_road_overlap_and_waterway_detected():
    road=feature(1,[[(300,500),(700,500)]],'transportation')
    assert ob.apply_features(coords([(0,500),(1000,500)]),[0,0],[road],'bridge')[1]['road_segments']==1
    road['layer']='waterway';road['properties']={'class':'stream'}
    assert ob.apply_features(coords([(0,500),(1000,500)]),[0,0],[road],'bridge')[1]['water_segments']==1

def test_off_does_not_require_map_and_forced_mode_rejected():
    assert ob.avoid([[0,0],[1,1]],[0,0],{})==([0,0],None)
    with pytest.raises(ValueError,match='强制结构'):ob.avoid([[0,0],[1,1]],[0,0],{'obstacle_mode':'bridge','structure_mode':'ground'})

def test_invalid_geometry_and_deadline():
    f=feature(2,[[(0,0),(100,0),(100,100)]]);f['extent']=0
    with pytest.raises(ValueError,match='extent'):ob.apply_features(coords([(0,50),(200,50)]),[0,0],[f],'bridge')
    with pytest.raises(ValueError,match='120 秒'):ob.apply_features(coords([(0,50),(200,50)]),[0,0],[],'bridge',deadline=-1)


def test_map_changed_during_obstacle_scan_is_global_failure(tmp_path,monkeypatch):
    path=tmp_path/'osm400.pmtiles';path.write_bytes(b'map')
    monkeypatch.setattr(ob,'game_maps',lambda:[str(path)])
    def decode(*args,**kwargs):
        path.write_bytes(b'changed-map')
        return {'bytesRead':3,'features':[]}
    monkeypatch.setattr(ob,'decode_request',decode)
    with pytest.raises(RuntimeError,match='全部区间'):ob.avoid(coords([(0,50),(200,50)]),[0,0],{'obstacle_mode':'bridge'})


def test_layer_changes_use_bridge_speed_and_survive_binary_patch(monkeypatch):
    import toolkit_autotrack as at
    from test_toolkit_autotrack import fixture_raw
    monkeypatch.setattr(ob,'avoid',lambda coord,levels,request,*,splits:([2]*len(levels),{'changed_nodes':len(levels)*2,'water_segments':1,'road_segments':0}))
    raw=fixture_raw()
    prepared=at.prepare(raw,{'preset':'vandry-dessane','bridge_variant':2,'variant':6,'obstacle_mode':'bridge'})
    assert all(v==2 for v in prepared[0]['variants'])
    patched=at.patch(raw,prepared)
    old=set(at.layout(raw)[0]);new=at.layout(patched)[3]
    assert all(n.level_code==2 and n.variant==2 for ident,n in new.items() if ident not in old)


@pytest.mark.parametrize('mode,target,field', [('bridge',2,'bridge_m'),('tunnel',1,'tunnel_m')])
@pytest.mark.parametrize('reverse',[False,True])
def test_long_edge_localizes_crossings_and_preserves_all_surface_clearance(tmp_path,monkeypatch,mode,target,field,reverse):
    import toolkit_autotrack as at
    from toolkit_player_obstacles import halves
    from test_toolkit_autotrack import fixture_raw
    path=tmp_path/'osm400.pmtiles'
    path.write_bytes(b'map')
    road=feature(1,[[(700,0),(700,1000)]],'transportation')
    lake=feature(2,[[(2150,0),(2800,0),(2800,1000),(2150,1000)]])
    features=[lake,road]
    monkeypatch.setattr(ob,'decode_request',lambda *a,**kw:dict(features=features,bytesRead=3))
    line=coords([(100,500),(3510,500)])
    if reverse:line.reverse()
    req=dict(geojson=dict(type='LineString',coordinates=line),map_path=str(path),
             obstacle_mode=mode,variant=6,bridge_variant=2,tunnel_variant=2)
    raw=fixture_raw()
    plan=at.prepare(raw,req)
    preview=plan[0]
    assert 300<preview[field]<650 and preview['length_m']>1300
    assert preview['levels']==[0,0,target,target,0,0,target,target,0,0]
    assert preview['variants']==[2 if x else 6 for x in preview['levels']]
    pts=[ar.tile_point(p) for p in preview['coordinates']]
    assert pts[0]==pytest.approx(ar.tile_point(line[0]))
    assert pts[-1]==pytest.approx(ar.tile_point(line[-1]))
    scale=40075016.686/ar.N*math.cos(math.radians(line[0][1]))
    obstacles=[ob.obstacle(f,scale) for f in features]
    report=preview['obstacle_avoidance']
    assert report['inserted_nodes']==16 and report['changed_nodes']==8
    single=at.prepare(raw,dict(req,track_count=1,track_direction='reverse'))
    assert single[0]['levels']==preview['levels'] and single[0][field]==preview[field]
    assert single[0]['obstacle_avoidance']['inserted_nodes']==8
    assert single[0]['obstacle_avoidance']['changed_nodes']==4
    assert len(at.layout(at.patch(raw,single))[0])==len(at.layout(raw)[0])+10
    assert {item['segment'] for item in report['segments']}=={2,6}
    for i,(a,b) in enumerate(zip(pts,pts[1:])):
        for p,q,level in halves(a,b,*preview['levels'][i:i+2]):
            if level==0:assert not any(ob.touches(p,q,o) for o in obstacles)
    patched=at.patch(raw,plan)
    assert len(at.layout(patched)[0])==len(at.layout(raw)[0])+preview['nodes']
    monkeypatch.setattr(at,'MAX_POINTS',9)
    with pytest.raises(ValueError,match='双轨节点'):
        at.prepare(raw,req)


def test_contact_at_shared_vertex_does_not_raise_adjacent_long_tracks():
    line=coords([(0,500),(1800,500),(3600,500)])
    road=feature(1,[[(1800,0),(1800,1000)]],'transportation')
    splits=[]
    levels,report=ob.apply_features(line,[0,0,0],[road],'bridge',splits=splits)
    assert levels==[0,0,2,2,2,0,0]
    assert report['road_segments']==2 and report['changed_nodes']==6
    assert len(splits)==4 and splits[0][1]>.8 and splits[-1][1]<.2


def test_existing_bridge_kept_and_clear_approaches_return_to_ground():
    line=coords([(0,500),(1550,500),(1650,500),(3800,500)])
    splits=[]
    levels,report=ob.apply_features(line,[0,2,2,0],[],'tunnel',splits=splits)
    assert levels==[0,0,2,2,0,0] and [i for i,_ in splits]==[0,2]
    assert not report['segments'] and not report['changed_nodes']
    splits=[]
    assert ob.apply_features(line,[0]*4,[],'bridge',splits=splits)[0]==[0]*4
    assert not splits
