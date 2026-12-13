"""Bounded directed path screening around a selected depot, model 246."""
import heapq
from collections import defaultdict

import toolkit_deadlock as dl
import toolkit_extension as extension
import toolkit_linestyle as ls
import toolkit_platforms as pl
import toolkit_savereader as sr

MAX_STATES = 80000
RADIUS = 2000


def permitted(posts, a, b):
    return not any(s.kind == 0 and s.direction * (b-a) < 0 and min(a,b) <= s.at <= max(a,b)
                   for _, s in posts)


def paths(net, signals, start, targets, reverse=False):
    """One search per terminal and direction. Stop when all target tracks are reached."""
    branches = net.switches()
    ns = net.nodes
    root = (0, start)
    queue = [(0,root)]
    costs, parents, found = {root:0}, {}, {}
    while queue and len(found) < len(targets):
        d, state = heapq.heappop(queue)
        if costs[state] != d:
            continue
        before, k = state
        if k in targets and k not in found:
            seq = [k]
            step = state
            while step != root:
                step = parents[step]
                seq.append(step[1])
            if len(set(seq)) == len(seq):
                found[k] = seq[::-1] if reverse else seq
            continue
        if len(costs) > MAX_STATES:
            return found, True
        if k in targets:
            continue
        for j in sorted(branches.get(k, set()).union(x for x in ns[k].connections if x)):
            if j == before or ns[j].state_code:
                continue
            outgoing, right = net.port(k,j)
            if before:
                incoming, left = net.port(k,before)
                if incoming == outgoing or (right-left)*(1 if outgoing else -1) < 0:
                    continue
                if (before in ns[k].connections and j in ns[k].connections
                        and pl.corner(ns[before], ns[k], ns[j]) > 85):
                    continue
            else:
                left = .5
            if not permitted(signals.get(k, ()), *([right,left] if reverse else [left,right])):
                continue
            if j in targets:
                entry = net.port(j,k)[1]
                if not permitted(signals.get(j, ()), *([.5,entry] if reverse else [entry,.5])):
                    continue
            cost = d + pl.gap(ns[k],ns[j])
            if cost < costs.get((k,j), float('inf')):
                costs[k,j], parents[k,j] = cost, state
                heapq.heappush(queue,(cost,(k,j)))
    return found, False


def route_spans(net, seq, nearby):
    for a,k,b in zip(seq,seq[1:],seq[2:]):
        if k not in net.station and k in nearby:
            yield k, net.port(k,a)[1], net.port(k,b)[1]


def risks(geo, signals, spans):
    """Keep only overlap in both directions or stored, conflicting crossing spans."""
    hits, posts = [], set()
    def report(k, j, extent, inward, outward, opposite):
        ids = []
        for track in {k, j}:
            for ident, s in signals.get(track, []):
                if s.kind not in (6,8):
                    continue
                a,b = extent[:2] if track == k else extent[2:]
                if min(a,b) <= s.at <= max(a,b):
                    posts.add(ident)
                    ids.append(hex(ident))
        hits.append(dict(track=hex(k), other=hex(j), opposing=opposite,
                         inbound=sorted(inward), outbound=sorted(outward), signals=sorted(ids)))
    for k, entries in spans[0].items():
        for (a,b), inward in entries.items():
            for (c,d), outward in spans[1].get(k, {}).items():
                common = dl.overlap(a,b,c,d)
                if common and (b-a)*(d-c)<0:
                    report(k,k,common*2,inward,outward,True)
            for j, extents in geo.detail(k)[0].items():
                for (c,d), outward in spans[1].get(j, {}).items():
                    for e,f,g,h in extents:
                        cut, cut2 = dl.overlap(a,b,e,f), dl.overlap(c,d,g,h)
                        if cut and cut2:
                            report(k,j,cut+cut2,inward,outward,False)
                            break
    hits.sort(key=lambda r:(not r['signals'],not r['opposing'],r['track']))
    return hits, posts


def inspect(raw, yard):
    routes = ls.read_routes(raw)
    ls.check(yard in routes and routes[yard].depot, '请选择车辆段线路。')
    schedules = [a for a in sr.read_schedule_assignments(raw) if yard in a.line_ids]
    served = {k for a in schedules for k in a.line_ids if k in routes and not routes[k].depot}
    ls.check(served, '没有找到与该车辆段共同配车的客运线路。')
    rows = list(routes.values())
    templates, skipped = {}, []
    for route, end in zip(rows, [r.start for r in rows[1:]]+[ls._registry(raw,5)[0]]):
        if hex(route.id) in served:
            try:
                templates[hex(route.id)] = extension.decode(raw, route, end)['stops']
            except (ValueError, IndexError):
                skipped.append(route.name)
    ls.check(templates, '没有可核对停靠股道的对称往返线路。')
    net = pl.Network(raw)
    depot = routes[yard].station
    ls.check(depot and depot.id in net.groups, '未确认车辆段的唯一车站对象。')
    tracks = {k:v['number'] for k,v in net.groups[depot.id].items() if v['built']}
    ls.check(tracks, '未找到已建成的库位。')
    _, signal_rows, _, _ = dl.read_objects(raw)
    signals = defaultdict(list)
    for sid,s in signal_rows.items():
        signals[s.track].append((sid,s))
    # Union of the depot approach areas, including large yards.
    center = net.nodes[next(iter(tracks))]
    reach = RADIUS + max(pl.gap(center,net.nodes[k]) for k in tracks)
    nearby = {k for k,v in net.nodes.items() if pl.gap(center,v) <= reach}
    nearby = {k for k in nearby if any(pl.gap(net.nodes[k],net.nodes[t]) <= RADIUS for t in tracks)}
    used = [defaultdict(lambda:defaultdict(set)) for _ in range(2)]
    endpoints, legs, limited = [], [], False
    cache = {}
    for key, stops in templates.items():
        if not all(t['front'] in net.nodes and not net.nodes[t['front']].state_code
                   and net.station.get(t['front']) == t['station'] for t in stops):
            skipped.append(routes[key].name)
            continue
        for a,b in zip(stops, stops[1:]+stops[:1]):
            link = a['front'], b['front']
            if link not in cache:
                found, cap = paths(net, signals, link[0], {link[1]})
                limited |= cap
                cache[link] = link[1] in found
            legs.append(dict(line=routes[key].name, start=net.headers[a['station']].name,
                             end=net.headers[b['station']].name, ok=cache[link]))
        for stop in (stops[0], stops[len(stops)//2]):
            front = stop['front']
            for direction in (0, 1):
                found, cap = paths(net, signals, front, tracks, reverse=bool(direction))
                limited |= cap
                index = len(endpoints)
                endpoints.append(dict(line=routes[key].name, id=key, terminal=net.headers[stop['station']].name,
                                      front=hex(front), outbound=bool(direction), reached=len(found),
                                      missing=sorted(tracks[t] for t in tracks.keys()-found.keys())))
                for seq in found.values():
                    for k,a,b in route_spans(net,seq,nearby):
                        used[direction][k][a,b].add(index)
    ls.check(endpoints, '未能验证端点股道与车站的关联。')
    hits, posts = risks(net.geo, signals, used)
    return dict(yard=routes[yard].name, positions=len(tracks), fleet=len({k for a in schedules for k in a.train_ids}),
                endpoints=endpoints, legs=len(legs), missing=[x for x in legs if not x['ok']],
                skipped=skipped, conflicts=hits, posts=len(posts), limited=limited, radius=RADIUS)
