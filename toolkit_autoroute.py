"""Bounded local railway routing; no network, straight-line fallback or save writes.

The game map is cartographic, not an authoritative topological/engineering graph.
Only coincident vertices and very close compatible endpoints are joined; crossings
are never intersected to manufacture junctions. A route still needs game review.
"""
from __future__ import annotations

import heapq
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time
from collections import defaultdict
from contextvars import ContextVar
from pathlib import Path

ROOT=Path(__file__).resolve().parent
N=16384*4096
RAIL_TYPES={'rail','light_rail','subway','tram','narrow_gauge','monorail','funicular'}
SEARCH_PADDINGS=(3000,8000,16000,32000)
MAX_SEARCH_TILES=4096
MAX_SEARCH_FEATURES=100000
MAX_SEARCH_BYTES=256*1024*1024
MAX_SEARCH_JSON=30_000_000
SEARCH_SECONDS=120
MAX_NETWORK_TILES=16384
NETWORK_SEARCH_SECONDS=240


def steam_roots():
    roots=[]
    if os.name=='nt':
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER,r'Software\Valve\Steam') as key:
                roots.append(Path(winreg.QueryValueEx(key,'SteamPath')[0]))
        except OSError:
            pass
        roots += [Path(os.environ.get('ProgramFiles(x86)','C:/Program Files (x86)'))/'Steam']
        roots += [Path(f'{d}:/SteamLibrary') for d in 'CDEFGHIJKLMNOPQRSTUVWXYZ']
    else:
        roots += [Path.home()/'.steam/steam',Path.home()/'.local/share/Steam',Path.home()/'Library/Application Support/Steam']
    for root in list(roots):
        library=root/'steamapps/libraryfolders.vdf'
        if library.is_file():
            roots += [Path(p.replace('\\\\','\\')) for p in re.findall(r'"path"\s+"([^"]+)"',library.read_text('utf-8',errors='replace'))]
    return list(dict.fromkeys(roots))


def game_maps():
    found=[]
    for root in steam_roots():
        path=root/'steamapps/common/NIMBY Rails/resources/maps/osm400.pmtiles'
        if path.is_file() and str(path.resolve()) not in found:found.append(str(path.resolve()))
    return found


def node_runtime():
    # Optional private runtime may be supplied by portable distributors.
    for p in (Path(sys.executable).parent.parent/'node.exe',ROOT/'runtime/node.exe',ROOT/'runtime/node',Path(os.environ.get('ProgramFiles','C:/Program Files'))/'nodejs/node.exe'):
        if p.is_file():return str(p)
    return shutil.which('node')


def tile_point(point):
    lon,lat=map(float,point)
    if not math.isfinite(lon+lat) or not -180<lon<180 or not -80<lat<80:raise ValueError('站点坐标超出可用地图范围（纬度 ±80°）')
    return ((lon+180)/360*N,(1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*N)


def lonlat(p):
    return [p[0]/N*360-180,math.degrees(math.atan(math.sinh(math.pi*(1-2*p[1]/N))))]


def bounds_for(a,b,padding_m):
    scale=40075016.686/N*math.cos(math.radians((a[1]+b[1])/2))
    p,q=tile_point(a),tile_point(b)
    distance=math.dist(p,q)*scale
    if abs(a[0]-b[0])>180:raise ValueError('不支持跨日期线，请选择不跨日期线的区间')
    if distance<100:raise ValueError('两站直线距离须至少 0.1 公里')
    pad=padding_m/scale
    return [max(0,int((min(p[0],q[0])-pad)//4096)),max(0,int((min(p[1],q[1])-pad)//4096)),
            min(16383,int((max(p[0],q[0])+pad)//4096)),min(16383,int((max(p[1],q[1])+pad)//4096))]


def decode(path,bounds,*,timeout=90):
    return decode_request({'path':str(path),'bounds':bounds},timeout=timeout)


def decode_request(request,*,timeout=90):
    runtime=node_runtime()
    if not runtime:raise ValueError('自动读取底图需要 Node.js 22 或更新版。安装后重开工具箱；本地 GeoJSON 路线仍可使用。')
    # Fixed bundled program, no shell, no user-supplied executable or script.
    options={'creationflags':subprocess.CREATE_NO_WINDOW} if os.name=='nt' else {}
    try:
        proc=subprocess.run([runtime,'--max-old-space-size=512',str(ROOT/'third_party/autotrack/tiles.mjs')],
            input=json.dumps(request),capture_output=True,text=True,encoding='utf-8',timeout=timeout,**options)
    except subprocess.TimeoutExpired as exc:raise ValueError('底图读取超时，请增加中间站分段生成') from exc
    if proc.returncode:raise ValueError('底图解码失败：'+proc.stderr[-1600:])
    if len(proc.stdout)>30_000_000:raise ValueError('底图结果过大，请分段')
    return json.loads(proc.stdout)


def network_route(path,endpoints,rail_type='auto',progress=None,via_sides=()):
    """Explore railway-bearing tile borders, then verify the actual track graph.

    Coarse tile adjacency is only a read hint: neither geometric crossings nor
    missing map links are joined. Work is bounded by actual inspected tiles.
    """
    if rail_type!='auto' and rail_type not in RAIL_TYPES:raise ValueError('未知铁路线路类型')
    before=path.stat();signature=(before.st_size,before.st_mtime_ns)
    anchors=[tuple(int(v//4096) for v in tile_point(p)) for p in endpoints]
    seeds=set()
    for point in endpoints:
        p=tile_point(point);scale=40075016.686/N*math.cos(math.radians(point[1]))
        # Include the whole 500 m endpoint snap neighbourhood and seam halo.
        radius=500/scale+2
        for x in range(max(0,int((p[0]-radius)//4096)),min(16383,int((p[0]+radius)//4096))+1):
            for y in range(max(0,int((p[1]-radius)//4096)),min(16383,int((p[1]+radius)//4096))+1):seeds.add((x,y))
    frontier=sorted(seeds);visited=set();features=[];tiles=0;bytes_read=0;json_size=0;batches=0
    deadline=time.monotonic()+NETWORK_SEARCH_SECONDS
    def check_inputs():
        current=path.stat()
        if signature!=(current.st_size,current.st_mtime_ns):raise ValueError('游戏底图在读取期间改变，请重试')
        if time.monotonic()>=deadline:raise ValueError('沿铁路分块寻路超过 240 秒；尚不能判断铁路是否连通，请增加途经站分段生成')
    last=None;next_graph_at=256;graph_attempts=0
    while frontier:
        check_inputs()
        remaining=MAX_NETWORK_TILES-len(visited)
        if remaining<=0:raise ValueError('沿铁路搜索已达到实际地图块处理上限；尚不能判断铁路是否连通，请增加途经站分段生成')
        if progress:progress(len(visited),MAX_NETWORK_TILES,f'沿铁路分块寻路：已检查 {len(visited)} 个地图块，待探索 {len(frontier)} 处；此为处理量，不是完成百分比…')
        decoded=decode_request({'path':str(path),'follow':True,'tiles':frontier,'visited':sorted(visited),
                                'anchors':anchors,'railType':rail_type,'limit':min(256,remaining)},
                               timeout=max(0.001,min(90,deadline-time.monotonic())))
        check_inputs()
        inspected={tuple(p) for p in decoded['inspected']}
        if not inspected or inspected & visited:raise ValueError('底图分块读取未推进或重复，请重试')
        visited.update(inspected);frontier=decoded['frontier']
        bytes_read+=decoded['bytesRead'];json_size+=len(json.dumps(decoded,ensure_ascii=False))
        if bytes_read>MAX_SEARCH_BYTES or json_size>MAX_SEARCH_JSON or len(features)+len(decoded['features'])>MAX_SEARCH_FEATURES:
            raise ValueError('累计底图数据过大，请增加中间站分段生成；尚不能判断铁路是否连通')
        features.extend(decoded['features']);tiles+=decoded['tiles'];batches+=1
        # Both endpoint neighbourhoods must have been read before trying snap.
        if not seeds<=visited:continue
        # Check frequently near the endpoints, then back off rebuilds as the
        # search grows. Always check the last batch, even below the threshold.
        if frontier and len(visited)<next_graph_at and len(visited)<MAX_NETWORK_TILES:continue
        graph_attempts+=1
        next_graph_at=len(visited)+max(256,len(visited)//2)
        try:
            data,info=choose_route(features,*endpoints,rail_type,visited,via_sides)
            check_inputs()
            info.update(map_path=str(path),map_size=before.st_size,map_mtime_ns=before.st_mtime_ns,
                        tiles=tiles,bytes_read=bytes_read,searched_tiles=len(visited),decode_batches=batches,
                        graph_attempts=graph_attempts,
                        search_method='railway-frontier')
            return data,info
        except ValueError as exc:
            if '没有连续铁路路径' not in str(exc):raise
            last=exc
    raise ValueError('已沿可见铁路探索，仍未找到连续铁路路径；底图可能缺少连接或站点贴合了不同支线，不会画直线补连') from last


def clip(a,b,box):
    lo,hi=0.,1.
    for value,delta,mn,mx in ((a[0],b[0]-a[0],box[0],box[2]),(a[1],b[1]-a[1],box[1],box[3])):
        if abs(delta)<1e-12:
            if not mn<=value<=mx:return None
        else:
            t,u=sorted(((mn-value)/delta,(mx-value)/delta));lo=max(lo,t);hi=min(hi,u)
            if lo>=hi:return None
    return tuple(a[i]+(b[i]-a[i])*lo for i in (0,1)),tuple(a[i]+(b[i]-a[i])*hi for i in (0,1))


def projection(p,a,b):
    dx,dy=b[0]-a[0],b[1]-a[1]
    t=max(0,min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy)))
    return t,(a[0]+dx*t,a[1]+dy*t)


def stitch_tile_seams(nodes,edges,seams):
    """Correct quantisation seams, not real-world railway gaps.

    Require opposing adjacent tile sides, identical type/layer/structure,
    near-collinear tangents and a unique, reciprocal continuation. For shallow
    border crossings, <=8 units along the border are allowed ONLY when lateral
    error against BOTH tangents is <=1 unit and heading differs by <=3 degrees.
    Normal feature endpoints retain the stricter 2-unit rule.
    """
    groups=defaultdict(list);matches=defaultdict(set)
    for node,axis,border,side,tile,tangent in seams:
        p=nodes[node][0];cell=math.floor(p[1-axis]/8)
        for offset in (-1,0,1):
            for other,other_side,other_tile,other_tangent in groups[(axis,border,cell+offset)]:
                if node==other or side==other_side or abs(tile[0]-other_tile[0])+abs(tile[1]-other_tile[1])!=1:continue
                q=nodes[other][0]
                distance=math.dist(p,q)
                if nodes[node][1]!=nodes[other][1] or distance>8:continue
                dot=sum(a*b for a,b in zip(tangent,other_tangent))
                if dot>-math.cos(math.radians(15)):continue
                if distance>3:
                    delta=(q[0]-p[0],q[1]-p[1])
                    lateral=max(abs(delta[0]*t[1]-delta[1]*t[0]) for t in (tangent,other_tangent))
                    if lateral>1 or dot>-math.cos(math.radians(3)):continue
                matches[node].add(other);matches[other].add(node)
        groups[(axis,border,cell)].append((node,side,tile,tangent))
    parent={};joined=0
    def root(n):
        while n in parent:n=parent[n]
        return n
    for node,others in sorted(matches.items()):
        if len(others)!=1:continue
        other=next(iter(others))
        if matches[other]!={node}:continue
        a,b=root(node),root(other)
        if a!=b:parent[max(a,b)]=min(a,b);joined+=1
    return [(root(a),root(b),props) for a,b,props in edges if root(a)!=root(b)],joined


def compact_alignment(coords,structures,scale):
    """Drop numerically collinear points (<=0.01 mm); keep structures.

    No curve straightening to meet a point quota: every removal must satisfy
    the same small geometric tolerance and 1500 m maximum edge independently.
    """
    protected={tuple(p) for f in structures for p in f['geometry']['coordinates']}
    # Exact collinearity avoids accumulating lateral drift along curved track.
    points=[tile_point(p) for p in coords];keep=[]
    for i,p in enumerate(points):
        while len(keep)>=2 and tuple(coords[keep[-1]]) not in protected:
            a,b=points[keep[-2]],points[keep[-1]]
            if math.dist(a,p)*scale>1500 or math.dist(a,p)<1e-9:break
            t,q=projection(b,a,p)
            if not 0<t<1 or math.dist(q,b)*scale>1e-5:break
            keep.pop()
        keep.append(i)
    return [coords[i] for i in keep]


def stitch_high_bridges(nodes, edges):
    """Join both ends of an isolated layer-2 bridge or leave it untouched.

    The map's stacking order can skip a layer at a bridge abutment. This is
    distinct from connecting two rails at a crossing. Require a simple span,
    two exact, unique pairs of open ends and nearly straight continuations.
    Keep the original bridge properties for level selection by the writer.
    """
    if not any(props.get('layer') == 2 and props.get('brunnel') in ('bridge', 'viaduct')
               for _, _, props in edges):
        return edges, 0
    incident = defaultdict(list)
    positions = defaultdict(list)
    for a, b, props in edges:
        incident[a].append((b, props))
        incident[b].append((a, props))
    for i in incident:
        positions[nodes[i][0]].append(i)

    def approach(i, family):
        p, _, terminal = nodes[i]
        if not terminal or len(positions[p]) != 2:
            return None
        j = next(k for k in positions[p] if k != i)
        if nodes[j][1] != (family, 0, '') or not nodes[j][2] or len(incident[j]) != 1:
            return None
        other, props = incident[j][0]
        if props.get('brunnel') or props.get('layer') or props.get('subclass') != family:
            return None
        a, b = nodes[incident[i][0][0]][0], nodes[other][0]
        norm = math.dist(p, a) * math.dist(p, b)
        if norm <= 1e-9 or sum((a[k]-p[k])*(b[k]-p[k]) for k in (0,1)) > -math.cos(math.radians(5))*norm:
            return None
        return j

    visited = set()
    joins = {}
    for i in incident:
        family, layer, kind = signature = nodes[i][1]
        if i in visited or layer != 2 or kind not in ('bridge', 'viaduct') or len(incident[i]) != 1:
            continue
        # Walk the entire bridge. A branch, layer change, or incomplete
        # span must not leave even one end attached to a ground approach.
        previous, current = None, i
        while current not in visited:
            visited.add(current)
            onward = [(j, p) for j, p in incident[current] if j != previous]
            if not onward:
                left, right = approach(i, family), approach(current, family)
                if left is not None and right is not None and left != right:
                    joins[i], joins[current] = left, right
                break
            if len(onward) != 1:
                break
            j, props = onward[0]
            if (nodes[j][1] != signature or props.get('layer') != layer
                    or props.get('brunnel') != kind or props.get('subclass') != family):
                break
            previous, current = current, j
    if not joins:
        return edges, 0
    return [(joins.get(a,a), joins.get(b,b), props) for a,b,props in edges], len(joins)


def stitch_structure_tips(nodes,edges):
    """Join an explicit bridge/tunnel end to an exact ground turnaround vertex.

    Cartographic lines may fold two parallel approaches into one polyline at
    a bridge head, so the shared vertex is not a feature endpoint. Require a
    unique compatible ground vertex and ALL incident directions to oppose the
    structure by <=15 degrees. A through line/crossing necessarily fails this
    test. Never project onto an edge or stretch a gap to invent a junction.
    """
    adjacent=defaultdict(set);ground=defaultdict(list)
    for a,b,_ in edges:adjacent[a].add(b);adjacent[b].add(a)
    for i in adjacent:
        if not nodes[i][1][2]:ground[nodes[i][0]].append(i)
    parent={};joined=0;threshold=-math.cos(math.radians(15))
    def directions(i):
        p=nodes[i][0];result=[]
        for j in adjacent[i]:
            q=nodes[j][0];length=math.dist(p,q)
            if length<=1e-6:return []
            result.append(((q[0]-p[0])/length,(q[1]-p[1])/length))
        return result
    for i in adjacent:
        p,sig,terminal=nodes[i]
        if not sig[2] or not terminal:continue
        choices=[j for j in ground[p] if nodes[j][1][0]==sig[0]
                 and abs(float(nodes[j][1][1])-float(sig[1]))<=1]
        if len(choices)!=1:continue
        j=choices[0];left,right=directions(i),directions(j)
        if left and right and all(a[0]*b[0]+a[1]*b[1]<=threshold for a in left for b in right):
            parent[i]=j;joined+=1
    return [(parent.get(a,a),parent.get(b,b),p) for a,b,p in edges
            if parent.get(a,a)!=parent.get(b,b)],joined


def station_approach(nodes,adj,order,props,i,target,scale):
    """Follow a real switch straight ahead instead of reversing into a yard.

    Search only short ground approaches towards the same station. Every step
    must already exist in the routed graph, including the final projection.
    """
    def ground(p):
        return (p.get('subclass')==props[-1].get('subclass') and not p.get('brunnel')
                and not p.get('layer') and p.get('service') in (None,'','siding'))
    pivot=order[i+1]
    origin=nodes[pivot][0]
    if (len(adj[pivot])<3 or math.dist(origin,target)*scale>1500
            or math.dist(nodes[order[-1]][0],target)*scale>30
            or len(props)-i>128 or not all(ground(p) for p in props[i:])):
        return None
    def aligned(a,b,c):
        dot=sum((b[k]-a[k])*(c[k]-b[k]) for k in (0,1))
        return dot>0 and dot>=0.90*math.dist(a,b)*math.dist(b,c)
    u,v=nodes[order[-2]][0],nodes[order[-1]][0]
    def parallel(b,c):
        dot=sum((v[k]-u[k])*(c[k]-b[k]) for k in (0,1))
        return abs(dot)>=0.94*math.dist(u,v)*math.dist(b,c) and math.dist(u,v)>1e-6

    # The route may already pass the stop on its way to the switch. Prefer
    # cutting this same connected track back to the stop over taking a branch.
    passed=[]
    walked=0
    for j in range(i,max(-1,i-33),-1):
        b,c=nodes[order[j]][0],nodes[order[j+1]][0]
        length=math.dist(b,c)
        if not ground(props[j]) or walked*scale>1500 or length<1e-6:break
        t,q=projection(target,b,c)
        gap=math.dist(q,target)*scale
        if (gap<=30 and t*length*scale>=0.05 and (walked+(1-t)*length)*scale<=1500
                and math.dist(q,nodes[order[0]][0])*scale>=100 and parallel(b,c)):
            passed.append((gap,j,q))
        walked+=length
        if j and not aligned(nodes[order[j-1]][0],b,c):break
    if passed:
        passed.sort()
        if len(passed)>1 and passed[1][0]-passed[0][0]<0.5:return None
        gap,j,q=passed[0]
        return gap,order[:j+1],props[:j+1],q
    blocked=set(order)
    stack=[(order[i],pivot,[],[],0)]
    candidates=[]
    for _ in range(256):
        if not stack:break
        prev,node,path,links,length=stack.pop()
        a,b=nodes[prev][0],nodes[node][0]
        for other,distance,edge in adj[node]:
            c=nodes[other][0]
            if other in blocked or other in path or not ground(edge) or not aligned(a,b,c):
                continue
            t,q=projection(target,b,c)
            gap=math.dist(q,target)*scale
            if gap<=30 and t>0 and distance*t*scale>=0.05 and (length+t*distance)*scale<=1500:
                if parallel(b,c):
                    candidates.append((gap,length+t*distance,path,links+[edge],q))
            if (t>=1 and len(path)<32 and (length+distance)*scale<1500
                    and math.dist(c,target)<math.dist(b,target)):
                stack.append((node,other,path+[other],links+[edge],length+distance))
    if stack or not candidates:return None
    candidates.sort(key=lambda x:x[:2])
    if len(candidates)>1 and candidates[1][0]-candidates[0][0]<0.5:
        return None
    gap,_,path,links,q=candidates[0]
    return gap,order[:i+2]+path,props[:i+1]+links,q


class EndpointProblem(ValueError):
    def __init__(self, message, locations=()):
        super().__init__(message)
        self.locations = list(locations)


class IsolatedEndpoint(EndpointProblem):
    """No eligible track on one side can reach an unread tile."""


class AmbiguousSpur(EndpointProblem):
    """A choice of parallel mains must not trigger a rail-family fallback."""


def touches_unread(point, coverage):
    # Allow for the widest seam correction, including diagonal tile corners.
    x,y=point
    for i in range(int((x-8)//4096),int((x+8)//4096)+1):
        for j in range(int((y-8)//4096),int((y+8)//4096)+1):
            if isinstance(coverage,set):
                if (i,j) not in coverage:return True
            elif not (coverage[0]<=i<=coverage[2] and coverage[1]<=j<=coverage[3]):
                return True
    return False


def through_track(nodes,edges,options,choice,scale):
    """A replacement siding may end in a buffer stop past the platform.

    Prefer a parallel main track only if it shares a real, nearby turnout
    with that siding. Never search other lines just because they run nearby.
    """
    _,idx,_,q=choice
    u,v,props=edges[idx]
    if props.get('service')!='siding' or props.get('brunnel') or props.get('layer'):return choice
    def vector(i,j):
        p,r=nodes[i][0],nodes[j][0]
        return tuple((r[d]-p[d])/math.dist(p,r) for d in (0,1))
    axis=vector(u,v)
    mains=[]
    for alt in options:
        a,b,other=edges[alt[1]]
        if other.get('service') or other.get('brunnel') or other.get('layer') or other['subclass']!=props['subclass']:continue
        if not 0<alt[2]<1 or abs(sum(x*y for x,y in zip(axis,vector(a,b))))<0.98:continue
        if math.dist(q,alt[3])*scale>150:continue
        mains.append(alt)
    if not mains:return choice
    # Only traverse local, ground-level edges. Check distance along both
    # branches to the same switch, not just component membership.
    links=defaultdict(list)
    for a,b,p in edges:
        if p['subclass']!=props['subclass'] or p.get('layer') or p.get('brunnel') or p.get('service') not in (None,'','siding'):continue
        if min(math.dist(q,nodes[i][0]) for i in (a,b))*scale>1500:continue
        length=math.dist(nodes[a][0],nodes[b][0])*scale
        links[a].append((b,length,bool(p.get('service'))))
        links[b].append((a,length,bool(p.get('service'))))
    def reach(candidate,siding):
        a,b,_=edges[candidate[1]]
        queue=[(math.dist(nodes[i][0],candidate[3])*scale,i) for i in (a,b)]
        heapq.heapify(queue)
        reached=set()
        while queue:
            length,node=heapq.heappop(queue)
            if length>1500:break
            if node in reached:continue
            reached.add(node)
            for nxt,d,side in links[node]:
                if side==siding and nxt not in reached:heapq.heappush(queue,(length+d,nxt))
        return reached
    switches={i for i in reach(choice,True) if sum(not side for _,_,side in links[i])>=2}
    if not switches:return choice
    match=None
    for m in mains:
        if not switches.intersection(reach(m,False)):continue
        if match is not None:return choice
        match=m
    return match or choice


def station_projections(nodes,edges,points,scale,coverage,via_sides):
    """Try nearby parallel platforms only when the nearest track is isolated.

    Keep snaps separate from topology. No edges are added between tracks.
    A track reaching unread tiles may be part of a longer detour.
    """
    nearby=[[],[]]
    nearest=[None,None]
    parent=list(range(len(nodes)))
    def root(i):
        while parent[i]!=i:
            parent[i]=parent[parent[i]]
            i=parent[i]
        return i
    for idx,(u,v,_) in enumerate(edges):
        if coverage is not None:
            parent[root(u)]=root(v)
        for side,p in enumerate(points):
            t,q=projection(p,nodes[u][0],nodes[v][0])
            choice=(math.dist(p,q)*scale,idx,t,q)
            if nearest[side] is None or choice<nearest[side]:nearest[side]=choice
            if coverage is not None and choice[0]<=150:nearby[side].append(choice)
    def component(choice):return root(edges[choice[1]][0])
    if coverage is None or max(c[0] for c in nearest)>500:
        return nearest,{}
    def select(chosen):
        # An intermediate stop needs a usable approach from both directions.
        # Only leave a connected siding at a via, never at a requested terminus.
        for side in via_sides:
            if chosen[side][0]<=60:
                chosen[side]=through_track(nodes,edges,nearby[side],chosen[side],scale)
        changes = {}
        for side,c in enumerate(nearest):
            if c == chosen[side]:
                continue
            change = dict(old_snap_m=round(c[0],1), reason='parallel')
            if edges[c[1]][2].get('service') == 'spur':
                change.update(reason='isolated_spur', old_coord=lonlat(c[3]),
                              shift_m=round(math.dist(c[3],chosen[side][3])*scale,1))
            changes[side] = change
        return chosen,changes
    if component(nearest[0])==component(nearest[1]):
        return select(nearest.copy())
    relevant={component(c) for options in nearby+[nearest] for c in options}
    open_tracks=set()
    bounds={k:[math.inf,math.inf,-math.inf,-math.inf] for k in relevant}
    for i,(point,_,_) in enumerate(nodes):
        k=root(i)
        if k not in relevant or k in open_tracks:continue
        if touches_unread(point,coverage):open_tracks.add(k)
        box=bounds[k]
        for d in (0,1):
            box[d]=min(box[d],point[d])
            box[d+2]=max(box[d+2],point[d])
    def heading(choice, *, allow_spur=False):
        a,b,props=edges[choice[1]]
        service=props.get('service')
        if props.get('brunnel') or props.get('layer') or (
                service not in (None,'','yard','siding') and not (allow_spur and service=='spur')):
            return None
        p,q=nodes[a][0],nodes[b][0]
        length=math.dist(p,q)
        return tuple((q[d]-p[d])/length for d in (0,1))
    def candidates(side):
        original=nearest[side]
        key=component(original)
        options={key:original}
        source=edges[original[1]][2]
        spur=source.get('service')=='spur'
        axis=heading(original,allow_spur=True)
        # Use the station latitude for a spur on both legs. Leg-average
        # scales can put the same pair just above/below a threshold.
        local_scale=40075016.686/N*math.cos(math.radians(lonlat(points[side])[1])) if spur else scale
        if key in open_tracks or not axis or math.dist(bounds[key][:2],bounds[key][2:])*local_scale>5000:return options
        # A spur can also be an intentional industrial destination. Only
        # move off a short, completely explored spur to ONE parallel main.
        # A candidate on a clamped track tip cannot demonstrate continuity.
        if spur and not 0<original[2]<1:return options
        spur_matches=[]
        for c in nearby[side]:
            k=component(c)
            if k==key:continue
            # A yard can span a whole block. Use the wider radius only
            # between an explicitly marked siding and a parallel main.
            yard=source.get('service') in ('siding','yard')
            main=not edges[c[1]][2].get('service')
            if spur and (not main or not 0<c[2]<1):continue
            wide=yard and main and 0<c[2]<1
            if spur:
                if c[0]*local_scale/scale>60:continue
            elif c[0]>(80 if wide else 30) or c[0]>original[0]+(35 if wide else 25):continue
            if edges[c[1]][2]['subclass']!=source['subclass']:continue
            other=heading(c)
            if not other or abs(sum(a*b for a,b in zip(axis,other)))<(0.99 if spur else 0.96):continue
            # A longitudinal gap at the end of an alignment is not a
            # parallel track. Reject projections clamped beyond a rail tip.
            delta=[(c[3][d]-original[3][d])*local_scale for d in (0,1)]
            separation=math.hypot(*delta)
            limit=35 if spur else 60 if wide else 30
            if not 1<=separation<=limit or abs(sum(a*b for a,b in zip(axis,delta)))>min(3,separation*.3):continue
            if spur:spur_matches.append(c)
            if k not in options or c<options[k]:options[k]=c
        if len(spur_matches)>1:
            location=dict(endpoint=side,coord=lonlat(original[3]),snap_m=round(original[0],1),
                          service='spur',tips=[],ambiguous=True)
            raise AmbiguousSpur('孤立支线旁有多条平行正线，请用正线上的准确坐标指定接轨位置。',[location])
        return options
    left,right=map(candidates,(0,1))
    common=sorted((left[k][0]+right[k][0],k) for k in left.keys() & right.keys())
    if common:
        if len(common)>1 and common[1][0]-common[0][0]<0.5:
            raise ValueError('附近有多组距离相近的平行股道，请用准确坐标指定接轨位置')
        k=common[0][1]
        return select([left[k],right[k]])
    closed=[i for i,options in enumerate((left,right)) if not open_tracks.intersection(options)]
    if closed:
        # Only mark genuine degree-one tips in the closed component. Never
        # label a tile boundary or a geometric crossing as a missing link.
        degree=defaultdict(int)
        for a,b,_ in edges:
            degree[a]+=1
            degree[b]+=1
        locations=[]
        for i in closed:
            c=nearest[i]
            tips=sorted((math.dist(c[3],nodes[j][0])*scale,j) for j,d in degree.items()
                        if d==1 and root(j)==component(c))
            locations.append(dict(endpoint=i,coord=lonlat(c[3]),snap_m=round(c[0],1),
                                  service=edges[c[1]][2].get('service'),
                                  tips=[lonlat(nodes[j][0]) for dist,j in tips[:2] if dist<=1500]))
        if len(closed)==2:
            message='起点和终点吸附在两组互不连通的轨道上。请核对线路类型和两端的正线位置。'
        elif closed[0]==0:
            message='起点吸附的轨道无法通往终点。请核对线路类型，或改用起点附近的正线坐标。'
        else:
            message='终点吸附的轨道无法通往起点。请核对线路类型，或改用终点附近的正线坐标。'
        raise IsolatedEndpoint(message,locations)
    return nearest,{}


class LayerBreak(ValueError):
    def __init__(self, detail):
        self.detail = detail
        x, y = detail['coord']
        super().__init__(f"桥隧层级断点 {x:.8f}, {y:.8f}，方向差 {detail['angle']}°。请核对后分段接续并检查坡度。")


def layer_break(nodes, edges, adj, reached, target):
    """Only suggest an exact, isolated pair bridging the two terminal components."""
    far = {target}
    queue = [target]
    for i in queue:
        for j, *_ in adj[i]:
            if j not in far:
                far.add(j)
                queue.append(j)
    tips = defaultdict(list)
    for a, b, props in edges:
        tips[tuple(nodes[a][0])].append((a, b, props))
        tips[tuple(nodes[b][0])].append((b, a, props))
    matches = []
    for point, pair in tips.items():
        if len(pair) != 2:
            continue
        (a, ap, left), (b, bp, right) = pair
        if b in reached:
            a, ap, left, b, bp, right = b, bp, right, a, ap, left
        if a not in reached or b not in far or not nodes[a][2] or not nodes[b][2]:
            continue
        if left.get('subclass') != right.get('subclass'):
            continue
        if {(p.get('brunnel'), str(p.get('layer'))) for p in (left, right)} != {('bridge','1'),('tunnel','-1')}:
            continue
        u, v = nodes[ap][0], nodes[bp][0]
        norm = math.dist(u, point)*math.dist(point, v)
        if not norm:
            continue
        cos = sum((point[k]-u[k])*(v[k]-point[k]) for k in (0, 1))/norm
        angle = math.degrees(math.acos(max(-1, min(cos, 1))))
        if angle <= 15:
            matches.append((a, b, left, dict(coord=list(lonlat(point)), angle=round(angle, 2),
                            layers=[left['layer'], right['layer']])))
    return matches[0] if len(matches) == 1 else None


def route_graph(features,start,end,rail_type='auto',coverage=None,via_sides=()):
    if rail_type!='auto' and rail_type not in RAIL_TYPES:raise ValueError('未知铁路线路类型')
    nodes=[];buckets=defaultdict(list);edges=[];seen=set();seams=[]
    # Endpoint snapping <= 2 z14 tile units, under 1.2 m even at equator.
    def vertex(p,props,terminal):
        layer=props.get('layer') or 0
        signature=(props.get('subclass'),layer,props.get('brunnel') or '')
        cell=(math.floor(p[0]/2),math.floor(p[1]/2))
        for dx in (-1,0,1):
            for dy in (-1,0,1):
                for i in buckets[(cell[0]+dx,cell[1]+dy)]:
                    q,sig,term=nodes[i]
                    # Different structures may meet only at feature ends, same rail family.
                    compatible=sig==signature or (term and terminal and sig[0]==signature[0] and bool(sig[2])!=bool(signature[2]) and abs(float(sig[1])-float(signature[1]))<=1)
                    if compatible and math.dist(p,q)<=(2 if term and terminal else 1e-6):return i
        i=len(nodes);nodes.append((p,signature,terminal));buckets[cell].append(i);return i
    for feature in features:
        props=feature.get('properties',{})
        if props.get('subclass') not in RAIL_TYPES or (rail_type!='auto' and props.get('subclass')!=rail_type):continue
        if props.get('brunnel') not in (None,'','bridge','viaduct','movable','tunnel'):continue
        extent=feature['extent'];x,y=feature['x'],feature['y']
        if not isinstance(extent,(int,float)) or extent<=0:raise ValueError('底图 extent 无效')
        box=(x*4096,y*4096,(x+1)*4096,(y+1)*4096)
        for part in feature['geometry']['coordinates']:
            points=[((x+p['x']/extent)*4096,(y+p['y']/extent)*4096) for p in part]
            for j,(a,b) in enumerate(zip(points,points[1:])):
                pair=clip(a,b,box)
                if pair is None or math.dist(*pair)<1e-6:continue
                p,q=pair
                u=vertex(p,props,j==0 or math.dist(p,a)>1e-6)
                v=vertex(q,props,j==len(points)-2 or math.dist(q,b)>1e-6)
                for node,tip,inside in ((u,p,q),(v,q,p)):
                    length=math.dist(tip,inside)
                    tangent=tuple((inside[k]-tip[k])/length for k in (0,1))
                    for axis in (0,1):
                        for side,border in ((1,box[axis]),(-1,box[axis+2])):
                            if abs(tip[axis]-border)<1e-6:seams.append((node,axis,int(border//4096),side,(x,y),tangent))
                key=(min(u,v),max(u,v),props.get('brunnel') or '')
                if u!=v and key not in seen:
                    edges.append((u,v,props));seen.add(key)
    if not edges:raise ValueError('此范围没有所选类型的铁路底图；不会以直线代替')
    edges,seam_joins=stitch_tile_seams(nodes,edges,seams)
    edges,high_joins=stitch_high_bridges(nodes,edges)
    edges,structure_joins=stitch_structure_tips(nodes,edges)
    scale=40075016.686/N*math.cos(math.radians((start[1]+end[1])/2))
    splits=defaultdict(list);snap=[];terminals=[]
    points=[tile_point(start),tile_point(end)]
    projections,relocated=station_projections(nodes,edges,points,scale,coverage,via_sides)
    for p,(_,idx,t,q) in zip(points,projections):
        # A station/waypoint rounded to decimal degrees may project a fraction
        # of a millimetre beside an existing vertex. Reuse that vertex instead
        # of emitting a tiny extra segment rejected by the blueprint writer.
        u,v,_=edges[idx]
        if math.dist(q,nodes[u][0])*scale<0.05:
            t,q=0,nodes[u][0]
        elif math.dist(q,nodes[v][0])*scale<0.05:
            t,q=1,nodes[v][0]
        distance=math.dist(p,q)
        if distance*scale>500:raise ValueError(f'站点离所选铁路约 {distance*scale:.0f} 米，超过 500 米；请选择对应线路类型或准确坐标')
        node=len(nodes);nodes.append((q,(),True));splits[idx].append((t,node));terminals.append(node);snap.append(round(distance*scale,1))
    adj=defaultdict(list)
    for idx,(u,v,props) in enumerate(edges):
        sequence=sorted([(0,u),(1,v)]+splits[idx])
        for (_,a),(_,b) in zip(sequence,sequence[1:]):
            distance=math.dist(nodes[a][0],nodes[b][0])
            adj[a].append((b,distance,props));adj[b].append((a,distance,props))
    source,target=terminals
    cost={source:0}
    previous={}
    def search(start):
        queue = [(cost[start], start)]
        while queue:
            distance, node = heapq.heappop(queue)
            if node == target:
                break
            if distance != cost[node]:
                continue
            for neighbor, length, edge in adj[node]:
                candidate = distance + length
                if candidate < cost.get(neighbor, float('inf')):
                    cost[neighbor] = candidate
                    previous[neighbor] = (node, edge)
                    heapq.heappush(queue, (candidate, neighbor))
    search(source)
    seam = None
    if target not in cost:
        match = layer_break(nodes, edges, adj, cost, target)
        if not match:
            raise ValueError('两站之间没有连续铁路路径：可能底图断线、类型不一致或路线绕出范围；不会画直线代替')
        a, b, props, seam = match
        if _approved_break.get() != seam:
            raise LayerBreak(seam)
        # Keep both vertices. This edge has zero length and never becomes a track.
        previous[b] = (a, props)
        cost[b] = cost[a]
        search(b)
    order=[target];properties=[]
    while order[-1]!=source:
        before,props=previous[order[-1]];order.append(before);properties.append(props)
    order.reverse();properties.reverse()
    # A terminal on the far side of a paired alignment can make the
    # shortest graph path fold back on itself. Prefer trimming on the same
    # path within 12 m. Otherwise try a connected parallel approach at the
    # switch. Both adjustments require separate acceptance.
    trimmed = []
    approaches = []
    for reverse, endpoint in ((False,end),(True,start)):
        if reverse:
            order.reverse()
            properties.reverse()
        points=[nodes[i][0] for i in order]
        target_pos=tile_point(endpoint)
        for i,(a,b,c) in enumerate(zip(points,points[1:],points[2:])):
            denom=math.dist(a,b)*math.dist(b,c)
            if denom<1e-9:continue
            cosine=sum((b[j]-a[j])*(c[j]-b[j]) for j in (0,1))/denom
            if cosine > -0.985:continue
            choices=[]
            # Preserve the 12 m general trim rule for reversals over 172°.
            # A slightly wider turn needs the ground turnout checks below.
            for j in range(i+1 if cosine<=-0.99 else 0):
                if properties[j].get('subclass')!=properties[-1].get('subclass'):continue
                if points[j]==points[j+1]:continue
                t,q=projection(target_pos,points[j],points[j+1])
                distance=math.dist(q,target_pos)*scale
                if distance>12 or math.dist(q,points[0])*scale<100:continue
                if math.dist(q,points[j])*scale<.05:q=points[j]
                choices.append((distance,j,q))
            if not choices:
                alternative=station_approach(nodes,adj,order,properties,i,target_pos,scale)
                if alternative is None:continue
                gap,path,links,q=alternative
                segment_points=[nodes[k][0] for k in path]+[q]
                new_length=sum(math.dist(x,y) for x,y in zip(segment_points,segment_points[1:]))
                if (cost[target]-new_length)*scale<100:continue
                index=0 if reverse else 1
                approaches.append(dict(endpoint=index,old_snap_m=snap[index],snap_m=round(gap,1),coord=lonlat(q)))
                snap[index]=round(gap,1)
                order=path+[len(nodes)]
                nodes.append((q,(),True))
                properties=links
                cost[target]=new_length
                break
            _,j,q=min(choices)
            new_length=sum(math.dist(x,y) for x,y in zip(points[:j],points[1:j+1]))+math.dist(points[j],q)
            if (cost[target]-new_length)*scale<100:continue
            order=order[:j+1]
            properties=properties[:j+1]
            if q==points[j]:
                properties.pop()
            else:
                order.append(len(nodes));nodes.append((q,(),True))
            cost[target]=new_length
            index=0 if reverse else 1
            snap[index]=round(math.dist(q,target_pos)*scale,1)
            trimmed.append(index)
            break
        if reverse:
            order.reverse()
            properties.reverse()
    # Collapse zero-length virtual splits; retain every structural transition.
    coords=[lonlat(nodes[order[0]][0])];structures=[];classes=set()
    for a,b,props in zip(order,order[1:],properties):
        length=math.dist(nodes[a][0],nodes[b][0])*scale
        if length<1e-5:continue
        p,q=nodes[a][0],nodes[b][0];parts=max(1,math.ceil(length/1500))
        first=coords[-1]
        for i in range(1,parts+1):coords.append(lonlat(tuple(p[k]+(q[k]-p[k])*i/parts for k in (0,1))))
        brunnel=props.get('brunnel');classes.add(props.get('subclass'))
        if brunnel:
            if structures and structures[-1]['properties']['brunnel']==brunnel and structures[-1]['geometry']['coordinates'][-1]==first:
                structures[-1]['geometry']['coordinates'].append(coords[-1])
            else:structures.append({'type':'Feature','properties':{'kind':'structure','brunnel':brunnel},'geometry':{'type':'LineString','coordinates':[first,coords[-1]]}})
    coords=compact_alignment(coords,structures,scale)
    for side,change in relocated.items():
        approaches=[c for c in approaches if c['endpoint']!=side]
        approaches.append(dict(endpoint=side,**change,snap_m=snap[side],
                               coord=coords[0 if side==0 else -1]))
    data={'type':'FeatureCollection','features':[{'type':'Feature','properties':{'kind':'reference_alignment'},'geometry':{'type':'LineString','coordinates':coords}}]+structures}
    return data,{'snap_m':snap,'rail_types':sorted(classes),'route_length_m':round(cost[target]*scale,1),
                'tile_seam_joins':seam_joins,'structure_tip_joins':structure_joins+high_joins,
                **({'layer_break':seam} if seam else {}),
                **({'trimmed_terminals':trimmed} if trimmed else {}),
                **({'approach_adjustments':approaches} if approaches else {})}


def choose_route(features,start,end,rail_type='auto',coverage=None,via_sides=()):
    try:return route_graph(features,start,end,rail_type,coverage,via_sides)
    except ValueError as original:
        if rail_type!='auto' or (not isinstance(original,IsolatedEndpoint) and '没有连续铁路路径' not in str(original)):raise
        # Retrying with an unrelated family would discard the spur entirely,
        # bypassing the proximity, direction and approval checks above.
        if isinstance(original,IsolatedEndpoint) and any(p.get('service')=='spur' for p in original.locations):
            raise
        # A metro and an adjacent regional line may be closer at opposite ends.
        # Retry a common family, never fabricate a link between those networks.
        candidates=[]
        families=sorted({f.get('properties',{}).get('subclass') for f in features} & RAIL_TYPES)
        if len(families)<2:raise original  # The sole-family graph is identical.
        unresolved=original
        for kind in families:
            try:
                data,info=route_graph(features,start,end,kind,coverage,via_sides)
                score=(max(info['snap_m']),sum(info['snap_m']),info['route_length_m'],kind)
                candidates.append((score,data,info))
            except ValueError as exc:
                if '没有连续铁路路径' in str(exc):unresolved=exc
        if not candidates:raise unresolved
        _,data,info=min(candidates,key=lambda c:c[0])
        info['auto_family_fallback']=True
        return data,info


def unread_batches(bounds,previous=None):
    """Disjoint border strips: reuse inner tiles, limit each decoder to 1024."""
    west,north,east,south=bounds
    if previous is None:
        regions=[bounds]
    else:
        w,n,e,s=previous
        if not (west<=w<=e<=east and north<=n<=s<=south):
            raise ValueError('底图搜索范围必须逐步扩大')
        regions=[(west,north,east,n-1),(west,s+1,east,south),
                 (west,n,w-1,s),(e+1,n,east,s)]
    for w,n,e,s in regions:
        if w>e or n>s:continue
        for x in range(w,e+1,1024):
            right=min(e,x+1023);rows=max(1,1024//(right-x+1))
            for y in range(n,s+1,rows):
                yield [x,y,right,min(s,y+rows-1)]


_approved_break = ContextVar('approved_break', default=None)


def automatic_route(request,stations,progress=None):
    token = _approved_break.set(request.get('approved_break'))
    try:
        return _automatic_route(request,stations,progress)
    finally:
        _approved_break.reset(token)


def _automatic_route(request,stations,progress=None):
    via_sides=tuple(i for i,key in enumerate(('from_via','to_via')) if request.get(key) is True)
    endpoints=[]
    for key in ('from','to'):
        ident=request.get(key+'_station')
        if ident:
            found=[s for s in stations if s['id']==ident]
            if len(found)!=1:raise ValueError('所选站点不在当前存档，请重新自动读取')
            endpoints.append([found[0]['lon'],found[0]['lat']])
        else:
            point=request.get(key+'_coord')
            if not isinstance(point,list) or len(point)!=2:raise ValueError('请选择起终站，或填写经度、纬度')
            tile_point(point);endpoints.append(point)
    paths=game_maps()
    requested=request.get('map_path')
    if requested:
        p=Path(requested).resolve()
        if p.name.lower()!='osm400.pmtiles' or not p.is_file():raise ValueError('底图须为游戏本地 osm400.pmtiles 文件')
    elif len(paths)==1:p=Path(paths[0])
    else:raise ValueError('未找到唯一游戏底图，请在底图路径栏指定 osm400.pmtiles')
    before=p.stat();signature=(before.st_size,before.st_mtime_ns)
    last=None;previous=None;features=[];tiles=0;bytes_read=0;json_size=0;batches=0
    deadline=time.monotonic()+SEARCH_SECONDS
    def check_inputs():
        after=p.stat()
        if signature!=(after.st_size,after.st_mtime_ns):raise ValueError('游戏底图在读取期间改变，请重试')
        if time.monotonic()>=deadline:raise ValueError('底图寻路超过 120 秒，请增加中间站分段生成')
    for padding in SEARCH_PADDINGS:
        bounds=bounds_for(*endpoints,padding)
        requested_tiles=(bounds[2]-bounds[0]+1)*(bounds[3]-bounds[1]+1)
        if requested_tiles>MAX_SEARCH_TILES:
            return network_route(p,endpoints,request.get('rail_type','auto'),progress,via_sides)
        for batch in unread_batches(bounds,previous):
            check_inputs()
            decoded=decode(p,batch,timeout=max(0.001,min(90,deadline-time.monotonic())))
            check_inputs()
            bytes_read+=decoded['bytesRead'];json_size+=len(json.dumps(decoded,ensure_ascii=False))
            if bytes_read>MAX_SEARCH_BYTES or json_size>MAX_SEARCH_JSON or len(features)+len(decoded['features'])>MAX_SEARCH_FEATURES:
                raise ValueError('累计底图数据过大，请增加中间站分段生成；尚不能判断铁路是否连通')
            features.extend(decoded['features']);tiles+=decoded['tiles'];batches+=1
        previous=bounds
        try:
            data,info=choose_route(features,*endpoints,request.get('rail_type','auto'),bounds,via_sides)
            check_inputs()
            info.update(map_path=str(p),map_size=before.st_size,map_mtime_ns=before.st_mtime_ns,
                        tiles=tiles,bytes_read=bytes_read,search_padding_m=padding,
                        searched_tiles=requested_tiles,decode_batches=batches)
            return data,info
        except ValueError as exc:
            if '没有连续铁路路径' not in str(exc):raise
            last=exc
    return network_route(p,endpoints,request.get('rail_type','auto'),progress,via_sides)
