"""Read-only signal-wait analysis for NIMBY Rails 1.20.4 / 1.20.5.

Motion, track and signal IDs are full generation-bearing IDs. A wait edge
requires a stationary train at an explicit waiting signal AND an intersecting
body on its next route. This is a snapshot, not the game's reservation engine.
"""
from __future__ import annotations

import math
import re
import struct
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone

import toolkit_binary as binary
from toolkit_coordedit import registered_stations, lonlat_to_mercator, mercator_to_lonlat
from toolkit_linestyle import Reader, _registry
from toolkit_savereader import _try_uv, read_track_nodes
from toolkit_workspace import fingerprint, read_save

TRACK = re.compile(rb'[\x80-\xff]{7}\x01')
SIGNAL = re.compile(rb'[\x80-\xff]{7}\x08')


def slot(ident):
    return (ident >> 16) & 0xffffffff


def encode(ident):
    return binary.uvarint(ident * 2)


def ident_at(raw, pos, kind):
    pair = _try_uv(raw, pos, 8)
    if pair and pair[1] == pos+8 and not pair[0] & 1 and pair[0] >> 49 == kind:
        return pair[0] >> 1


@dataclass(frozen=True)
class Signal:
    track: int
    at: float
    direction: int
    kind: int
    name: str = ''
    special: bool = False


@dataclass
class Train:
    ident: int
    name: str
    track: int
    at: float
    direction: int
    speed: float
    length: float | None
    behind: list
    route: list
    wait: int | None
    tail_end: int | None = None


def records(raw, start, ids, limit):
    """Split consecutive records in registry order, never scan past limit."""
    for i, ident in enumerate(ids):
        if not raw.startswith(encode(ident), start):
            raise ValueError
        end = limit
        if i+1 < len(ids):
            end = raw.find(encode(ids[i+1]), start+8, min(limit, start+1024*1024))
            if end < 0:
                raise ValueError
        yield ident, raw[start:min(end, start+1048576)]
        start = end


def signal_record(rec):
    # Named signals have variable-length UTF-8 labels. The optional symbol
    # precedes the track ID. Trailing tag lists require in-game confirmation.
    rd = Reader(rec, 8)
    rd.num(1)
    name = rd.text()
    kind = rd.num(10)
    rd.num()
    track = rd.ident(1)
    at, direction, side = struct.unpack_from('<dbb', rec, rd.pos)
    if not track or not 0 <= at <= 1 or direction not in (-1, 0, 1) or side not in (-1, 1):
        raise ValueError
    return Signal(track, at, direction, kind, name, len(rec) != rd.pos+21)


def route_ids(rec, start, track):
    # Only count-prefixed contiguous vectors, never isolated track references.
    chains = []
    for match in re.finditer(rb'(?:[\x80-\xff]{7}\x01){2,}', rec[start:]):
        offset = start + match.start()
        n = len(match[0]) // 8
        count = binary.uvarint(n)
        if n > 65536 or rec[offset-len(count):offset] != count:
            continue
        ids = [ident_at(rec, offset+8*i, 1) for i in range(n)]
        if None not in ids and track in ids:
            chains.append(ids)
    return chains[0] if len(chains) == 1 else []


def read_motion(rec, ident, name, signals):
    # Each train header is followed by its vehicle count and the first car's
    # model, train ID and ordinal. Bound the last record separately.
    r = Reader(rec, 8)
    cars = r.num(1024)
    if not cars:
        return
    r.num()
    if r.ident(5) != ident or r.num() != 0:
        raise ValueError
    for marker in TRACK.finditer(rec, r.pos):
        a = marker.start()
        if a < 80 or rec[a-2:a] != b'\x00\x01' or a+28 > len(rec):
            continue
        track = ident_at(rec, a, 1)
        if not track:
            continue
        at, direction, flag, speed = struct.unpack_from('<dbbd', rec, a+8)
        if not (0 <= at <= 1 and direction in (-1, 1) and flag in (-1, 1) and 0 <= speed <= 1000):
            continue
        r.pos = a+27
        behind = []
        tail_end = None
        for _ in range(r.num(4096)):
            other = r.ident(1)
            flag = r.num(2)
            if not other or flag not in (1, 2):
                raise ValueError
            behind.append(other)
            tail_end = int(flag == 1)
        sizes = [le for j in range(a-78, a-62)
                 for le, width in [struct.unpack_from('<ff', rec, j)]
                 if 2 <= le <= 6000 and 1 <= width <= 6]
        wait = None
        if speed < .001:
            for match in SIGNAL.finditer(rec, r.pos):
                sid = ident_at(rec, match.start(), 8)
                sig = signals.get(sid)
                if (sig and sig.track == track and sig.kind == 8 and
                        sig.direction*direction < 0 and abs(sig.at-at) < 1e-5):
                    wait = sid
                    break
        return Train(ident, name, track, at, direction, speed,
                     sizes[0] if len(sizes) == 1 else None, behind,
                     route_ids(rec, r.pos, track) if wait else [], wait, tail_end)
    raise ValueError


def read_objects(raw):
    _, begin, train_ids = _registry(raw, 5)
    end, start, signal_ids = _registry(raw, 8)
    if begin >= end or not train_ids or not signal_ids:
        raise ValueError
    names = {}
    for ident, rec in records(raw, begin, train_ids, end):
        rd = Reader(rec, 8)
        rd.num()
        names[ident] = rd.text() or hex(ident)
    count = binary.uvarint(len(train_ids))
    motion = raw.find(count + encode(train_ids[0]), start)
    if motion < 0:
        raise ValueError
    signals = {}
    for ident, rec in records(raw, start, signal_ids, motion):
        signals[ident] = signal_record(rec)
    trains = {}
    skipped = 0
    for ident, rec in records(raw, motion+len(count), train_ids, len(raw)):
        try:
            train = read_motion(rec[:1048576], ident, names[ident], signals)
        except (ValueError, IndexError, struct.error):
            skipped += 1
            continue
        if train:
            trains[ident] = train
    if not trains and skipped:
        raise ValueError
    return trains, signals, skipped, len(names)


def daily_wait(raw, ident, today):
    """Optional daily whole-train signal-stop seconds. Never assign to one signal."""
    key = encode(ident)
    pos = raw.rfind(key)
    if pos < 0:
        return []
    rd = Reader(raw, pos+len(key))
    result = {}
    try:
        for _ in range(rd.num(4096)):
            code = rd.num()
            value, = struct.unpack_from('<d', raw, rd.pos)
            rd.pos += 8
            if code >> 48 != 5 or code & 65535 != 19:
                continue
            day = (code >> 16) & 0xffffffff
            # Per-tick accounting can straddle midnight by a few seconds.
            if not today-13 <= day <= today or day in result or not 0 <= value <= 86410:
                return []
            result[day] = round(min(value, 86400)/60, 1)
    except (ValueError, struct.error):
        return []
    return [[datetime.fromtimestamp(k*86400, timezone.utc).date().isoformat(), result[k]]
            for k in sorted(result)[-3:]]


class Geometry:
    """Use stored conflict extents, not visual crossings or whole-track occupancy."""
    def __init__(self, raw, nodes, signals):
        self.raw, self.nodes = raw, nodes
        self.ends = {}
        positions = sorted(n.position for n in nodes.values())
        self.ends.update(zip(positions, positions[1:]+[len(raw)]))
        self.posts = defaultdict(list)
        for sid, s in signals.items():
            if s.kind in (6, 8):
                self.posts[s.track].append((sid, s))
        self.details = {}
        self.lines = {}

    def detail(self, track):
        if track not in self.details:
            n = self.nodes[track]
            buf = self.raw[n.position:min(self.ends[n.position], n.position+65536)]
            crossings, links = defaultdict(list), {}
            for m in TRACK.finditer(buf, 24):
                p = m.start()
                k = ident_at(buf, p, 1)
                if not k or k not in self.nodes:
                    continue
                if buf[p-1] == 10 and p+40 <= len(buf):
                    spans = struct.unpack_from('<ffff', buf, p+24)
                    if all(-1e-5 <= x <= 1.00001 for x in spans):
                        crossings[k].append(spans)
                elif None in n.connections and p+17 <= len(buf):
                    at, end = struct.unpack_from('<db', buf, p+8)
                    if end in (1, 2) and 0 <= at <= 1:
                        links[k] = at
            self.details[track] = crossings, links
        return self.details[track]

    def connect(self, a, b):
        if a == b:
            raise ValueError
        joint = self.nodes[a].connections
        if b in joint and a in self.nodes[b].connections:
            return joint.index(b)
        if joint.count(None) == 1 and b in self.detail(a)[1]:
            return joint.index(None)
        return self.detail(b)[1][a]

    def xy(self, k):
        n = self.nodes[k]
        return lonlat_to_mercator(n.lon, n.lat)

    def line(self, k):
        if k not in self.lines:
            node = self.nodes[k]
            xy = self.xy(k)
            ends = [tuple((a+b)/2 for a,b in zip(xy, self.xy(q))) if q else xy
                    for q in node.connections]
            # Two well-separated turnout anchors give a better tangent near
            # asymmetric station throats than averaging the node positions.
            taps = sorted((self.detail(t)[1][k], self.xy(t)) for t in self.detail(k)[0]
                          if k in self.detail(t)[1])
            if len(taps) >= 2 and taps[-1][0]-taps[0][0] > .18:
                a, p = taps[0]
                b, q = taps[-1]
                guess = [tuple(x+(v-a)*(y-x)/(b-a) for x,y in zip(p,q)) for v in (0,1)]
                if .5 < math.dist(*guess)/max(.01, math.dist(*ends)) < 2:
                    ends = guess
            length = math.dist(*ends)*math.cos(math.radians(node.lat))
            if not .01 < length < 100000:
                raise ValueError
            self.lines[k] = (*ends, length)
        return self.lines[k]

    def point(self, k, at):
        a,b,_ = self.line(k)
        return [round(z, 6) for z in mercator_to_lonlat(*(x+at*(y-x) for x,y in zip(a,b)))]

    def body(self, v):
        if not v.length:
            return []
        remaining = v.length
        pos = v.at
        spans = []
        tracks = [v.track, *v.behind]
        for i,k in enumerate(tracks):
            end = self.connect(k, tracks[i+1]) if i+1 < len(tracks) else (
                int(v.direction < 0) if not i else v.tail_end)
            if end is None:
                raise ValueError
            if i == 0 and (end-pos)*v.direction > .00001:
                raise ValueError
            size = self.line(k)[2]
            reach = abs(end-pos)*size
            if reach >= remaining:
                spans.append((k, pos, pos+math.copysign(remaining/size, end-pos)))
                break
            spans.append((k, pos, end))
            remaining -= reach
            if i+1 < len(tracks):
                pos = self.connect(tracks[i+1], k)
        return spans

    def future(self, v):
        if v.route.count(v.track) != 1:
            return [], None
        i = v.route.index(v.track)
        pos, legs = v.at, []
        for j,k in enumerate(v.route[i:i+96], i):
            if j+1 < len(v.route):
                if k == v.route[j+1]:
                    break
                end = self.connect(k, v.route[j+1])
            else:
                if pos not in (0, 1):
                    break
                end = 1-pos
            if j == i and (end-pos)*v.direction < -.00001:
                return [], None
            stops = [(abs(s.at-pos), sid, s.at) for sid,s in self.posts[k]
                     if (s.kind == 6 or s.direction*(end-pos) < 0)
                     and min(pos,end)-1e-7 <= s.at <= max(pos,end)+1e-7
                     and sid != v.wait and abs(pos-s.at) > 1e-6]
            if stops:
                _, sid, at = min(stops)
                return legs+[(k, pos, at)], sid
            legs.append((k, pos, end))
            if j+1 < len(v.route) and v.route[j+1] != k:
                pos = self.connect(v.route[j+1], k)
        return legs, None


def overlap(a, b, c, d):
    lo, hi = max(min(a, b), min(c, d)), min(max(a, b), max(c, d))
    return (lo, hi) if hi-lo > 1e-6 else None


def conflicts(g, ident, legs, occupied):
    """Keep the earliest obstruction per train along the candidate path."""
    hits = {}
    distance = 0.
    for index, (k, a, b) in enumerate(legs):
        size = g.line(k)[2]
        for j, spans in [(k, None), *g.detail(k)[0].items()]:
            for other, c, d in occupied.get(j, ()):
                if other == ident:
                    continue
                for e, f, h, m in spans or [(c, d, c, d)]:
                    cut = overlap(a, b, e, f)
                    if not cut or not overlap(c, d, h, m):
                        continue
                    along = distance + min(abs(a-x) for x in cut)*size
                    if other in hits and hits[other]['distance'] <= along:
                        continue
                    hits[other] = dict(target=hex(other), track=hex(k), target_track=hex(j), leg=index,
                                       point=g.point(k, sum(cut)/2), distance=round(along, 1),
                                       meters=round((cut[1]-cut[0])*size, 1) if j == k else None)
        distance += abs(a-b)*size
    return sorted(hits.values(), key=lambda h: h['distance'])


def group_cases(rows):
    """Iterative SCC search. Followers and moving blockers cannot join a loop."""
    graph = {k: [h['target'] for h in v['hits'] if rows[h['target']]['wait']]
             for k, v in rows.items() if v['wait']}
    reverse = defaultdict(list)
    for k, targets in graph.items():
        for t in targets:
            reverse[t].append(k)
    seen, order = set(), []
    for k in graph:
        stack = [(k, False)]
        while stack:
            v, done = stack.pop()
            if done:
                order.append(v)
            elif v not in seen:
                seen.add(v)
                stack.append((v, True))
                stack.extend((t, False) for t in graph[v])
    cases = []
    seen.clear()
    for k in reversed(order):
        if k in seen:
            continue
        component, stack = set(), [k]
        while stack:
            v = stack.pop()
            if v not in seen:
                seen.add(v)
                component.add(v)
                stack.extend(reverse[v])
        if len(component) > 1:
            # Start at a short shared overlap, often the best place to inspect.
            def priority(v):
                return min((h['meters'] for h in rows[v]['hits']
                            if h['target'] in component and h['meters'] is not None),
                           default=math.inf), v
            ids, stack = [], [min(component, key=priority)]
            while stack:
                v = stack.pop()
                if v in component:
                    component.remove(v)
                    ids.append(v)
                    stack.extend(reversed(graph[v]))
            cases.append(dict(kind='cycle', ids=ids))
        else:
            cases.append(dict(kind='queue' if rows[k]['hits'] else 'unknown', ids=[k]))
    return sorted(cases, key=lambda c: (('cycle','queue','unknown').index(c['kind']),
                                        -len(c['ids']), rows[c['ids'][0]]['name']))


def analyze(g, trains, signals, stations, today):
    routes, ends, bodies = {}, {}, {}
    occupied = defaultdict(list)
    targets = set()
    waiters = [k for k,t in trains.items() if t.wait]
    for key in waiters:
        try:
            legs, end = g.future(trains[key])
            for k, a, b in legs:
                g.line(k)
                targets.add(k)
                targets.update(g.detail(k)[0])
            routes[key], ends[key] = legs, end
        except (KeyError, ValueError, IndexError, struct.error):
            routes[key], ends[key] = [], None
    incomplete = 0
    for key, train in trains.items():
        if not train.wait and train.track not in targets and targets.isdisjoint(train.behind):
            continue
        try:
            spans = g.body(train)
        except (KeyError, ValueError, IndexError, struct.error):
            spans = []
        if not spans:
            incomplete += 1
        bodies[key] = spans
        for k, a, b in spans:
            occupied[k].append((key, a, b))

    def post(sid):
        if sid is None:
            return None
        s = signals[sid]
        return dict(id=hex(sid), slot=slot(sid), name=s.name, kind=s.kind,
                    track=hex(s.track), special=s.special)

    def points(legs):
        if not legs:
            return []
        return [g.point(k, a) for k,a,_ in legs] + [g.point(legs[-1][0], legs[-1][2])]

    rows = {}
    relevant = dict.fromkeys(waiters)
    hits = {}
    for k in waiters:
        hits[k] = conflicts(g, k, routes[k], occupied)
        for hit in hits[k]:
            relevant[int(hit['target'], 16)] = None
    for k in relevant:
        t = trains[k]
        try:
            point = g.point(t.track, t.at)
        except (KeyError, ValueError, IndexError, struct.error):
            point = None
        nearby = None
        if point and stations:
            x, y = point
            scale = math.cos(math.radians(y))
            dist, name = min((math.hypot((s.lon-x)*scale, s.lat-y)*111320, s.name)
                             for s in stations)
            if dist < 10000:
                nearby = dict(name=name, meters=round(dist))
        rows[hex(k)] = dict(name=t.name, wait=post(t.wait), end=post(ends.get(k)),
                            point=point, near=nearby, moving=t.speed >= .001,
                            length=round(t.length, 1) if t.length else None,
                            body=points(bodies[k])[::-1], ahead=points(routes.get(k)),
                            hits=hits.get(k, []), daily=[])
    cases = group_cases(rows)
    # Bound optional accounting searches on very large networks.
    for key in [i for c in cases for i in c['ids']][:64]:
        rows[key]['daily'] = daily_wait(g.raw, int(key,16), today)
    return dict(trains=rows, cases=cases, incomplete=incomplete, waiting=len(waiters))


def diagnose(path, progress=lambda *_: None):
    mark, header, raw, _ = read_save(path)
    info = binary.save_version_info(header)
    if info['status'] != 'supported' or header[:12] not in binary.MODERN_SAVE_PREFIXES:
        raise ValueError('死锁排查目前仅支持 1.20.4 / 1.20.5 格式的游戏存档。')
    progress(20, '正在核对列车位置和信号记录…')
    try:
        trains, signals, skipped, count = read_objects(raw)
    except (ValueError, IndexError, struct.error) as exc:
        raise ValueError('无法核对列车或信号记录。请选用含已部署列车和信号的存档。') from exc
    today = int.from_bytes(header[20:28], 'little')//86400
    result = dict(trains={}, cases=[], incomplete=0, waiting=0)
    if any(t.wait for t in trains.values()):
        progress(45, '正在读取轨道连接和交叉范围…')
        nodes = read_track_nodes(raw)
        try:
            stations = registered_stations(raw)
        except (ValueError, IndexError, struct.error):
            stations = []
        progress(80, '正在比对车身占用和待走进路…')
        result = analyze(Geometry(raw, nodes, signals), trains, signals, stations, today)
    if fingerprint(path) != mark:
        raise ValueError('文件已改变，请重新检查')
    return dict(result, total=count, located=len(trains), skipped=skipped,
                signals=len(signals), fingerprint=mark, save=str(path))
