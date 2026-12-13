"""JSON-free network reader: parse the rail network straight from a save file.

Reads stations (id/name/coords), lines (id/name/code/color/ordered stops) and
signal/switch nodes (id/coords) directly from the decompressed object stream,
without needing the game's JSON export. Read-only.

Object type codes (top hex nibble of an id):
  1 Track   2 Station   3 Signal/switch node   4 Line
  5 Train   6 Schedule  7 script-ext def       8 script-ext binding
"""
from __future__ import annotations

import re
import struct
from dataclasses import dataclass, field
from pathlib import Path

from toolkit_binary import Zstd, save_snapshot, uvarint
from toolkit_coordedit import (
    StationRecord,
    lonlat_to_mercator,
    mercator_to_lonlat,
    read_stations_from_raw,
)

TYPE_TRACK = 0x1
TYPE_STATION = 0x2
TYPE_SIGNAL = 0x3
TYPE_LINE = 0x4
TYPE_TRAIN = 0x5
TYPE_SCHEDULE = 0x6
_HI = {0x40, 0x41, 0xC0, 0xC1}


def _try_uv(raw: bytes, off: int, mx: int = 10):
    val = 0
    shift = 0
    for k in range(mx):
        if off + k >= len(raw):
            return None
        b = raw[off + k]
        val |= (b & 0x7F) << shift
        if b < 0x80:
            return val, off + k + 1
        shift += 7
    return None


def _read_name(raw: bytes, off: int, mn: int = 1, mx: int = 90, *, multiline=False):
    r = _try_uv(raw, off)
    if not r:
        return None
    n, after = r
    if not (mn <= n <= mx) or after + n > len(raw):
        return None
    try:
        text = raw[after:after + n].decode("utf-8")
    except UnicodeDecodeError:
        return None
    allowed = "\t\r\n" if multiline else "\t"
    if any(ord(c) < 0x20 and c not in allowed for c in text):
        return None
    return text, after + n


def _is_id(raw: bytes, i: int, nibbles: set[int]):
    r = _try_uv(raw, i)
    if not r:
        return None
    val, nxt = r
    if (val & 1) or (nxt - i < 7):
        return None
    ident = val >> 1
    # Real object ids are laid out type<<48 | major_index<<16 | small_subindex.
    # The sub-index (low 16 bits) is always tiny in practice (<=0x8 across every
    # class in real saves); a large value means we matched noise, not a real id.
    if (ident & 0xFFFF) > 0x100:
        return None
    if (ident >> 48) in nibbles and (ident & ((1 << 48) - 1)) != 0:
        return ident, nxt
    return None


def _uvarint_ending_at(raw: bytes, pos: int):
    if pos <= 0 or raw[pos - 1] & 0x80:
        return None
    start = pos - 1
    while start > 0 and raw[start - 1] & 0x80:
        start -= 1
    r = _try_uv(raw, start)
    if r and r[1] == pos:
        return r[0]
    return None


@dataclass
class LineRecord:
    id: str
    name: str
    code: str | None
    color: str | None
    stops: list[str] = field(default_factory=list)  # ordered station id hex
    tags: list[str] | None = None  # None = unknown, [] = verified untagged


@dataclass
class SignalRecord:
    id: str
    lon: float
    lat: float


@dataclass
class TrainRecord:
    id: str
    name: str
    code: str | None = None


@dataclass
class ScheduleRecord:
    id: str
    name: str
    color: str | None
    stop_count: int  # >=2 means it also carries a drawable route template


def _name_after_id(raw: bytes, end: int, skip: int = 2, *, schedule=False):
    """Read the record name, tolerating a few optional uvarint fields after the id.

    Two record variants exist: ``[id][namelen][name]`` (most objects) and
    ``[id][extra uvarint field][namelen][name]`` (e.g. some schedules). Try the
    name directly first, then skip up to ``skip`` leading uvarint fields.
    """
    p = end
    for _ in range(skip + 1):
        nm = _read_name(raw, p, mn=2, mx=2048 if schedule else 80, multiline=schedule)
        if nm:
            return nm
        r = _try_uv(raw, p)
        if not r or r[1] == p:
            break
        p = r[1]
    return None


def _find_name_records(raw: bytes, type_nibble: int, *, unique=True):
    recs = []
    seen: set[int] = set()
    n = len(raw)
    i = 0
    marker = bytes([type_nibble])
    while i < n - 12:
        pos = raw.find(marker, i + 7, n - 5)
        if pos < 0:
            break
        i = pos - 7
        r = _is_id(raw, i, {type_nibble})
        if r:
            ident, end = r
            nm = _name_after_id(raw, end, schedule=type_nibble == TYPE_SCHEDULE)
            if nm and (not unique or ident not in seen):
                seen.add(ident)
                recs.append((i, ident, nm[0], nm[1]))
                i = end
                continue
        i += 1
    recs.sort()
    return recs


def _collect_stops(raw: bytes, color_end: int, end: int) -> list[int]:
    first_id_pos = None
    i = color_end
    while i < end:
        if _is_id(raw, i, {TYPE_TRACK, TYPE_STATION}):
            first_id_pos = i
            break
        i += 1
    if first_id_pos is None:
        return []
    count = _uvarint_ending_at(raw, first_id_pos)
    stops: list[int] = []
    i = first_id_pos
    while i < end and (count is None or len(stops) < count):
        # A waypoint may have no Station ID. Keep the slot so subsequent
        # times and selector indices still point at the correct stations.
        if (raw.startswith(b'\x00\x01\x01\x00\x00', i)
                and i + 13 <= end and _is_id(raw, i + 5, {TYPE_TRACK})
                and i > first_id_pos and raw[i - 1] < 0x80
                and _uvarint_ending_at(raw, i) and count is not None):
            stops.append(0)
            i += 5
            continue
        r = _is_id(raw, i, {TYPE_STATION})
        if r:
            ident, nxt = r
            if not stops or stops[-1] != ident:
                stops.append(ident)
            i = nxt
            continue
        r2 = _try_uv(raw, i)
        i = r2[1] if r2 else i + 1
    return stops


def _operating_header(raw: bytes, name_end: int):
    """Schedule config, distinct from the similarly named physical route."""
    code = _read_name(raw, name_end, 0, 255)
    color = _try_uv(raw, code[1]) if code else None
    if not color or color[0] > 0xffffffff or raw[color[1]:color[1]+1] not in (b'\0', b'\1'):
        return None
    tags = _try_uv(raw, color[1] + 1)
    if not tags or tags[0] > 256:
        return None
    p = tags[1]
    for _ in range(tags[0]):
        tag = _try_uv(raw, p)
        if not tag or not tag[0] or tag[0] & 1:
            return None
        p = tag[1]
    if raw[p:p+1] != b'\x02':
        return None
    owner = _try_uv(raw, p + 1)
    if not owner or owner[0] & 1 or (owner[0] and (owner[0] >> 49 != TYPE_LINE or not owner[0] & ((1 << 49) - 1))):
        return None
    # The list header comes in two observed variants. Match the full pair.
    p = owner[1]
    if raw.startswith(b'\x0c\x00', p):
        p += 2
    elif raw.startswith(b'\xa0\xfa\x03\x02', p):
        p += 4
    else:
        return None
    lists = _try_uv(raw, p)
    if not lists or not 1 <= lists[0] <= 256:
        return None
    return owner[0] >> 1, lists[0], lists[1]


ROUTE_FLAGS = frozenset(bytes.fromhex(x) for x in (
    '010001', '010401', '010000', '000000', '000001', '010201', '010400',
))


def _route_color(raw: bytes, cur: int):
    # Branch templates carry a UTF-8 suffix between code and color.
    suffix = _read_name(raw, cur, mn=0, mx=255)
    value = _try_uv(raw, suffix[1]) if suffix else None
    if value and value[0] <= 0xffffffff and bytes(raw[value[1]:value[1]+3]) in ROUTE_FLAGS:
        return value
    if cur < len(raw) and raw[cur] == 0:
        return _try_uv(raw, cur + 1) or (None, cur)
    return None, cur


def read_lines_from_raw(raw: bytes, *, map_metadata=False) -> list[LineRecord]:
    """Lines are stored on the name-bearing (Schedule, 0x6) records with stops."""
    recs = _find_name_records(raw, TYPE_SCHEDULE)
    if map_metadata:
        from toolkit_linestyle import map_route_fields
    starts = [r[0] for r in recs]
    out: list[LineRecord] = []
    for idx, (start, ident, name, name_end) in enumerate(recs):
        end = starts[idx + 1] if idx + 1 < len(starts) else len(raw)
        cur = name_end
        code = None
        tags = None
        cr = _read_name(raw, cur, mn=0, mx=40)
        if cr:
            code, cur = cr
        if _operating_header(raw, name_end):
            code, cur = _read_name(raw, name_end, mn=0, mx=255)
            color, _ = _try_uv(raw, cur)
            stops = []
        else:
            color, color_end = _route_color(raw, cur)
            if map_metadata:
                # Match the actual record offset, never the display name or list order.
                # Legacy templates can still draw when this header is unknown.
                try:
                    fields = map_route_fields(raw, start, end)
                except ValueError:
                    pass
                else:
                    if fields[:2] == (ident, name):
                        code, color, tags, color_end = fields[2:]
            stops = _collect_stops(raw, color_end, end)
        out.append(LineRecord(
            id=hex(ident), name=name, code=code,
            color=("0x%08x" % color) if color else None,
            stops=[hex(s) for s in stops], tags=tags,
        ))
    return out


@dataclass
class TimetableStop:
    station_id: str
    arrival: int  # cumulative seconds from run start
    departure: int
    minimum_dwell: float | None = None


@dataclass
class TimetableRecord:
    id: str
    name: str
    color: str | None
    cycle_seconds: int  # includes a verified last-to-first run when present
    stops: list[TimetableStop] = field(default_factory=list)
    minimum_seconds: float | None = None


# A complete route stores an indexed timing block for every stop, including
# the origin and pass-through waypoints. The two preceding bytes are flags.
_LEG_HEADER = re.compile(rb'(?=[\x00\x01]\x01([\x00-\x7f]|[\x80-\xff][\x01-\x7f])[\x00\x01])')


def _indexed_stop_fields(raw, start, end, count):
    """Return only a unique, ordered list of all indices and their settings."""
    if not 2 <= count <= 8192:
        return []
    rows = []
    previous = 0
    for match in _LEG_HEADER.finditer(raw, start, end):
        idx, p = _try_uv(raw, match.start(1), 2)
        if idx & 1 or idx >= count * 2:
            continue
        p += 1
        values = []
        for _ in range(4):
            pair = _try_uv(raw, p, 4)
            if not pair or pair[1] > end or pair[1] - p != len(uvarint(pair[0])):
                break
            values.append(pair[0])
            p = pair[1]
        if len(values) != 4 or p + 16 >= end:
            continue
        leg, arrival, departure, delta = values
        if (any(t & 1 for t in values) or not 0 <= arrival <= departure < 10**7
                or departure - arrival > 172800 or max(leg, delta) >= 10**7):
            continue
        distance, speed, mode, scale, reserved, flag, override = struct.unpack_from('<ffBfBBB', raw, p)
        if not (0 <= distance < 2000000 and 0.5 < speed < 1500 and mode in (0, 2)
                and 0 <= scale < 1500 and not reserved and flag in (0, 1) and override in (0, 2)):
            continue
        dwell = _try_uv(raw, p + 16, 3)
        if (not dwell or dwell[0] > 172800 or dwell[1] > end
                or dwell[1] - p - 16 != len(uvarint(dwell[0]))):
            continue
        if (idx != len(rows) * 2 or (not idx and arrival)
                or (departure and arrival < previous) or (rows and match.start() < rows[-1][3][1])):
            return []
        rows.append((arrival // 2, departure // 2, p, dwell))
        if departure:
            previous = departure
    return rows if len(rows) == count else []


def _cycle_summary(raw, rows, last_station, end):
    """Match both redundant totals and the incoming leg on stop zero."""
    if not rows:
        return None
    p = rows[-1][3][1]
    def take():
        nonlocal p
        item = _try_uv(raw, p) if p < end else None
        if not item or item[1] > end or raw[p:item[1]] != uvarint(item[0]):
            raise ValueError
        value, p = item
        return value
    try:
        if take() or take() or take() <= 0 or take() != 2 * last_station:
            return None
        if [take() for _ in range(4)] != [1, 1, 0, 0]:
            return None
        a, b, base, open_run, cycle, last = [take() for _ in range(6)]
    except ValueError:
        return None
    closing = cycle - last
    _, dep, pos, (minimum, _) = rows[0]
    if (a or b or last != 2*rows[-1][1] or closing != base-open_run or
            closing % 2 or not 0 <= closing < 10**7 or 2*dep < minimum or base > cycle):
        return None
    header = b''.join(map(uvarint, (0, 1, closing, 0, 2*dep, 2*dep-minimum)))
    if raw[pos-len(header):pos] == header:
        return cycle//2, closing//2, p, base/2
    return None


def _manual_leg(raw, flag, after_times, end):
    # Mode 0 instead of 1 also appears on legs with manual stop settings.
    # Require the complete neighboring distance/speed/settings signature so
    # that an arbitrary zero byte cannot manufacture a timed stop.
    if raw[flag] != 0:
        return False
    delta = _try_uv(raw, after_times)
    if not delta or delta[1] + 16 >= end:
        return False
    p = delta[1]
    distance, speed = struct.unpack_from('<ff', raw, p)
    return (1 < distance < 2_000_000 and 0.5 < speed < 1500
            and raw[p+8:p+16] in (bytes(8), bytes.fromhex('000000803f000000'),
                                  bytes.fromhex('000000803f000002')))


def _extract_stop_times(raw: bytes, start: int, end: int, max_stops: int):
    """Per-stop cumulative (arrival, departure) seconds from a route template.

    Each stop is stored as ``<idx=2k> 01 <leg*2> <arr*2> <dep*2> …`` where the
    counter idx increments by 2 and all times are in half-second units (value =
    seconds * 2). Validated exact-to-the-second against exports on 32/37 routes
    (regional + metro). The walk is bounded by ``max_stops`` so it never bleeds
    into the next line's template, which follows immediately in memory.
    """
    times: list[tuple[int, int]] = []
    first_leg = None
    i = start
    expected = 2
    prev_dep = -1
    want = max_stops - 1 if max_stops else None  # origin stop is prepended
    while i < end - 4:
        if want is not None and len(times) >= want:
            break
        r = _try_uv(raw, i)
        if not r:
            i += 1
            continue
        val, nxt = r
        if val == expected and nxt < end and raw[nxt] in (0, 1):
            p = nxt + 1
            trip = []
            ok = True
            for _ in range(3):
                rr = _try_uv(raw, p)
                if not rr:
                    ok = False
                    break
                trip.append(rr[0])
                p = rr[1]
            if ok and p <= end and (raw[nxt] == 1 or _manual_leg(raw, nxt, p, end)):
                leg2, arr2, dep2 = trip
                # Skipped stops have no times. Retain their station positions
                # without resetting the previous scheduled departure.
                if times and leg2 == arr2 == dep2 == 0 and raw[p:p+1] == b'\0':
                    times.append((0, 0))
                    expected += 2
                    i = p
                    continue
                if (arr2 % 2 == 0 and dep2 % 2 == 0 and 0 <= dep2 - arr2 <= 3600
                        and arr2 // 2 > prev_dep - 1 and dep2 < 10 ** 7):
                    if first_leg is None:
                        first_leg = leg2 // 2
                    times.append((arr2 // 2, dep2 // 2))
                    prev_dep = dep2 // 2
                    expected += 2
                    i = p
                    continue
        i = nxt
    if times and first_leg is not None:
        origin_dep = times[0][0] - first_leg  # arr1 - leg1 == origin dwell end
        if origin_dep >= 0:
            times.insert(0, (0, origin_dep))
    return times


def read_line_timetables(raw: bytes) -> list[TimetableRecord]:
    """JSON-free per-line timetable: ordered stops with relative arr/dep + cycle.

    The timing template lives on the *route* object (e.g. ``TTC Yonge–University``,
    ``GO Kitchener Line``), not on the *service* schedule (``TTC Line 1 Daily``).
    ``cycle_seconds`` is the full one-run duration (time moving + dwelling); the
    per-train dispatch interval additionally includes turnaround/layover.
    """
    recs = _find_name_records(raw, TYPE_SCHEDULE)
    starts = [r[0] for r in recs]
    out: list[TimetableRecord] = []
    for idx, (start, ident, name, name_end) in enumerate(recs):
        end = starts[idx + 1] if idx + 1 < len(starts) else len(raw)
        cur = name_end
        cr = _read_name(raw, cur, mn=0, mx=40)
        if cr:
            _code, cur = cr
        color, color_end = _route_color(raw, cur)
        if _operating_header(raw, name_end):
            continue
        stops = _collect_stops(raw, color_end, end)
        if len(stops) < 2:
            continue
        indexed = _indexed_stop_fields(raw, color_end, end, len(stops))
        times = ([(arr, dep) for arr, dep, _, _ in indexed] if indexed else
                 _extract_stop_times(raw, name_end, end, max_stops=len(stops)))
        m = min(len(stops), len(times))
        stop_recs = [TimetableStop(station_id=hex(stops[k]),
                                   arrival=times[k][0], departure=times[k][1])
                     for k in range(m)]
        # Never turn the first few stops of an incomplete template into a cycle.
        cycle = times[m - 1][1] if m and m == len(stops) else 0
        summary = _cycle_summary(raw, indexed, stops[-1], end)
        if summary:
            cycle = summary[0]
            for stop, (_, _, pos, (half, _)) in zip(stop_recs, indexed):
                if raw[pos+15] == 2 and half <= 2*(stop.departure-stop.arrival):
                    stop.minimum_dwell = half / 2
        out.append(TimetableRecord(
            id=hex(ident), name=name,
            color=("0x%08x" % color) if color else None,
            cycle_seconds=cycle, stops=stop_recs, minimum_seconds=summary[3] if summary else None,
        ))
    return out


@dataclass
class TagRecord:
    id: str
    name: str
    parent: str  # "0x0" for a top-level category


def _tag_at(raw: bytes, q: int, max_name=40):
    """Parse a tag body ``[id*2][id*2][parent*2][namelen][name]`` at offset q.

    Tag ids are small integers (not the ``type<<48`` object ids); the id is
    written twice, then the parent id, all doubled (LSB parity marker).
    """
    a = _try_uv(raw, q)
    if not a or a[0] == 0 or a[0] % 2:
        return None
    id1, p = a
    b = _try_uv(raw, p)
    if not b or b[0] != id1:
        return None
    p = b[1]
    c = _try_uv(raw, p)
    if not c or c[0] % 2:
        return None
    par, p = c
    nm = _read_name(raw, p, mn=1, mx=max_name)
    if not nm:
        return None
    return id1 // 2, par // 2, nm[0], nm[1]


def read_tags_from_raw(raw: bytes, *, max_name=40) -> list[TagRecord]:
    """Hierarchical tag taxonomy (train purpose / gauge / power / …).

    Definitions sit in one cluster. Some have three zero flag bytes after
    the marker and others have flag 1, category, zero. A few (first in a
    sub-group) lack the marker, so after locating the marker-anchored tags we
    sweep the bounded cluster for the ``[id][id][parent][name]`` body to pick up
    stragglers without risking false positives outside the tag region.
    Validated 64/64 (name + parent exact, 0 false positives) vs export.
    """
    MARK = b"\xff\xff\xff\xff\x0f"
    out: dict[int, TagRecord] = {}
    positions: list[int] = []
    n = len(raw)
    i = 0
    while True:
        p = raw.find(MARK, i)
        if p < 0:
            break
        i = p + 1
        q = p + 5
        if q + 3 >= n or raw[q + 2] != 0 or (raw[q] != 1 and raw[q:q+2] != bytes(2)):
            continue
        t = _tag_at(raw, q + 3, max_name)
        if t and 0 < t[0] < 0x80000:
            out.setdefault(t[0], TagRecord(id=hex(t[0]), name=t[2], parent=hex(t[1])))
            positions.append(p)
    if positions:
        lo = max(0, min(positions) - 500)
        hi = min(n, max(positions) + 500)
        j = lo
        while j < hi:
            t = _tag_at(raw, j, max_name)
            if t and 0 < t[0] < 0x80000 and t[0] not in out:
                out[t[0]] = TagRecord(id=hex(t[0]), name=t[2], parent=hex(t[1]))
                j = t[3]
                continue
            j += 1
    return list(out.values())


def read_signals_from_raw(raw: bytes) -> list[SignalRecord]:
    """Type 0x3 positioned nodes (signals / switches) carrying Mercator coords."""
    out: dict[int, SignalRecord] = {}
    n = len(raw)
    i = 0
    while i < n - 24:
        pos = raw.find(b"\x03", i + 7, n - 17)
        if pos < 0:
            break
        i = pos - 7
        r = _is_id(raw, i, {TYPE_SIGNAL})
        if r:
            ident, end = r
            found = None
            for k in range(0, 20):
                o = end + k
                if o + 16 <= n and raw[o + 7] in _HI and raw[o + 15] in _HI:
                    x = struct.unpack_from("<d", raw, o)[0]
                    y = struct.unpack_from("<d", raw, o + 8)[0]
                    if -2.1e7 < x < 2.1e7 and 1e5 < y < 2e7 and abs(x) > 1e4:
                        found = (x, y)
                        break
            if found and ident not in out:
                lon, lat = mercator_to_lonlat(*found)
                if -180 <= lon <= 180 and -85 <= lat <= 85:
                    out[ident] = SignalRecord(id=hex(ident), lon=lon, lat=lat)
            i = end
            continue
        i += 1
    return list(out.values())


def read_trains_from_raw(raw: bytes) -> list[TrainRecord]:
    """Train records: [id(0x5)][meta uvarint][namelen][name utf8]. Self-describing."""
    out: dict[int, TrainRecord] = {}
    n = len(raw)
    i = 0
    while i < n - 12:
        pos = raw.find(b"\x05", i + 7, n - 5)
        if pos < 0:
            break
        i = pos - 7
        r = _is_id(raw, i, {TYPE_TRAIN})
        if r:
            ident, end = r
            meta = _try_uv(raw, end)
            if meta:
                nm = _read_name(raw, meta[1], mn=1, mx=80)
                if nm and ident not in out:
                    short = _read_name(raw, nm[1], mn=0, mx=80)
                    out[ident] = TrainRecord(id=hex(ident), name=nm[0],
                                             code=short[0] if short else None)
                    i = meta[1]
                    continue
        i += 1
    return list(out.values())


@dataclass
class AssignmentRecord:
    schedule_id: str
    train_ids: list[str]
    shift_ids: list[str]
    count: int
    line_ids: list[str] = field(default_factory=list)  # Line(0x4) ids this schedule serves


def _train_id_runs(raw: bytes, start=0, end=None):
    """Yield (run_start, length, [ids]) for maximal runs of adjacent 0x5 train ids."""
    n = len(raw) if end is None else end
    i = start
    positions = []  # (start, ident, end)
    while i < n - 8:
        pos = raw.find(b"\x05", i + 7, n - 1)
        if pos < 0:
            break
        i = pos - 7
        r = _is_id(raw, i, {TYPE_TRAIN})
        if r:
            positions.append((i, r[0], r[1]))
            i = r[1]
            continue
        i += 1
    k = 0
    m = len(positions)
    while k < m:
        run = [positions[k]]
        j = k + 1
        while j < m and positions[j][0] == run[-1][2]:
            run.append(positions[j])
            j += 1
        yield run[0][0], len(run), [p[1] for p in run]
        k = j


def _shift_list_before(raw: bytes, count_pos: int, n: int):
    """Match [n][n uvarints] whose bytes end exactly at count_pos (train count byte)."""
    lo = max(0, count_pos - 2 - n * 5)
    for q in range(lo, count_pos):
        if raw[q] != n or (q and raw[q-1] & 0x80):
            continue
        j = q + 1
        vals = []
        ok = True
        for _ in range(n):
            r = _try_uv(raw, j)
            if not r or r[1] > count_pos:
                ok = False
                break
            vals.append(r[0])
            j = r[1]
        if ok and j == count_pos and len(set(vals)) == n and all(v > 0 and not v & 1 for v in vals):
            return [v >> 1 for v in vals]
    return None


def _partial_shift_list(raw: bytes, count_pos: int, train_ids: list[int]):
    """Accept surplus shifts only with matching repeated fleet and both maps."""
    n = len(train_ids)
    p = count_pos + 1 + 8 * n
    if not raw.startswith(raw[count_pos:p], p) or len(set(train_ids)) != n:
        return None
    p += 1 + 8 * n
    mappings = []
    for reverse in (False, True):
        if p >= len(raw) or raw[p] != n:
            return None
        p += 1
        table = {}
        for _ in train_ids:
            first = _try_uv(raw, p)
            second = _try_uv(raw, first[1]) if first else None
            if not second or (first[0] | second[0]) & 1:
                return None
            train, shift = (second[0], first[0]) if reverse else (first[0], second[0])
            table[train >> 1] = shift >> 1
            p = second[1]
        if set(table) != set(train_ids) or len(set(table.values())) != n:
            return None
        mappings.append(table)
    if mappings[0] != mappings[1]:
        return None
    assigned = set(mappings[0].values())
    candidates = []
    for start in range(max(0, count_pos - 1 - 5 * 127), count_pos):
        count = raw[start]
        if start and raw[start-1] & 0x80:
            continue
        if not n < count <= 127 or not count <= count_pos - start - 1 <= count * 5:
            continue
        p = start + 1
        shifts = []
        for _ in range(count):
            value = _try_uv(raw, p, 5)
            if not value or value[1] > count_pos or not value[0] or value[0] & 1:
                break
            shifts.append(value[0] >> 1)
            p = value[1]
        if p == count_pos and len(set(shifts)) == count and assigned.issubset(shifts):
            candidates.append(shifts)
    return candidates[0] if len(candidates) == 1 else None


def _line_ids_in(raw: bytes, start: int, end: int) -> list[str]:
    """Collect Line(0x4) ids appearing in ``[start, end)`` (a schedule config block).

    A service schedule's config block references the physical Line(s) it operates
    via ``02 <line_id 0x4>`` markers (right after name/color, before the shift/train
    tail). Validated 34/35 exact + 1 superset vs export run.line_id sets.
    """
    out: list[str] = []
    seen: set[int] = set()
    j = start
    while j < end - 8:
        if raw[j + 7] == TYPE_LINE:
            r = _is_id(raw, j, {TYPE_LINE})
            if r:
                if r[0] not in seen:
                    seen.add(r[0])
                    out.append(hex(r[0]))
                j = r[1]
                continue
        j += 1
    return out


def read_schedule_assignments(raw: bytes) -> list[AssignmentRecord]:
    """Reconstruct schedule -> (assigned trains, shifts, served lines) from config.

    Each schedule config block ends with a self-validating pair
    ``[M][M shift ids][N][N train ids]``. Train ids and shift ids are recovered as
    sets/counts. Surplus shifts require both assignment maps. The pairing is stored
    by creation order elsewhere and is not reconstructed here. The block also
    references the physical Line(0x4) ids the schedule serves (``line_ids``),
    validated 34/35 exact vs export run.line_id sets.
    """
    # All 0x6 id+name positions WITHOUT dedup: a schedule is defined twice (route
    # region and config region), and each train run must attach to the config-region
    # head that immediately precedes it.
    heads = _find_name_records(raw, TYPE_SCHEDULE, unique=False)
    if not heads:
        return []
    # The next table can contain unrelated vectors of train IDs. Never
    # attach those to the last timetable of a verified Schedule registry.
    from toolkit_linestyle import _registry
    begin, end = 0, len(raw)
    try:
        _, section, ids = _registry(raw, TYPE_SCHEDULE)
        limit = _registry(raw, 7)[0]
    except ValueError:
        pass
    else:
        if section < limit:
            begin, end = section, limit
            live = set(ids)
            heads = [h for h in heads if begin <= h[0] < end and h[1] in live]
    head_pos = [h[0] for h in heads]
    import bisect

    best: dict[int, AssignmentRecord] = {}
    for run_start, length, train_ids in _train_id_runs(raw, begin, end):
        if length < 1 or length > 127:
            continue
        count_pos = run_start - 1
        if count_pos < 0 or raw[count_pos] != length:
            continue
        shifts = _shift_list_before(raw, count_pos, length)
        if shifts is None:
            shifts = _partial_shift_list(raw, count_pos, train_ids)
        if shifts is None:
            continue
        idx = bisect.bisect_right(head_pos, run_start) - 1
        if idx < 0:
            continue
        sched_id = heads[idx][1]
        prev = best.get(sched_id)
        if prev is None or length > prev.count:
            best[sched_id] = AssignmentRecord(
                schedule_id=hex(sched_id),
                train_ids=[hex(t) for t in train_ids],
                shift_ids=[hex(s) for s in shifts],
                count=length,
                line_ids=_line_ids_in(raw, head_pos[idx], run_start),
            )
    return list(best.values())


def read_schedules_from_raw(raw: bytes) -> list[ScheduleRecord]:
    """Every Schedule (0x6) = timetable container: id + name + color.

    Schedules share the 0x6 name-record layout with route templates; those that
    also embed an ordered stop list (>=2 stops) are what gets drawn as a line on
    the map, while the rest are pure timetable containers referencing a route.
    """
    lines = read_lines_from_raw(raw)
    return [
        ScheduleRecord(id=ln.id, name=ln.name, color=ln.color, stop_count=len(ln.stops))
        for ln in lines
    ]


@dataclass
class TrackGeometry:
    node_count: int
    segment_count: int
    total_length_m: float
    # each segment is [lon1, lat1, lon2, lat2] — a real drawn track polyline edge
    segments: list[list[float]] = field(default_factory=list)
    nodes: list[list[float]] = field(default_factory=list)  # [lon, lat] per node
    level_counts: dict[int, int] = field(default_factory=dict)
    variant_counts: dict[int, int] = field(default_factory=dict)
    long_segment_count: int = 0
    max_segment_length_m: float = 0.0
    unresolved_connection_count: int = 0
    nonreciprocal_connection_count: int = 0
    distance_filtered_segment_count: int = 0
    duplicate_record_count: int = 0
    scan_bytes: int = 0


@dataclass(frozen=True)
class _TrackNode:
    ident: int
    lon: float
    lat: float
    connections: tuple[int | None, int | None]
    variant: int
    level_code: int
    direction: int
    heading: float
    tangent_scale: float
    position: int
    state_code: int = 0
    speed_limit_kmh: int = 0  # Zero leaves the game's automatic limit in effect.


def _haversine_m(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    import math
    r = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def track_definitions(raw: bytes) -> dict[int, dict]:
    """Decode this save's TrackKind table, never a global Workshop ID list.

    Each material has three structure profiles, six texture sets per profile
    and four typed references per set (including empty references). Textures
    can be supplied by any mod. A stale/disabled definition remains meaningful
    for existing geometry, but is not offered for new construction.
    """
    from toolkit_linestyle import Reader, check
    import math
    anchor = b'\x0ewaw_track_hs_1\x01\x02\nHigh speed'
    first = raw.rfind(anchor)
    if first < 0 or raw.find(anchor) != first:
        return {}
    meta = raw.rfind(b'\x04\x0ewaw_track_hs_1\nHigh speed', 0, first)
    limit = raw.find(b'\x1fwaw_internal_footprint_building\x01', first)
    if meta < 0 or limit < 0:
        return {}
    defaults = {2: 'waw_track_hs_1', 4: 'waw_track_tram_1', 6: 'waw_track_mid_1'}
    # Legacy minimal profiles end directly in a diamond texture. Never
    # search ahead for this suffix: some materials do not use diamonds.
    compact = b'\x06tracks\x1acommon/base_diamond_bp.png' + bytes(6)
    next_table = bytes(6) + struct.pack('<ff', 25.6, 1500.0)
    rd = Reader(raw, first)
    result, keys = {}, set()
    try:
        while rd.pos < limit:
            begin = rd.pos
            if result:
                rd.num()
                if raw.startswith(next_table, rd.pos):
                    break
                rd.pos = begin
            key = rd.text()
            key_end = rd.pos
            active = rd.num(1)
            variant = rd.num(16383)
            check(key and key not in keys and variant == 2 * (len(result) + 1))
            check(key == defaults.get(variant, key))
            title_start = rd.pos
            title = rd.text()
            check(title)
            signature = b'\x04' + raw[begin:key_end] + raw[title_start:rd.pos]
            declared = raw.find(signature, meta, first) >= 0
            rd.text()  # localization key
            profiles = []
            for flag in (0, 2, 4):
                check(rd.num() == flag)
                values = struct.unpack_from('<8d', raw, rd.pos)
                rd.pos += 64
                speed, width = values[:2]
                check(all(map(math.isfinite, values)) and 0 < speed < 10000 and 0 < width < 1000)
                profiles.append(round(speed * 3.6, 2))
                if raw.startswith(compact, rd.pos):
                    check(declared)
                    rd.pos += len(compact)
                    continue
                rd.num()
                for _ in range(5):
                    rd.num(1)
                for layer in range(0, 12, 2):
                    check(rd.num() == layer)
                    for _ in range(4):
                        check(rd.num() in (0, 2, 4))
                        rd.text()
                        rd.text()
            check(rd.pos <= limit and (variant > 6 or (declared and active)))
            keys.add(key)
            # Profiles are serialized as viaduct, ground, tunnel. Expose them
            # indexed by the node layer codes (ground=0, tunnel=1, bridge=2).
            speeds = [profiles[1], profiles[2], profiles[0]]
            result[variant] = dict(variant=variant, key=key, title=title, speeds=speeds,
                                   available=bool(active and declared))
    except (ValueError, IndexError, struct.error):
        return {}
    return result if len(result) >= 3 else {}


def _track_variants(raw: bytes) -> set[int]:
    return set(track_definitions(raw)) or {2, 4, 6}


def read_track_geometry(
    raw: bytes,
    max_segment_m: float | None = None,
    region_end: int | None = None,
    region_start: int = 0,
    include_planned: bool = False,
    _node_sink: dict | None = None,
    _nodes_only: bool = False,
) -> TrackGeometry | None:
    """Read the complete, JSON-free track graph from a decompressed save.

    Defaults to state-0 tracks for compatibility with existing analysis views.
    ``include_planned=True`` also reads state-1 blueprints, essential for
    construction conflict checks. ``_node_sink`` is an internal reader adapter;
    its ``_nodes_only`` path skips unused geometry summaries, not record checks.

    A persisted drawn-track node has the observed shape::

        TrackId 00 <variant> <level_code> <direction>
        <nullable TrackId A> <nullable TrackId B>
        00 <speed_limit_mps:f32> <x:f64> <y:f64> <heading:f32> <tangent:f32>

    ``level_code`` is an elevation/structure layer discriminator (0..5 in the
    reference save), not yet a proven height in metres.  It must *not* be
    assumed to be zero: doing so hides bridges, tunnels and most of a developed
    network.  Connections use the complete object id, including the low
    sub-index, and an edge is emitted only when both records reference each
    other.  This prevents neighbour-id occurrences from being mistaken for
    record starts.

    By default the entire decompressed payload is scanned and no distance cap
    is applied.  ``region_*`` and ``max_segment_m`` remain optional diagnostic
    controls for tests and reverse-engineering.  The operation is read-only.
    """
    import math

    n = len(raw)
    start = max(0, region_start)
    requested_end = n if region_end is None else max(start, region_end)
    end = min(n, requested_end)
    nodes_by_id: dict[int, _TrackNode] = {}
    duplicate_records = 0
    variants = _track_variants(raw)
    # Track records always have an eight-byte, type-1 identifier. Their
    # generation counter can exceed the heuristic used for name searches.
    def track_id(pos):
        value = _try_uv(raw, pos, 8)
        if not value or value[1] != pos+8 or value[0] & 1 or value[0] >> 49 != TYPE_TRACK:
            return None
        ident = value[0] >> 1
        return (ident, pos+8) if ident & 0xffff else None

    i = start
    while i < end:
        # Fast pre-filter: a track id is an 8-byte varint whose 8th byte == 0x1.
        # Search candidate bytes in C rather than stepping through every byte
        # in Python. Preserve overlaps and the caller's exact byte bounds.
        marker = raw.find(b'\x01', i + 7, end)
        if marker < 0:
            break
        i = marker - 7
        # Type-1 IDs require exactly eight varint bytes (value >> 49 == 1).
        # Reject non-record suffixes before the more expensive varint decode.
        e = i + 8
        if e + 4 > end:
            break
        if raw[e] not in ((0, 1) if include_planned else (0,)):
            i += 1
            continue
        # Both indices are canonical varints. A deep layer can span two bytes.
        kind = _try_uv(raw, e + 1, 2)
        if not kind or kind[0] not in variants or (kind[0] < 128 and kind[1] != e + 2):
            i += 1
            continue
        level = _try_uv(raw, kind[1], 2)
        if (not level or level[0] > 200 or (level[0] < 128 and level[1] != kind[1] + 1)
                or level[1] >= end or raw[level[1]] not in (1, 255)):
            i += 1
            continue
        r = track_id(i)
        if not r or r[1] != e:
            i += 1
            continue

        j = level[1] + 1
        connections: list[int | None] = []
        valid = True
        for _ in range(2):
            if j >= end:
                valid = False
                break
            if raw[j] == 0:
                connections.append(None)
                j += 1
                continue
            rr = track_id(j)
            if not rr or rr[1] > end:
                valid = False
                break
            connections.append(rr[0])
            j = rr[1]
        if not valid or j + 29 > end or raw[j] != 0:
            i += 1
            continue
        # Nonzero overrides are stored in m/s, entered as whole km/h.
        kmh = struct.unpack_from("<f", raw, j + 1)[0] * 3.6
        if kmh != 0 and not (1 - 1e-5 <= kmh <= 1000.001 and abs(kmh - round(kmh)) < 0.001):
            i += 1
            continue

        j += 5
        x, y = struct.unpack_from("<dd", raw, j)
        heading, tangent_scale = struct.unpack_from("<ff", raw, j + 16)
        # Global Web-Mercator limits avoid clipping remote track that has no
        # nearby station, while the exact fixed record shape rejects noise.
        if not (
            math.isfinite(x) and math.isfinite(y)
            and -20_100_000.0 <= x <= 20_100_000.0
            and -20_100_000.0 <= y <= 20_100_000.0
            and math.isfinite(heading) and -8.0 <= heading <= 8.0
            and math.isfinite(tangent_scale) and 0.0 <= tangent_scale <= 4.0
        ):
            i += 1
            continue

        lon, lat = mercator_to_lonlat(x, y)
        ident = r[0]
        node = _TrackNode(
            ident=ident,
            lon=round(lon, 7),
            lat=round(lat, 7),
            connections=(connections[0], connections[1]),
            variant=kind[0],
            level_code=level[0],
            direction=raw[level[1]],
            heading=heading,
            tangent_scale=tangent_scale,
            position=i,
            state_code=raw[e],
            speed_limit_kmh=round(kmh),
        )
        if ident in nodes_by_id:
            duplicate_records += 1
        else:
            nodes_by_id[ident] = node
        i = e

    if _node_sink is not None:
        _node_sink.update(nodes_by_id)
    if _nodes_only:
        if duplicate_records:
            raise ValueError("轨道记录重复")
        # The node adapter needs full validated records, not cartographic
        # segment lists or haversine summary statistics it would discard.
        return None
    level_counts: dict[int, int] = {}
    variant_counts: dict[int, int] = {}
    for node in nodes_by_id.values():
        level_counts[node.level_code] = level_counts.get(node.level_code, 0) + 1
        variant_counts[node.variant] = variant_counts.get(node.variant, 0) + 1

    seen_edges: set[tuple[int, int]] = set()
    segments: list[list[float]] = []
    total = 0.0
    unresolved_connections = 0
    nonreciprocal_connections = 0
    filtered_segments = 0
    long_segments = 0
    max_length = 0.0
    for a, node in nodes_by_id.items():
        for b in node.connections:
            if b is None:
                continue
            other = nodes_by_id.get(b)
            if other is None:
                unresolved_connections += 1
                continue
            if a not in other.connections:
                nonreciprocal_connections += 1
                continue
            key = (a, b) if a < b else (b, a)
            if key in seen_edges:
                continue
            seen_edges.add(key)
            d = _haversine_m(node.lon, node.lat, other.lon, other.lat)
            if max_segment_m is not None and d > max_segment_m:
                filtered_segments += 1
                continue
            if d > 2000.0:
                long_segments += 1
            max_length = max(max_length, d)
            segments.append([node.lon, node.lat, other.lon, other.lat])
            total += d

    nodes = [[node.lon, node.lat] for node in nodes_by_id.values()]
    return TrackGeometry(
        node_count=len(nodes_by_id),
        segment_count=len(segments),
        total_length_m=round(total, 1),
        segments=segments,
        nodes=nodes,
        level_counts=dict(sorted(level_counts.items())),
        variant_counts=dict(sorted(variant_counts.items())),
        long_segment_count=long_segments,
        max_segment_length_m=round(max_length, 1),
        unresolved_connection_count=unresolved_connections,
        nonreciprocal_connection_count=nonreciprocal_connections,
        distance_filtered_segment_count=filtered_segments,
        duplicate_record_count=duplicate_records,
        scan_bytes=max(0, end - start),
    )


def read_track_nodes(raw: bytes, *, include_planned: bool = False) -> dict[int, _TrackNode]:
    """Read nodes with record offsets; explicitly opt in to state-1 blueprints."""
    nodes: dict[int, _TrackNode] = {}
    read_track_geometry(raw, include_planned=include_planned, _node_sink=nodes, _nodes_only=True)
    return nodes


def read_network(
    save_path: Path,
    include_signals: bool = True,
    include_trains: bool = False,
) -> dict:
    mark, _, frame, _ = save_snapshot(save_path)
    raw = Zstd().decompress(frame)
    stations = read_stations_from_raw(raw)
    from toolkit_linestyle import tag_table
    lines = read_lines_from_raw(raw, map_metadata=True)
    drawable = [ln for ln in lines if len(ln.stops) >= 2]
    table = tag_table(raw, max_name=256) if any(ln.tags for ln in drawable) else None
    signals = read_signals_from_raw(raw) if include_signals else []
    trains = read_trains_from_raw(raw) if include_trains else []
    result = {
        "fingerprint": mark,
        "tags": list(table.tags.values()) if table else [],
        "stations": [
            {"id": s.id, "name": s.name, "lon": s.lon, "lat": s.lat} for s in stations
        ],
        "lines": [
            {"id": ln.id, "name": ln.name, "code": ln.code,
             "color": ln.color, "stops": ln.stops, "tags": ln.tags}
            for ln in drawable
        ],
        "signals": [{"id": s.id, "lon": s.lon, "lat": s.lat} for s in signals],
        "counts": {
            "stations": len(stations),
            "lines": len(drawable),
            "signals": len(signals),
            "schedules": len(lines),
        },
    }
    if include_trains:
        result["trains"] = [{"id": t.id, "name": t.name, "code": t.code} for t in trains]
        result["counts"]["trains"] = len(trains)
    return result


def _cli(argv: list[str]) -> int:
    import argparse
    import json
    import sys

    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass

    ap = argparse.ArgumentParser(description="JSON-free 直读存档路网（站/线/信号）")
    ap.add_argument("save", type=Path)
    ap.add_argument("--no-signals", action="store_true")
    ap.add_argument("--json", action="store_true", help="输出完整 JSON")
    args = ap.parse_args(argv)

    net = read_network(args.save, include_signals=not args.no_signals)
    if args.json:
        print(json.dumps(net, ensure_ascii=False, indent=2))
    else:
        c = net["counts"]
        print(
            f"车站 {c['stations']}  线路 {c['lines']}  信号/道岔 {c['signals']}"
            f"  时刻表 {c.get('schedules', 0)}"
        )
        for ln in net["lines"][:15]:
            print(f"  {ln['name']:<32} {ln['code'] or '':<8} {ln['color'] or '':<12} {len(ln['stops'])} 站")
    return 0


if __name__ == "__main__":
    import sys as _sys

    raise SystemExit(_cli(_sys.argv[1:]))
