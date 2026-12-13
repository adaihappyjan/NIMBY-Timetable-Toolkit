"""Mirror an existing two-way service. Accept only byte-reproducible templates."""
import hashlib
import json
import math
import struct
from collections import defaultdict
from pathlib import Path

import toolkit_linestyle as ls
import toolkit_savereader as sr
import toolkit_scheduleconfig as sc
from toolkit_autotrack import check, ident_bytes
from toolkit_binary import uvarint as uv, require_verified_save
from toolkit_platforms import Network, gap, corner
from toolkit_timetable_writer import MANUAL_MODE

WEEK = 604800


def numbers(*values):
    return b''.join(map(uv, values))


def mirrored(stations):
    mid = len(stations)//2
    return (len(stations) >= 4 and len(stations) % 2 == 0 and
            len(set(stations[:mid+1])) == mid+1 and all(stations) and
            stations[1:mid] == stations[:mid:-1])


def encode(template, stops, order, keys, bounds):
    chunks = [uv(len(stops))]
    by_station = defaultdict(list)
    selectors = {}
    for i, row in enumerate(stops):
        by_station[row['station']].append(2*i)
        selectors[row['key']] = 2*i
        chunks.extend([row['area'], numbers(1,1,2*i,1,2*row['run'],2*row['arr'],2*row['dep'],2*row['pad']),
                       struct.pack('<ff', row['distance'], row['speed']), row['mode'],
                       numbers(2*row['minimum'], 0,0,row['key'], 2*row['station'],1,1,0,0)])
    base = sum(x['run']+x['minimum'] for x in stops)
    first, last = stops[0]['run'], stops[-1]['dep']
    chunks.extend([numbers(0,0,2*base,2*(base-first),2*(last+first),2*last), template['flag'],
                   struct.pack('<5d',sum(x['distance'] for x in stops), *bounds),
                   template['metadata'], uv(len(order))])
    check(len(set(order)) == len(order) and set(order) == by_station.keys(), '车站索引不一致。')
    check(len(selectors) == len(keys) == len(stops) and set(keys) == selectors.keys(), '停站选择器重复。')
    for sid in order:
        idxs = by_station[sid]
        chunks.append(numbers(sid*2,len(idxs),*idxs))
    chunks.append(uv(len(keys)))
    chunks.extend(numbers(key,selectors[key]) for key in keys)
    return b''.join(chunks)


def decode(raw, line, limit):
    reader = ls.Reader(raw, line.start)
    reader.ident(4)
    reader.num()
    reader.ident(4)
    reader.vector(4)
    reader.num()
    ls._route_fields(reader)
    start = reader.pos+5
    stations = sr._collect_stops(raw, reader.pos, limit)
    check(mirrored(stations) and raw.startswith(uv(len(stations)), start), '仅支持站序对称、没有重复中途站的往返线路。')
    rows = sr._indexed_stop_fields(raw, start, limit, len(stations))
    summary = sr._cycle_summary(raw, rows, stations[-1], limit)
    check(summary, '闭环时间或停站记录不完整。')
    cycle, closing, totals, _ = summary
    p = start+len(uv(len(stations)))
    stops = []
    for i, (arr,dep,offset,(half,end)) in enumerate(rows):
        r = ls.Reader(raw,p)
        front = r.ident(1)
        r.pos += 8
        check(r.num() == 255, '不支持此停靠区间。')
        r.ident(1)
        r.pos += 14
        area = raw[p:r.pos]
        check(len(area) in (33,40) and area[-6:-4] == b'\x01\x01' and half % 2 == 0, '不支持此停靠区间。')
        r.pos = end
        check(r.num() == r.num() == 0, '停站设置不兼容。')
        key = r.num()
        check(r.ident(2) == stations[i], '停站索引不匹配。')
        p = r.pos+4
        dist,speed = struct.unpack_from('<ff',raw,offset)
        run = arr-stops[-1]['dep'] if i else closing
        check(dep-arr >= half//2 and run >= 0 and front, '停站时间或运行时间无效。')
        stops.append(dict(station=stations[i],front=front,key=key,area=area,minimum=half//2,
                          mode=raw[offset+8:offset+16], distance=dist, speed=speed,
                          run=run,arr=arr,dep=dep,pad=dep-arr-half//2))
    bounds = struct.unpack_from('<4d',raw,totals+9)
    nc = len(set(stations))
    matches = []
    for pos in range(totals+41,min(limit,totals+2048)):
        if not raw.startswith(uv(nc),pos):
            continue
        r = ls.Reader(raw,pos+len(uv(nc)))
        try:
            order = []
            for _ in range(nc):
                order.append(r.ident(2))
                for _ in range(r.num(2)):
                    r.num()
            check(r.num() == len(rows), '索引数量不匹配。')
            keys = []
            for _ in rows:
                keys.append(r.num())
                r.num()
            t = dict(start=start, end=r.pos, stops=stops, cycle=cycle, order=order, keys=keys, bounds=bounds,
                     flag=raw[totals:totals+1],metadata=raw[totals+41:pos])
            if r.pos <= limit and encode(t,stops,order,keys,bounds) == raw[start:r.pos]:
                matches.append(t)
        except (ValueError, IndexError):
            continue
    check(len(matches) == 1, '无法逐字节复原线路、车站索引和选择器，已停止延伸。')
    return matches[0]


def stop_area(net, front, length):
    ns = net.nodes
    back = ns[front].connections[1]
    path = [front, back]
    distances = [gap(ns[front],ns[back])*1.00112]
    for _ in range(48):
        k = path[-1]
        peer = ns[k].connections[1]
        if not peer or ns[peer].state_code or ns[peer].connections[0] != k:
            break
        path.append(peer)
        distances.append(gap(ns[k],ns[peer])*1.00112)
        if sum(distances[:-1]) > length+10:
            break
    half = distances[0]/2
    check(half > 0 and length > half, '停靠区间比站台半长更短，暂不能可靠重建停靠位置。')
    start = max(.001, (distances[0]-length)/distances[0])
    head = ident_bytes(front)+struct.pack('<d', start)+uv(255)
    suffix = b'\x01\x01'+struct.pack('<f',length)
    if len(path) == 2 and not ns[back].connections[1] and length > distances[0]:
        return head+bytes(9)+suffix
    spans = [half,half]
    if len(distances) > 2:
        spans.append(distances[1]+distances[2]/2)
        spans.extend((a+b)/2 for a,b in zip(distances[2:],distances[3:]))
    remain = length+start*half
    for k, meters in zip(path,spans):
        if 0 < remain < meters and k != front:
            return head+ident_bytes(k)+struct.pack('<d',remain/meters)+suffix
        remain -= meters
    raise ValueError('站台外没有足够的已建轨道容纳停靠区间。')


def groups_for(raw, routes):
    groups = sc.read_operating_groups(raw)
    eligible = {}
    for g in groups:
        line = routes.get(g.entries[0].line_id) if len(g.entries)==1 else None
        if (not line or line.depot or line.parent or line.children or hex(line.schedule)!=g.schedule_id
                or g.offset_mode != sc.OFFSET_LINE_DURATION or g.readonly_reason):
            continue
        state = sc.group_to_dict(g)
        entry = state['entries'][0]
        if (state['order_list_count'] == 1 and state['duration_line_id'] == hex(line.id)
                and entry['repeat_is_max'] and entry['days_mask'].bit_count() == 1
                and not entry['stacked_count'] and entry['continue_into_next']
                and all(entry[k] == 1 for k in ('enter_selector','exit_selector','timing_selector'))
                and sum(e.line_id == hex(line.id) for group in groups for e in group.entries)==1):
            eligible[hex(line.id)] = g.schedule_id
    return eligible


def templates(raw):
    routes = ls.read_routes(raw)
    allowed = groups_for(raw, routes)
    fleet = {a.schedule_id: a.train_ids for a in sr.read_schedule_assignments(raw)}
    lines = sorted(routes.values(), key=lambda x:x.start)
    for line, limit in zip(lines,[x.start for x in lines[1:]]+[ls._registry(raw,5)[0]]):
        lid = hex(line.id)
        if lid not in allowed or not fleet.get(allowed[lid]):
            continue
        try:
            t = decode(raw,line,limit)
        except (IndexError, ValueError):
            continue
        yield lid, line.name, t, fleet[allowed[lid]]


def running_time(ns, path, speed):
    """Approximate a stopping service with forward/backward speed envelopes."""
    legs = [gap(ns[u], ns[v])*1.00112 for u,v in zip(path,path[1:])]
    limit = speed/3.6
    speeds = [0.]
    for i, (a,b,c) in enumerate(zip(path,path[1:],path[2:])):
        # At a switch, node centres need not follow the actual curve.
        angle = math.radians(corner(ns[a],ns[b],ns[c]))
        radius = (legs[i]+legs[i+1])/(2*max(.00001,angle))
        speeds.append(min(limit,math.sqrt(radius*1.8)))
    speeds.append(0.)
    for i,meters in enumerate(legs):
        speeds[i+1] = min(speeds[i+1],math.sqrt(speeds[i]**2+.4*meters))
    for i in range(len(legs)-1,-1,-1):
        speeds[i] = min(speeds[i],math.sqrt(speeds[i+1]**2+legs[i]))
    check(len(legs)>1 and all(x>0 for x in legs), '区间距离或速度无效。')
    return round(sum(2*d/(u+v) for d,u,v in zip(legs,speeds,speeds[1:])))


def plan(net, t, fleet, request):
    raw, ns = net.raw, net.nodes
    original = t['stops']
    mid = len(original)//2
    old = original[mid]
    items = request.get('extension_stops')
    check(isinstance(items,list) and 1 <= len(items) <= 40, '请选择 1–40 个延伸站。')
    stations = [int(x['station'],16) for x in items]
    check(not set(stations).intersection(t['order']) and len(set(stations)) == len(stations), '延伸站不能重复或与原站重合。')
    length = struct.unpack('<f',old['area'][-4:])[0]
    check(1 < length < 3000 and all(x['area'][-4:] == old['area'][-4:] for x in original), '停靠长度不一致。')
    passed = int(request.get('dwell',120))
    terminal = int(request.get('turn',600))
    check(1 <= passed <= 86400 and 1 <= terminal <= 86400, '停时应为 1–86400 秒。')
    outbound = [old['front']]+[int(x['out'],16) for x in items]
    inbound = [int(x['back'],16) for x in items[-2::-1]]+[int(request['old_return'],16)]
    ids = [old['station']]+stations
    ids += ids[-2::-1]
    chosen = outbound+inbound
    check(len(set(chosen)) == len(chosen), '去程和返程请选择不同的股道，新终点共用一股折返。')
    for sid, k in zip(ids, chosen):
        check(net.groups.get(sid,{}).get(k,{}).get('built'), '停站股道未建成或不属于所选车站。')
    alloc = sc._order_counter_field(raw,max(t['keys']))
    keys = [alloc.raw+i*2 for i in range(1,len(chosen))]
    added = []
    legs = []
    used = set()
    short = []
    switches = net.switches()
    reversals = []
    for i, (a,b) in enumerate(zip(chosen,chosen[1:])):
        sid = ids[i+1]
        label = net.headers[sid].name
        try:
            path = net.path(a,b,avoid=used)
        except ValueError as exc:
            raise ValueError(net.headers[ids[i]].name+' → '+label+' · '+str(exc)) from exc
        if i == 0:
            first_out = path[1]
        if i and i != len(items):
            check(path[1] != previous, net.headers[ids[i]].name+' · 中途股道发生折返。')
        if i == len(items):
            check(path[1] == previous, '新终点未能验证原股折返。')
        previous = path[-2]
        used.update(path)
        dist = sum(gap(ns[u],ns[v])*1.00112 for u,v in zip(path,path[1:]))
        speed = old['speed']
        check(1 < dist < 2000000 and 1 <= speed < 1500, '区间距离或速度无效。')
        seconds = running_time(ns,path,speed)
        platform = net.groups[sid][b]
        if platform['length'] < length:
            short.append(label)
        area = stop_area(net,b,length)
        added.append(dict(station=sid,front=b,key=keys[i],area=area,minimum=terminal if i+1 == len(items) else passed,
                          mode=MANUAL_MODE,distance=struct.unpack('<f',struct.pack('<f',dist))[0],speed=speed,run=seconds))
        legs.append(dict(name=label,platform=platform,seconds=seconds,distance=round(dist),
                         switches=sum(v in switches.get(u,()) for u,v in zip(path,path[1:]))))
    check(legs[len(items)-1]['switches']+legs[len(items)]['switches'] > 0, '新终点附近未验证到折返道岔。')
    # Verify both interfaces with the original alignment.
    arrival = net.path(original[mid-1]['front'],chosen[0])
    departure = net.path(chosen[-1],original[mid+1]['front'])
    for a,b,k in [(arrival[-2],first_out,chosen[0]), (previous,departure[1],chosen[-1])]:
        if a == b:
            other = ns[k].connections[1-ns[k].connections.index(a)]
            if other in net.station:
                other = ns[other].connections[1-ns[other].connections.index(k)]
            check(other is None or None in ns[other].connections, '中途股道发生折返。')
            reversals.append(hex(k))
    stops = [dict(x) for x in original[:mid+1]+added+original[mid+1:]]
    stops[mid].update(minimum=passed,mode=MANUAL_MODE)
    minimum = sum(x['run']+x['minimum'] for x in stops)
    check(0 < minimum <= WEEK, '最短周期超过一周。')
    runs = max(i for i in range(1,WEEK//minimum+1) if WEEK%i == 0)
    cycle = WEEK//runs
    pads, extra = divmod(cycle-minimum,len(stops))
    for i,row in enumerate(stops):
        row['arr'] = stops[i-1]['dep']+row['run'] if i else 0
        row['pad'] = pads+int(i<extra)
        row['dep'] = row['arr']+row['minimum']+row['pad']
    x,y,dx,dy = t['bounds']
    xs,ys = zip(*(net.geo.xy(k) for k in used))
    x0,y0 = min(x,min(xs)),min(y,min(ys))
    bounds = (x0,y0,max(x+dx,max(xs))-x0,max(y+dy,max(ys))-y0)
    data = encode(t,stops,t['order']+stations,t['keys']+keys,bounds)
    changes = [(t['start'],t['end']-t['start'],data),(alloc.off,alloc.length,uv(keys[-1]))]
    changed = sc._apply_spans(raw,changes)
    inverse = []
    delta = 0
    for pos,size,replacement in sorted(changes):
        inverse.append((pos+delta,len(replacement),raw[pos:pos+size]))
        delta += len(replacement)-size
    check(sc._apply_spans(changed,inverse)==raw,'写入范围之外出现变化。')
    again = next((item for item in templates(changed) if item[0]==request['line']),None)
    check(again and again[3]==fleet and again[2]['stops']==stops and again[2]['cycle']==cycle
          and again[2]['keys']==t['keys']+keys, '线路、配车或选择器回读不一致。')
    check(t['cycle'] and WEEK % t['cycle']==0, '原周期没有按周对齐。')
    return dict(legs=legs,reversals=reversals,short=list(dict.fromkeys(short)),train_length=round(length,1),
                before=len(original),after=len(stops),fleet=len(fleet),old_cycle=t['cycle'],cycle=cycle,
                old_trips=len(fleet)*(WEEK//t['cycle']),trips=len(fleet)*runs,
                minimum=minimum, loops=runs, risk=runs==1 or cycle-minimum < max(3600, minimum*.05),
                last_departure=stops[-1]['dep'], closing=stops[0]['run'],
                padding=pads, selectors=len(stops), game_validated=False), changed


def dispatch(path, request):
    from toolkit_workspace import read_save
    from toolkit_backend import write_output
    mark, header, raw, offset = read_save(path)
    require_verified_save(header)
    net = Network(raw)
    available = list(templates(raw))
    if not request.get('line'):
        check(not request.get('apply'), '请先预览。')
        lines = []
        for lid, name, t, fleet in available:
            old = t['stops'][len(t['stops'])//2]
            lines.append(dict(id=lid,name=name,terminal=hex(old['station']),front=hex(old['front']),
                              fleet=len(fleet), stations=list(map(hex,t['order']))))
        return dict(lines=lines, source_fingerprint=mark,
                    stations={hex(sid):dict(name=net.headers[sid].name,
                        tracks=sorted([v for v in group.values() if v['built']],key=lambda x:x['number']))
                        for sid,group in net.groups.items() if any(v['built'] for v in group.values())})
    check(request.get('source_fingerprint')==mark, '文件已改变，请重新检查')
    item = next((x for x in available if x[0]==request['line']),None)
    check(item,'未找到可验证的往返线路。')
    result, changed = plan(net,item[2],item[3],request)
    digest = hashlib.sha256(changed).hexdigest()
    result.update(source_fingerprint=mark,preview_hash=digest,line=item[1])
    if not request.get('apply'):
        return result
    check(request.get('preview_hash')==digest,'预览已失效，请重新检查。')
    check(not result['short'] or request.get('allow_short') is True,'请确认停靠范围超出站台。')
    output = Path(request['output'])
    check(output.suffix.lower()=='.nimbyrails5','请选择新存档。')
    return write_output(path,output,header,raw,changed,result,offset,5)
