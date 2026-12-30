"""Opt-in signalling on fresh paired blueprints. Speed sections are advisory only."""
from __future__ import annotations

from bisect import bisect_left
from collections import defaultdict
import math
import struct

import toolkit_autotrack as at
import toolkit_deadlock as dl
import toolkit_linestyle as ls
from toolkit_binary import MODERN_SAVE_PREFIXES, uvarint
from toolkit_coordedit import lonlat_to_mercator, mercator_to_lonlat
from toolkit_obstacles import segment_distance
from toolkit_player_obstacles import Index, bounds, overlaps
from toolkit_scheduleconfig import _apply_spans

check = at.check
encode = at.ident_bytes
KINDS = {'path': (8, .38, -1), 'oneway': (0, .70, 1), 'beacon': (6, .15, 0)}
TABLE_ERROR = '无法核实信号表或列车表边界，请关闭自动信号后重新预览。'
REF_ERROR = '信号与轨道的双向引用校验失败，已停止写入。'


def validate(request):
    check(request.get('signal_mode', 'off') in ('off', 'path', 'oneway', 'beacon'), '信号模式无效。')
    for key, default, low, high in (('signal_spacing_m', 500, 150, 5000), ('signal_clearance_m', 120, 60, 1000)):
        value = request.get(key, default)
        check(type(value) is int and low <= value <= high, '信号间距须为 150–5000 米，站端留空须为 60–1000 米，均为整数。')
    sections = request.get('speed_sections', [])
    check(isinstance(sections, list) and len(sections) <= 100, '最多预览 100 段限速。')
    for row in sections:
        check(isinstance(row, dict) and all(type(row.get(k)) is int for k in ('leg','start_m','kmh'))
              and (row.get('end_m') is None or type(row['end_m']) is int)
              and row['leg'] >= 1 and row['start_m'] >= 0 and 1 <= row['kmh'] <= 1000,
              '限速请填写区间序号、起始米、结束米和 1–1000 的整数时速。')


def subdivide(selected, request, limit):
    # Long straight lines imported from GeoJSON can have just two points.
    step = min(150, request.get('signal_spacing_m', 500) / 2)
    out = [selected[0]]
    for (s, a), (t, b) in zip(selected, selected[1:]):
        count = max(1, math.ceil((t-s)/step))
        check(len(out)+count <= limit, '信号分段后节点过多，请分批铺轨或增大信号间距。')
        for i in range(1, count):
            out.append((s+(t-s)*i/count, tuple(x+(y-x)*i/count for x,y in zip(a,b))))
        out.append((t,b))
    return out


def _chain(part):
    xy = [lonlat_to_mercator(*p) for p in part['coordinates']]
    dist = [0.]
    for a,b in zip(xy,xy[1:]):
        dist.append(dist[-1]+math.dist(a,b))
    check(dist[-1] > 0, '区间里程无效。')
    return [v/dist[-1]*part['length_m'] for v in dist]


def _speeds(parts, sections):
    rows, ends = [], {}
    for section in sorted(sections, key=lambda r: (r['leg'], r['start_m'])):
        leg, start, end = section['leg'], section['start_m'], section.get('end_m')
        check(leg in parts, '限速引用了未通过或不存在的区间，请核对区间序号。')
        part = parts[leg]
        if end is None:
            end = part['length_m']
        check(start < end <= part['length_m'], '限速范围超过裁剪后的区间或起止顺序有误。')
        check(start >= ends.get(leg, 0), '同一区间的限速范围不能重叠。')
        ends[leg] = end
        chain = _chain(part)
        def point(s):
            i = max(1, bisect_left(chain,s))
            f = (s-chain[i-1])/(chain[i]-chain[i-1])
            return [x+f*(y-x) for x,y in zip(*part['coordinates'][i-1:i+1])]
        rows.append(dict(leg=leg, start_m=start, end_m=end, kmh=section['kmh'],
                         coordinates=[point(start), *(p for s,p in zip(chain,part['coordinates']) if start < s < end), point(end)]))
    return dict(sections=rows, write=False)


def _guard(parts, nodes, main_ids, stations):
    """Exclude entire candidate spans near existing facilities or another new corridor."""
    index, blocked = Index(), set()
    for leg,part in parts.items():
        coords = part['coordinates']
        xy = [lonlat_to_mercator(*p) for p in coords]
        for i in range(1,len(xy)-1):
            pad = 35/max(.05, math.cos(math.radians(coords[i][1])))
            for a,b in ((xy[i-1],xy[i]),(xy[i],xy[i+1])):
                index.add(dict(a=a,b=b,padding=pad,key=(leg,i)))
    if not index.rows:
        return blocked
    boxes = [row['box'] for row in index.rows]
    box = tuple(f(x) for f,x in zip((min,min,max,max),zip(*boxes)))
    def protect(a,b,extra=0,leg=None,segment=None,chain=None):
        area = bounds(a,b,extra)
        if not overlaps(area,box):
            return
        for r in index.query(area[:2],area[2:]):
            k = r['key']
            if k in blocked or (leg == k[0] and segment in (k[1]-1,k[1])):
                continue
            # Local neighbours on a dense curve are the same corridor.
            if leg == k[0] and max(chain[segment]-chain[k[1]+1],chain[k[1]-1]-chain[segment+1]) < 100:
                continue
            if segment_distance(a,b,r['a'],r['b']) <= r['padding']+extra:
                blocked.add(k)
    for station in stations:
        p = lonlat_to_mercator(station['lon'],station['lat'])
        protect(p,p,120/max(.05,math.cos(math.radians(station['lat']))))
    existing = {k:lonlat_to_mercator(n.lon,n.lat) for k,n in nodes.items() if k not in main_ids}
    for k,p in existing.items():
        protect(p,p)
        for other in nodes[k].connections:
            if other in existing and k < other:
                protect(p,existing[other])
    for leg,part in parts.items():
        chain = _chain(part)
        xy = [lonlat_to_mercator(*p) for p in part['coordinates']]
        for i,(a,b) in enumerate(zip(xy,xy[1:])):
            protect(a,b,leg=leg,segment=i,chain=chain)
    return blocked


def _posts(leg, part, keys, nodes, blocked, mode, spacing, clearance):
    chain, levels = _chain(part), part['levels']
    length = chain[-1]
    lanes = [keys[::2],keys[1::2]]
    check(len(keys) == 2*len(chain), REF_ERROR)
    for lane,ids in enumerate(lanes):
        ordered = ids[::-1] if lane else ids
        for a,b in zip(ordered,ordered[1:]):
            check(nodes[a].connections[1] == b and nodes[b].connections[0] == a, REF_ERROR)
    candidates = []
    for i in range(1,len(chain)-1):
        a,b = (chain[i-1]+chain[i])/2,(chain[i]+chain[i+1])/2
        if (a < clearance or b > length-clearance or b-a < 8 or (leg,i) in blocked
                or len(set(levels[i-1:i+2])) != 1 or part.get('requires_overlap_confirmation')):
            continue
        candidates.append((chain[i],i))
    chosen = []
    if candidates:
        # Anchor the last block before each station buffer; space the rest evenly.
        start, end = candidates[0][0], candidates[-1][0]
        intervals = round((end-start)/spacing)
        for j in range(intervals+1):
            target = start+j*(end-start)/intervals if intervals else (start+end)/2
            pos = bisect_left(candidates,(target,))
            near = min(candidates[max(0,pos-1):pos+1],key=lambda c:abs(c[0]-target))
            if abs(near[0]-target) <= spacing/2 and (not chosen or near[0]-chosen[-1][0] >= spacing*.55):
                chosen.append(near)
    posts = []
    for lane,ids in enumerate(lanes):
        for _,i in chosen:
            track = ids[i]
            node = nodes[track]
            check(node.direction == 1 and node.state_code == 1 and not node.speed_limit_kmh, REF_ERROR)
            ends = []
            for key in node.connections:
                peer = nodes[key]
                ends.append(tuple((x+y)/2 for x,y in zip(lonlat_to_mercator(node.lon,node.lat),
                                                         lonlat_to_mercator(peer.lon,peer.lat))))
            kinds = ['path']
            if mode in ('oneway','beacon'):
                kinds.append('oneway')
            if mode == 'beacon' and i == chosen[0 if lane else -1][1]:
                kinds.append('beacon')
            for kind in kinds:
                _,frac,_ = KINDS[kind]
                coord = mercator_to_lonlat(*(x+frac*(y-x) for x,y in zip(*ends)))
                along = (chain[i-1]+chain[i]+(1-frac if lane else frac)*(chain[i+1]-chain[i-1]))/2
                posts.append(dict(leg=leg,lane=lane,track=hex(track),kind=kind,along_m=round(along,1),
                                  coord=[round(c,7) for c in coord]))
    positions = [0,*(s for s,i in chosen),length]
    return posts,dict(leg=leg, pairs=len(chosen), longest_m=round(max(b-a for a,b in zip(positions,positions[1:])),1),
                      excluded=len(chain)-2-len(candidates))


def _table(data):
    """Locate only an existing, unambiguous nonempty signal table followed by train motion."""
    try:
        a,z,ids = ls._registry(data,8)
        trains,_,train_ids = ls._registry(data,5)
        check(trains < a, TABLE_ERROR)
        motion = data.find(uvarint(len(train_ids))+encode(train_ids[0]),z)
        check(motion > z, TABLE_ERROR)
        one_way = defaultdict(set)
        for sid,record in dl.records(data,z,ids,motion):
            signal = dl.signal_record(record)
            if signal.kind == 0:
                one_way[signal.track].add(signal.direction)
        check(sid == ids[-1] and not signal.special and record[-11:] in
              (bytes([v])+bytes.fromhex('000000901c0101000000') for v in (0,1,2)), TABLE_ERROR)
        slots,p = at._registry_uint(data,a)
        check(data[z-len(uvarint(len(ids))):z] == uvarint(len(ids)), TABLE_ERROR)
        return a,z,ids,motion,slots,data[p:z-len(uvarint(len(ids)))],one_way
    except (ValueError,IndexError,struct.error) as exc:
        raise ValueError(TABLE_ERROR) from exc


def _ref_offset(node):
    return (node.position+len(encode(node.ident))+3+len(uvarint(node.variant))
            +sum(len(encode(k)) for k in node.connections)+29+11)


def _check_approaches(result, nodes, restrictions):
    # Platform joins already proved the station and blueprint are linked
    # through port 1. Check all old signs on that chain, in both directions.
    for row in result.get('interfaces', []):
        key, target = int(row['selected']['id'],16),int(row['track'],16)
        if not row['outbound']:
            key,target = target,key
        visited = set()
        while key in nodes and key not in visited:
            check(not restrictions.get(key) or restrictions[key] == {1},
                  '接站路径与已有单向标冲突，请核对股道或关闭自动接站。')
            if key == target:
                break
            visited.add(key)
            key = nodes[key].connections[1]
        else:
            raise ValueError(REF_ERROR)


def _append(data, ids, nodes, posts, result):
    a,z,old,motion,slots,old_slots,restrictions = _table(data)
    if result.get('connected'):
        _check_approaches(result,nodes,restrictions)
    check(slots+len(posts) <= at.MAX_REGISTRY_SLOTS, TABLE_ERROR)
    refs, records, seen = defaultdict(list), {}, set()
    for j,post in enumerate(posts):
        k = int(post['track'],16)
        kind,frac,direction = KINDS[post['kind']]
        check(k in ids and (k,kind) not in seen, REF_ERROR)
        seen.add((k,kind))
        sid = (8<<48)+((slots+j)<<16)+1
        post['id'] = hex(sid)
        refs[k].append(sid)
        records[sid] = (encode(sid)+bytes([1,0,kind,0])+encode(k)+struct.pack('<dbb',frac,direction,1)
                        +bytes([2 if kind else 0])+bytes.fromhex('000000901c0101000000'))
    edits = []
    for k,attached in refs.items():
        p = _ref_offset(nodes[k])
        check(data[p-11:p+13] == bytes.fromhex('000000010001')+bytes(18), REF_ERROR)
        edits.append((p,1,uvarint(len(attached))+b''.join(map(encode,attached))))
    header = uvarint(slots+len(posts))+old_slots+b''.join(map(encode,records))+uvarint(len(old)+len(posts))
    body = b''.join(records.values())
    changed = _apply_spans(data, edits+[(a,z-a,header),(motion,0,body)])
    keys,_,_,found = at.layout(changed)
    check(keys == list(nodes), REF_ERROR)
    na,nz,actual,stop,count,_,after = _table(changed)
    check(actual == old+list(records) and count == slots+len(posts), REF_ERROR)
    check(all(after.get(k)==v for k,v in restrictions.items()) and
          all(after.get(k)=={1} for k,kind in seen if kind==0), REF_ERROR)
    if result.get('connected'):
        _check_approaches(result,found,after)
    inverse = [(na,nz-na,data[a:z]),(stop-len(body),len(body),b'')]
    for k,attached in refs.items():
        p = _ref_offset(found[k])
        reader = ls.Reader(changed,p)
        check(reader.vector(8) == tuple(attached) and found[k].connections == nodes[k].connections, REF_ERROR)
        inverse.append((p,reader.pos-p,b'\0'))
    for (sid,record),post in zip(dl.records(changed,stop-len(body),list(records),stop),posts,strict=True):
        kind,frac,direction = KINDS[post['kind']]
        signal = dl.signal_record(record)
        check(record == records[sid] and signal == dl.Signal(int(post['track'],16),frac,direction,kind)
              and sid in refs[signal.track], REF_ERROR)
    # Inverting only the new vectors/table entries must restore every prior byte,
    # including all speed overrides, train routes and old signal records.
    check(_apply_spans(changed,inverse) == data, REF_ERROR)
    return changed


def plan(data, header, result, request, stations):
    parts = ({leg['index']+1:leg['preview'] for leg in result['legs'] if leg['status']=='ok'}
             if result.get('multi_station') else {1:result})
    if request.get('speed_sections'):
        result['speed_plan'] = _speeds(parts,request['speed_sections'])
        result['warnings'].append('分段限速仅供预览并保存在清单中。新轨使用游戏自动限速，原有限速保持不变。')
    mode = request.get('signal_mode','off')
    if mode == 'off':
        return data
    check(result['track_count'] == 2, '单线会让、折返及车库需手动复核，请关闭自动信号。')
    check(header[:12] in MODERN_SAVE_PREFIXES and int.from_bytes(header[16:20],'little') == 246,
          '自动信号仅支持 1.20.4 / 1.20.5 模型 246，请关闭自动信号。')
    spacing, clearance = request.get('signal_spacing_m',500), request.get('signal_clearance_m',120)
    ids,_,end,nodes = at.layout(data)
    start = len(ids)-result['nodes']
    stop = len(ids)-result.get('connector_nodes',0)
    main = set(ids[start:stop])
    check(start > 0 and len(main) == sum(part['nodes'] for part in parts.values()), REF_ERROR)
    at.verify_track_links(data,ids[start:stop],nodes,nodes[ids[stop]].position if stop<len(ids) else end,
                          2,result['track_direction'])
    blocked = _guard(parts,nodes,main,at.station_catalog(data) if stations is None else stations)
    posts, sections = [], []
    for leg,part in parts.items():
        keys = ids[start:start+part['nodes']]
        group,section = _posts(leg,part,keys,nodes,blocked,mode,spacing,clearance)
        posts.extend(group)
        sections.append(section)
        start += part['nodes']
    result['signal_plan'] = dict(mode=mode,spacing_m=spacing,clearance_m=clearance,posts=posts,legs=sections,
                                 counts={k:sum(p['kind']==k for p in posts) for k in KINDS})
    result['warnings'].append('信号仅布设于新建双线区间。站端、接站段、道岔及邻近轨道需手动复核。请在游戏内检查折返、车库、单向限制与既有交路。')
    if any(not s['pairs'] or s['longest_m'] > spacing*1.6 for s in sections):
        result['warnings'].append('部分区间无合适信号位或间距过长，请查看各段留空并手动补设。')
    result['requires_signal_confirmation'] = True
    return _append(data,main,nodes,posts,result) if posts else data
