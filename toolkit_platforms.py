"""Conservative station-track matching for route planning and line extension."""
from collections import defaultdict
import math
import heapq
import struct

import toolkit_autotrack as at
import toolkit_linestyle as ls
from toolkit_binary import uvarint as uv
from toolkit_deadlock import Geometry
from toolkit_savereader import _haversine_m
from toolkit_scheduleconfig import _apply_spans


def corner(a, b, c):
    scale = math.cos(math.radians(b.lat))
    x, y = (b.lon-a.lon)*scale, b.lat-a.lat
    u, v = (c.lon-b.lon)*scale, c.lat-b.lat
    return abs(math.degrees(math.atan2(x*v-y*u, x*u+y*v)))


def gap(a, b):
    return _haversine_m(a.lon, a.lat, b.lon, b.lat)


def link_start(n):
    return n.position+11+len(uv(n.variant))


class Network:
    def __init__(self, raw):
        self.raw = raw
        self.ids, _, end, self.nodes = at.layout(raw)
        self.geo = Geometry(raw, self.nodes, {})
        self.geo.ends[self.nodes[self.ids[-1]].position] = end
        _, begin, station_ids = ls._registry(raw, 2)
        self.headers = ls.station_headers(raw, begin, ls._registry(raw, 3)[0], station_ids)
        self.groups = defaultdict(dict)
        self.station = {}
        self.branches = None
        for sid, h in self.headers.items():
            tracks = set(h.tracks)
            for k in tracks:
                self.station[k] = sid
                n = self.nodes[k]
                if n.connections[0] in tracks or n.connections[1] not in tracks:
                    continue
                back = self.nodes[n.connections[1]]
                if back.connections[0] != k or back.connections[1] in tracks:
                    continue
                prefix = at.ident_bytes(sid)
                tail = self.tail(k)
                if not tail.startswith(prefix) or len(tail) <= len(prefix):
                    continue
                number = ls.Reader(tail, len(prefix)).num()
                if number % 2 or not self.tail(back.ident).startswith(prefix+uv(number)):
                    continue
                self.groups[sid][k] = dict(id=hex(k), number=number//2+1,
                    length=round(gap(n, back)*1.00112, 1), level=n.level_code,
                    built=not (n.state_code or back.state_code))

    def tail(self, k):
        n = self.nodes[k]
        p = link_start(n)+sum(len(at.ident_bytes(x)) for x in n.connections)+29
        return self.raw[p:self.geo.ends[n.position]]

    def switches(self):
        if self.branches is None:
            self.branches = defaultdict(set)
            self.ports_at = {}
            for k, n in self.nodes.items():
                if None in n.connections and not n.state_code:
                    for j, point in self.geo.detail(k)[1].items():
                        prefix = at.ident_bytes(j)+struct.pack('<d',point)
                        ends = [side for side in (0,1) if prefix+bytes([side+1]) in self.tail(k)]
                        if len(ends)!=1 or self.nodes[j].state_code or at.ident_bytes(k) not in self.tail(j):
                            continue
                        self.branches[k].add(j)
                        self.branches[j].add(k)
                        side = n.connections.index(None)
                        self.ports_at[k,j] = (side,side)
                        self.ports_at[j,k] = (ends[0],point)
        return self.branches

    def port(self, k, neighbor):
        links = self.nodes[k].connections
        if neighbor in links:
            side = links.index(neighbor)
            return side, side
        return self.ports_at[k,neighbor]

    def path(self, a, b, *, avoid=()):
        """Search built track edges and reciprocal turnouts with a tangent check."""
        branches = self.switches()
        ns = self.nodes
        start = (0, a)
        queue = [(0, start)]
        costs = {start: 0}
        parents = {}
        while queue:
            d, state = heapq.heappop(queue)
            before, k = state
            if costs[state] != d:
                continue
            if k == b:
                seq = [k]
                while state != start:
                    state = parents[state]
                    seq.append(state[1])
                at.check(len(set(seq)) == len(seq), '区间发生绕回，请调整股道。')
                return seq[::-1]
            for j in sorted(branches.get(k, set()).union(x for x in ns[k].connections if x)):
                if j == before or ns[j].state_code:
                    continue
                if before:
                    incoming, left = self.port(k,before)
                    outgoing, right = self.port(k,j)
                    if incoming == outgoing or (right-left)*(1 if outgoing else -1) < 0:
                        continue
                # A turnout attaches partway along its parent. Its node centre
                # can be behind the tap, so only test chords on plain track.
                if (before and before in ns[k].connections and j in ns[k].connections
                        and corner(ns[before], ns[k], ns[j]) > 85):
                    continue
                cost = d + gap(ns[k], ns[j]) + (30 if j in avoid else 0)
                if cost < costs.get((k, j), math.inf):
                    costs[k, j] = cost
                    parents[k, j] = state
                    heapq.heappush(queue, (cost, (k, j)))
        raise ValueError('所选股道没有通过已建轨道及道岔连通检查，请核对去返方向和折返渡线。')

    def ports(self, sid, tip):
        ns = self.nodes
        x = ns[tip]
        direction = 1-x.connections.index(None)
        neighbor = ns[x.connections[direction]]
        for front, platform in self.groups.get(sid, {}).items():
            k = front
            length = 0
            for _ in range(48):
                n = ns[k]
                if n.direction != 1 or self.station.get(k, sid) != sid or length > 3500:
                    break
                j = n.connections[direction]
                if not j:
                    if n.connections.count(None) != 1 or self.geo.detail(k)[1]:
                        break
                    dist = gap(x, n)
                    angle = max(corner(neighbor, x, n), corner(x, n, ns[n.connections[1-direction]]))
                    yield dict(platform, tip=hex(k), gap=round(dist, 1), angle=round(angle, 1),
                               level=n.level_code, traced=round(length, 1),
                               ok=12 <= dist <= 1000 and angle <= 28 and n.level_code == x.level_code == 0)
                    break
                if ns[j].connections[1-direction] != k:
                    break
                length += gap(n, ns[j])
                k = j


def inspect_ends(net, result, pins):
    offset = len(net.ids)-result['nodes']
    interfaces = []
    count = result['track_count']
    for leg in result['legs']:
        if leg['status'] != 'ok':
            continue
        size = leg['preview']['nodes']
        for side in range(2):
            station = result['waypoints'][leg['index']+side]
            sid = int(station.get('station_id', '0'), 16)
            for lane in range(count):
                reverse = lane == 1 or result['track_direction'] == 'reverse'
                end = side ^ (result['track_direction'] == 'reverse')
                k = net.ids[offset+(size-count if end else 0)+lane]
                key = f"{leg['index']}-{side}-{lane}"
                options = sorted(net.ports(sid, k), key=lambda x: (not x['ok'], x['gap'], x['id']))
                picks = [x for x in options if x['ok'] and (not pins.get(key) or x['id'] == pins[key])]
                interfaces.append(dict(key=key, leg=leg['index'], side=side, lane=lane,
                    station=station['label'], outbound=side == int(reverse), track=hex(k),
                    options=options, selected=picks[0] if len(picks) == 1 else None))
        offset += size
    return interfaces


def join(net, result, rows, request):
    from toolkit_player_obstacles import Index
    from toolkit_obstacles import segment_distance, avoid
    at.check(rows and all(x['selected'] for x in rows), '请为所有接口选择唯一可接入的站台。')
    pairs = [(int(x['selected']['tip'], 16), int(x['track'], 16)) for x in rows]
    at.check(len({k for p in pairs for k in p}) == 2*len(pairs), '同一端头不能重复使用。')
    platforms = {}
    for x in rows:
        key = x['leg']+x['side'], x['lane']
        k = x['selected']['id']
        at.check(platforms.setdefault(key, k) == k, '中途站同方向两侧必须贯通同一股道。')
    data = net.raw
    count = result['track_count']
    joins = []
    connectors = []
    added = 0
    new_m = 0
    for i in range(0, len(rows), count):
        group = pairs[i:i+count]
        ends = list(zip(*group))
        ns = net.nodes
        if count == 2:
            at.check(all(4.5 < gap(ns[a], ns[b]) < 5.5 for a, b in ends), '接站双轨间距不匹配。')
        centers = [tuple(sum(getattr(ns[k], f) for k in pair)/count for f in ('lon','lat')) for pair in ends]
        length = sum(gap(ns[a], ns[b]) for a,b in group)/count
        new_m += length
        steps = max(1, math.ceil(length/175))
        points = [tuple(x+(y-x)*j/steps for x,y in zip(*centers)) for j in range(steps+1)]
        connectors.append(centers)
        if request.get('obstacle_mode', 'off') != 'off':
            splits = []
            levels, info = avoid(points, [0]*len(points), request, splits=splits)
            at.check(not any(levels) and not splits and not info.get('segments'), '站端接续段有底图障碍，请保留空隙并在游戏内接轨。')
        if steps < 2:
            joins.extend(group)
            continue
        reverse = rows[i]['side'] == 1
        coords = points[1:-1]
        if len(coords) == 1:
            coords = [tuple(x+(y-x)*t for x,y in zip(*centers)) for t in (1/3, 2/3)]
        if reverse:
            coords.reverse()
        scale = math.cos(math.radians(coords[0][1]))
        xy = [tuple(z*scale for z in at.lonlat_to_mercator(*p)) for p in coords]
        detail = dict(at.track_layout(result), coordinates=coords, levels=[0]*len(coords),
                      variants=[ns[group[0][1]].variant]*len(coords), nodes=len(coords)*count)
        layout = at.layout(data)
        at.check(result['nodes']+added+detail['nodes'] <= at.MAX_POINTS*2, '接站后超过节点上限，请分段。')
        data = at.patch(data, (detail, layout, list(enumerate(xy)), scale))
        ids = at.layout(data)[0][len(layout[0]):]
        added += len(ids)
        if reverse ^ (result['track_direction'] == 'reverse'):
            ids = [k for j in range(len(ids)-count,-1,-count) for k in ids[j:j+count]]
        for lane, (a, b) in enumerate(group):
            track = ids[lane::count]
            joins.extend([(a, track[0]), (track[-1], b)])
    ids, _, _, ns = at.layout(data)
    # Check all new chords including their first and last metres.
    proposed = {tuple(sorted(p)) for p in joins}
    proposed.update(tuple(sorted((k,j))) for k in ids[len(net.ids):] for j in ns[k].connections if j)
    index = Index()
    xy = {k: at.lonlat_to_mercator(n.lon, n.lat) for k,n in ns.items()}
    for k, n in ns.items():
        j = n.connections[1]
        if j and (not n.level_code or not ns[j].level_code) and tuple(sorted((k,j))) not in proposed:
            index.add(dict(a=xy[k], b=xy[j], keys=(k,j), padding=20))
    for a,b in sorted(proposed):
        tolerance = 2.5/math.cos(math.radians(ns[a].lat))
        for item in index.query(xy[a], xy[b]):
            if a in item['keys'] or b in item['keys']:
                continue
            at.check(segment_distance(xy[a], xy[b], item['a'], item['b']) >= tolerance,
                     '接站段靠近或穿过同层轨道，已停止接续。')
        index.add(dict(a=xy[a], b=xy[b], keys=(a,b), padding=20))
    edits = []
    for a,b in joins:
        at.check(ns[a].connections.index(None) != ns[b].connections.index(None), '接站方向相反。')
        for k, peer in ((a,b),(b,a)):
            n = ns[k]
            side = n.connections.index(None)
            pos = link_start(n) + (len(at.ident_bytes(n.connections[0])) if side else 0)
            at.check(data[pos] == 0 and n.connections.count(None) == 1 and n.direction == 1, '端头已占用。')
            edits.append((pos, 1, at.ident_bytes(peer)))
    changed = _apply_spans(data, edits)
    after = at.layout(changed)[3]
    inverse = []
    for a,b in joins:
        for k, peer in ((a,b),(b,a)):
            n = after[k]
            side = ns[k].connections.index(None)
            at.check(n.connections[side] == peer, '接站回读不一致。')
            pos = link_start(n) + (len(at.ident_bytes(n.connections[0])) if side else 0)
            inverse.append((pos, len(at.ident_bytes(peer)), b'\0'))
    at.check(_apply_spans(changed, inverse) == data, '接站回读发现额外改动。')
    for x in rows:
        start, end = int(x['selected']['id'],16), int(x['track'],16)
        if not x['outbound']:
            start, end = end, start
        for _ in range(100):
            if start == end:
                break
            start = after[start].connections[1]
            if not start:
                break
        at.check(start == end, '未通过逐站股道可达性回读。')
    for x in rows:
        if not x['outbound']:
            continue
        end = next(y for y in rows if y['leg']==x['leg'] and y['lane']==x['lane'] and not y['outbound'])
        k, target = int(x['selected']['id'],16), int(end['selected']['id'],16)
        visited = set()
        while k and k not in visited and k != target:
            visited.add(k)
            k = after[k].connections[1]
        at.check(k == target and int(x['track'],16) in visited and int(end['track'],16) in visited,
                 '未通过逐站股道可达性回读。')
    result.update(connected=True, connectors=connectors, connector_nodes=added, nodes=result['nodes']+added,
                  connector_m=round(new_m,1), length_m=round(result['length_m']+new_m,1))
    return changed


def connections(raw, result, request):
    active = request.get('connect_platforms') is True
    try:
        net = Network(raw)
        rows = inspect_ends(net, result, request.get('platform_pins', {}))
        result['interfaces'] = rows
        if active:
            at.check(not result['failed_legs'], '自动接站需要全部区间通过。')
            return join(net, result, rows, request)
    except (ValueError, KeyError, IndexError, TypeError) as e:
        result['warnings'].append('站端检查未完成。'+str(e))
        if active:
            result['can_apply'] = False
    return raw
