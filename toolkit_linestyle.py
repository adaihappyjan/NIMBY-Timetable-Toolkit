"""Read and patch Line, Schedule and linked depot Station icons in 1.20.4 / 1.20.5."""
from __future__ import annotations

import base64
import hashlib
import json
import re
import struct
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

from toolkit_binary import MODERN_SAVE_PREFIXES, uvarint as uv, save_version_info
from toolkit_savereader import ROUTE_FLAGS, _try_uv, _read_name
from toolkit_timetable_writer import _apply_spans

LINE = 'textures/line/icon_line2.svg'
DEPOT = 'textures/line/icon_line_depot.svg'
DEFAULT = b'\0\0\0\1\1'
STATION_DEFAULT = b'\0\0\0\1'
STATION_BUILTIN = b'\0\5icons!textures/station/icon_station.svg\1'
MAX_OBJECTS = 300_000


class StructureError(ValueError):
    """Stable, non-player-specific context for a failed structural check."""

    def __init__(self, code, message, **counts):
        self.code, self.counts = code, counts
        super().__init__(f'[{code}] {message}')


def check(ok, reason='无法唯一确认线路结构，已停止写入。'):
    if not ok:
        raise ValueError(reason)


def string(s):
    b = s.encode('utf-8')
    return uv(len(b)) + b


class Reader:
    def __init__(self, buf, pos):
        self.buf, self.pos = buf, pos

    def num(self, limit=(1 << 64) - 1):
        pair = _try_uv(self.buf, self.pos)
        check(pair and pair[0] <= limit and self.pos + len(uv(pair[0])) == pair[1])
        value, self.pos = pair
        return value

    def text(self, *, multiline=False):
        pair = _read_name(self.buf, self.pos, mn=0, mx=2048, multiline=multiline)
        check(pair)
        text, self.pos = pair
        return text

    def ident(self, kind=None):
        value = self.num()
        check(not (value & 1) and (not value or not kind or value >> 49 == kind))
        return value // 2

    def vector(self, kind=None):
        ids = tuple(self.ident(kind) for _ in range(self.num(16384)))
        check(0 not in ids and len(set(ids)) == len(ids))
        return ids


def _slot_candidates(raw, suffixes):
    for suffix in suffixes:
        idx = raw.find(suffix, 3)
        while idx != -1:
            yield idx - 3
            idx = raw.find(suffix, idx + 1)


def _registry(raw, kind):
    # Anchor on slot zero, including a deleted slot. Validate every generation,
    # slot, type and live count before trusting the end of the preceding table.
    slot = rb'[\x80-\xff]{2}[\x80-\x87]\x80{4}' + bytes([kind])
    tomb = rb'[\x80-\xff]{2}[\xf8-\xff]\xff{3}\x7f'
    found = []
    # Search for the fixed slot suffixes with bytes.find, then verify each.
    suffixes = (b'\x80' * 4 + bytes([kind]), b'\xff\xff\xff\x7f')
    for pos in _slot_candidates(raw, suffixes):
        if not (re.match(slot, raw[pos:pos+8]) or re.match(tomb, raw[pos:pos+7])):
            continue
        for size in (1, 2, 3):
            start = pos - size
            if start < 0:
                continue
            try:
                r = Reader(raw, start)
                n = r.num(MAX_OBJECTS)
                if not n or r.pos != pos:
                    continue
                ids = []
                for i in range(n):
                    v = r.num()
                    ident = ((v >> 1) ^ -(v & 1)) & ((1 << 64) - 1)
                    check(ident >> 16 & 0xffffffff == i and ident & 0xffff)
                    check(ident >> 48 == (0xffff if v & 1 else kind))
                    if not v & 1:
                        ids.append(ident)
                check(ids and r.num() == len(ids) and raw.startswith(uv(ids[0]*2), r.pos))
                found.append((start, r.pos, ids))
            except ValueError:
                continue
    if len(found) != 1:
        raise StructureError('REGISTRY', f'无法唯一定位对象表，类型 {kind}，匹配数 {len(found)}。',
                             kind=kind, matches=len(found))
    return found[0]


@dataclass(frozen=True)
class DepotStation:
    id: int
    name: str
    icon: str
    span: tuple[int, int]


@dataclass
class Route:
    start: int
    id: int
    parent: int
    children: tuple
    schedule: int
    name: str
    code: str
    color: int
    tags: tuple
    tag_span: tuple
    secondary: tuple
    depot: bool
    icon: str = ''
    icon_spans: tuple = ()
    station: DepotStation | None = None

    def public(self):
        return dict(id=hex(self.id), name=self.name, code=self.code,
                    parent=hex(self.parent) if self.parent else '',
                    children=list(map(hex, self.children)), schedule=hex(self.schedule),
                    color='#' + self.color.to_bytes(4, 'little')[:3].hex(),
                    tags=list(map(hex, self.tags)), depot=self.depot, icon=self.icon,
                    station_id=hex(self.station.id) if self.station else '',
                    station_name=self.station.name if self.station else '',
                    station_icon=self.station.icon if self.station else None,
                    tag_editable=not (self.parent or self.children or self.secondary),
                    paired=bool(self.icon_spans and (not self.depot or self.station)))


def _route(raw, start):
    r = Reader(raw, start)
    ident = r.ident(4)
    r.num()
    parent, children = r.ident(4), r.vector(4)
    r.num()
    return Route(start, ident, parent, children, *_route_fields(r))


def _route_fields(r):
    raw = r.buf
    schedule = r.ident(6)
    name, code = r.text(multiline=True), r.text()
    r.text()  # branch suffix
    color = r.num(0xffffffff)
    check(bytes(raw[r.pos:r.pos+3]) in ROUTE_FLAGS)
    r.pos += 3
    begin = r.pos
    tags = r.vector()
    span = begin, r.pos - begin
    secondary = r.vector()
    check(raw.startswith(bytes(3), r.pos))
    r.pos += 3
    service = r.num()
    check(schedule and name and service in (0, 2, 4))
    return schedule, name, code, color, tags, span, secondary, service == 2


def map_route_fields(raw, start, end):
    """Read only this physical line's inline fields, independent of icon registries."""
    r = Reader(raw, start)
    schedule, name, code, color, tags, *_ = _route_fields(r)
    check(r.pos <= end)
    return schedule, name, code, color, list(map(hex, tags)), r.pos


def _records(raw, begin, end, ids, kind, parse):
    records = {}
    valid = set(ids)
    for m in re.compile(rb'[\x80-\xff]{7}' + bytes([kind])).finditer(raw, begin, end):
        ident = _try_uv(raw, m.start())[0]
        if ident & 1 or ident // 2 not in valid:
            continue
        try:
            record = parse(raw, m.start())
        except ValueError:
            continue
        if ident // 2 in records:
            raise StructureError('RECORD-DUPLICATE', f'对象表中有重复记录，类型 {kind}。', kind=kind)
        records[ident // 2] = record
    if list(records) != ids:
        code = {2: 'STATION', 4: 'LINE', 5: 'TRAIN', 6: 'SCHEDULE'}[kind]
        if len(records) != len(ids):
            first = next(i for i, key in enumerate(ids, 1) if key not in records)
            raise StructureError(code + '-RECORD',
                                 f'仅识别出 {len(records)} / {len(ids)} 条记录，首个未识别的位置为 {first}。',
                                 kind=kind, found=len(records), expected=len(ids), first=first)
        raise StructureError(code + '-ORDER', '记录顺序与对象表不一致。', kind=kind)
    return records


def _schedule(raw, start):
    r = Reader(raw, start)
    r.ident(6)
    r.num()
    name, code, color = r.text(multiline=True), r.text(), r.num(0xffffffff)
    r.num(1)
    r.vector()
    check(name and r.num() == 2)
    return start, name, code, color, r.ident(4)


def _resource_ref(key):
    mod, path = key.split('/', 1)
    if mod.startswith('local:'):
        return b'\x02' + string(mod[6:]) + string(path)
    return b'\x04' + string(mod) + string(path)


def _resource_key(r):
    source = r.num()
    mod, path = r.text(), r.text()
    check(path and source in (2, 4))
    if source == 2:
        check(re.fullmatch(r'[A-Za-z0-9_-]{1,100}', mod))
        return f'local:{mod}/{path}'
    check(mod.isdecimal())
    return mod + '/' + path


def _station_binding(key):
    return _resource_ref(key) + b'\1' if key else STATION_DEFAULT


def _binding(key, depot):
    if not key:
        return DEFAULT, b'\0' + string('icons') + string(DEPOT if depot else LINE) + b'\0\1'
    ref = _resource_ref(key) + b'\0'
    return ref + b'\1', ref + b'\0'


def _icon(raw, route, end, start2, end2):
    # The line ends immediately before the next Line (or Train registry).
    # Its linked Schedule has a separate resolved reference and default flag.
    if raw.startswith(DEFAULT, end - len(DEFAULT)):
        key = ''
    else:
        candidates = []
        for m in re.compile(rb'[\x02\x04][\x01-\x64][A-Za-z0-9_-]').finditer(raw, max(route.start, end-2200), end):
            try:
                r = Reader(raw, m.start())
                candidate = _resource_key(r)
                if r.pos == end-2:
                    candidates.append(candidate)
            except ValueError:
                continue
        if len(candidates) != 1:
            return
        key = candidates[0]
    line, schedule = _binding(key, route.depot)
    if not raw.startswith(line, end - len(line)):
        # An inherited branch can carry a matching reference with a different
        # flag. Display the observed reference, but grant no writable spans.
        if (key and route.parent and end2 is not None and
                raw.endswith(schedule, route.start, end) and
                raw.endswith(schedule, start2, end2)):
            route.icon = key
        return
    p = raw.find(schedule, start2, end2)
    if p < 0 or raw.find(schedule, p + 1, end2) >= 0:
        return
    if end2 is None or p + len(schedule) != end2:
        return
    route.icon = key
    route.icon_spans = ((end - len(line), len(line)), (p, len(schedule)))


@dataclass(frozen=True)
class StationHeader:
    start: int
    name: str
    coord: int
    vector_end: int
    tags: tuple
    tracks: tuple
    tag_span: tuple = ()


def _station_header(raw, start):
    r = Reader(raw, start)
    r.ident(2)
    r.num()
    check(r.num() == 1)
    coord = r.pos
    check(coord + 16 < len(raw))
    x, y = struct.unpack_from('<dd', raw, coord)
    check(abs(x) < 20_100_000 and abs(y) < 20_100_000)
    r.pos += 16
    name = r.text(multiline=True)
    # A station ID also occurs inside references. Validate its track vector
    # before accepting a match, including on large depots with short metadata.
    r.num(1)
    r.num()
    tag_start = r.pos
    tags = r.vector()
    tag_span = tag_start, r.pos - tag_start
    check(all(tag < 0x80000 for tag in tags))
    tracks = r.vector(1)
    return StationHeader(start, name, coord, r.pos, tags, tracks, tag_span)


def station_headers(raw, begin, end, ids):
    headers = _records(raw, begin, end, ids, 2, _station_header)
    limits = [h.start for h in headers.values()][1:] + [end]
    if headers[ids[0]].start != begin or any(
            h.vector_end > limit for h, limit in zip(headers.values(), limits)):
        raise StructureError('STATION-BOUNDARY', '车站记录与对象表边界不一致。')
    # Only scan the tag table once, and only when a station references it.
    refs = {hex(tag) for h in headers.values() for tag in h.tags}
    if refs:
        missing = refs.difference(verified_tags(raw))
        if missing:
            raise StructureError('STATION-TAGS', f'无法核实的车站标签数量为 {len(missing)}。',
                                 missing=len(missing))
    return headers


def _depot_station(raw, sid, header, end, track_ids):
    r = Reader(raw, header.vector_end)
    check(track_ids and track_ids.issubset(header.tracks))
    check(r.num() == 0)
    check(all(item >> 48 == 8 for item in r.vector()))
    r.pos += 8
    # Model 246 also uses 4 here. Still require a unique owner, matching
    # track set, flags and a complete icon ending at the next station.
    check(r.num() in (0, 4, 8))
    r.num()
    check(r.num() == 1 and r.num() == 0)
    # Station has one trailing flag, unlike the two on Line and Schedule.
    start = r.pos
    if raw[start:end] in (STATION_DEFAULT, STATION_BUILTIN):
        key = ''
    else:
        key = _resource_key(r)
        check(raw[start:end] == _station_binding(key))
    return DepotStation(sid, header.name, key, (start, end-start))


def _link_depots(raw, lines, ends):
    if not any(line.depot for line in lines.values()):
        return
    try:
        _, begin, ids = _registry(raw, 2)
        end = _registry(raw, 3)[0]
        check(begin < end < next(iter(lines.values())).start)
        headers = station_headers(raw, begin, end, ids)
    except ValueError:
        return  # unknown station table makes only depot icons read-only
    boundaries = dict(zip(ids, [h.start for h in headers.values()][1:] + [end]))
    # Both copies of the depot's single stop must agree, including its stop
    # key. Never infer ownership by station name or by the first nearby ID.
    station_id = re.compile(rb'[\x80-\xff]{7}\x02')
    track_id = re.compile(rb'[\x80-\xff]{7}\x01')
    refs = Counter()
    candidates = {}
    for row, limit in zip(lines.values(), ends):
        start = sum(row.tag_span)
        stop = row.icon_spans[0][0] if row.icon_spans else limit
        matches = list(station_id.finditer(raw, start, stop))
        refs.update({m.group() for m in matches})
        if row.depot and row.icon_spans and len(matches) == 2:
            candidates[row.id] = matches
    for ident, (first, second) in candidates.items():
        row = lines[ident]
        token = first.group()
        if token != second.group() or refs[token] != 1:
            continue
        try:
            sid = Reader(raw, first.start()).ident(2)
            check(sid in headers and raw.startswith(b'\1\1', first.end()))
            check(raw.startswith(b'\0\0\1', second.start()-3))
            check(raw.startswith(b'\1\0\1', second.end()))
            r = Reader(raw, second.end()+3)
            key = r.num()
            check(key and raw[r.pos:row.icon_spans[0][0]] == b'\0\0')
            check(any(raw.endswith(flags + uv(key), sum(row.tag_span), first.start())
                      for flags in (b'\1\1', b'\0\1', b'\0\0')))
            tracks = {Reader(raw, m.start()).ident(1)
                      for m in track_id.finditer(raw, sum(row.tag_span), first.start())}
            row.station = _depot_station(raw, sid, headers[sid], boundaries[sid], tracks)
        except ValueError:
            continue  # leave an ambiguous, shared or unsupported station untouched


def read_routes(raw):
    _, begin, line_ids = _registry(raw, 4)
    end, _, _ = _registry(raw, 5)
    _, section, schedule_ids = _registry(raw, 6)
    if not begin < end < section:
        raise StructureError('LINE-BOUNDARY', '线路、列车和时刻表的边界顺序异常。')
    lines = _records(raw, begin, end, line_ids, 4, _route)
    try:
        section_end = _registry(raw, 7)[0]
    except ValueError:
        # Saves without a script registry have no proven final boundary.
        section_end = None
    schedules = _records(raw, section, section_end or len(raw), schedule_ids, 6, _schedule)
    boundaries = [item[0] for item in schedules.values()]
    following = dict(zip(schedule_ids, boundaries[1:] + [section_end]))
    ends = [route.start for route in lines.values()][1:] + [end]
    for index, (row, limit) in enumerate(zip(lines.values(), ends), 1):
        if row.schedule not in schedules:
            raise StructureError('LINE-SCHEDULE', f'第 {index} 条线路引用的时刻表缺失。', first=index)
        start, name, code, color, owner = schedules[row.schedule]
        if (name, code, color, owner) != (row.name, row.code, row.color, row.id):
            raise StructureError('LINE-OWNER', f'第 {index} 条线路与关联时刻表的信息不一致。', first=index)
        if ((row.parent and (row.parent not in lines or row.id not in lines[row.parent].children))
                or any(c not in lines or lines[c].parent != row.id for c in row.children)):
            raise StructureError('LINE-BRANCH', f'第 {index} 条线路的主线与支线关系不一致。', first=index)
        _icon(raw, row, limit, start, following[row.schedule])
    _link_depots(raw, lines, ends)
    return {hex(row.id): row for row in lines.values()}


def _private_groups(raw, pack):
    """Check the enabled icon rules of this exact private ModMeta record."""
    r = Reader(raw, pack)
    check(r.num() == 2)
    for _ in range(7):  # folder, name, author, description, version, two optional fields
        r.text()
    check(r.num() == 1 and r.num() == 22)
    groups = set()
    for _ in range(r.num(4096)):
        check(r.num() == 14)
        group = r.text()
        check(group and group == r.text())
        groups.add(group)
    return groups


def _enabled_toolkit_packs(raw):
    """Keep enabled folders even if a local pack has been temporarily removed."""
    from toolkit_iconpack import PACK_ID
    enabled = set()
    prefix = b'\x02' + uv(len('tkt_icons_') + 12)
    for match in re.finditer(re.escape(prefix) + PACK_ID.pattern.encode('ascii'), raw):
        mod = raw[match.start()+len(prefix):match.end()].decode('ascii')
        if mod in enabled:
            continue
        try:
            reader = Reader(raw, match.end())
            name = reader.text()
            reader.text()
            desc = reader.text()
            if desc not in ('Local icon pack', 'Local icon pack ' + mod[-12:]):
                continue
            groups = _private_groups(raw, match.start())
            if groups == {name} or groups == {name + ' - ' + mod[-12:]}:
                enabled.add(mod)
        except ValueError:
            continue
    return enabled


def icon_catalog(raw, roots=None, *, private_root=None, inactive=None, enabled_packs=None, unsupported=None, model="line"):
    """Only offer icons declared for the requested model in enabled local and Workshop packs."""
    from toolkit_autoroute import steam_roots
    from toolkit_modcatalog import mod_sections
    from toolkit_iconpack import PACK_ID
    icons = {}
    budget = 6 * 1024 * 1024
    libraries = [(root / 'steamapps/workshop/content/1134710', 4)
                 for root in (steam_roots() if roots is None else roots)]
    if private_root is not None:
        libraries.insert(0, (private_root, 2))
        if enabled_packs is None:
            enabled_packs = _enabled_toolkit_packs(raw)
    for library, source in libraries:
        if not library.is_dir() or (source == 2 and library.resolve() != library.absolute()):
            continue
        for file in sorted(library.glob('*/mod.txt')):
            mod = file.parent.name
            if not (mod.isdecimal() if source == 4 else re.fullmatch(r'[A-Za-z0-9_-]{1,100}', mod)):
                continue
            marker = bytes([source]) + string(mod)
            if marker not in raw and inactive is None:
                continue
            try:
                if file.stat().st_size > 2_000_000 or not file.resolve().is_relative_to(library.resolve()):
                    continue
                sections = mod_sections(file.read_text('utf-8-sig'))
                meta = next(s for s in sections if s['section'] == 'ModMeta')
                name = str(meta['name'])
                if not any(g['section']=='Icons' and model in str(g.get('model','')).replace(' ','').split(',') for g in sections):
                    continue
                pack = raw.find(marker + string(name))
                managed = (source == 2 and PACK_ID.fullmatch(mod) and
                           meta.get('desc') in ('Local icon pack', 'Local icon pack ' + mod[-12:]))
                if managed:
                    if mod not in enabled_packs:
                        if inactive is not None:
                            inactive.append(name)
                        continue
                    private_groups = {name, name + ' - ' + mod[-12:]}
                elif pack < 0:
                    if inactive is not None:
                        inactive.append(name)
                    continue
                else:
                    private_groups = _private_groups(raw, pack) if source == 2 else None
                before = len(icons)
                for group in sections:
                    if group['section'] != 'Icons' or model not in str(group.get('model', '')).replace(' ', '').split(','):
                        continue
                    folder = str(group.get('folder', '')).replace('\\', '/')
                    group_name = str(group.get('name', ''))
                    if not folder or ':' in folder or any(part in ('', '.', '..') for part in folder.split('/')):
                        continue
                    group_ref = b'\x0e' + string(group_name) + string(group_name)
                    if not group_name or (group_name not in private_groups if source == 2
                                          else raw.find(group_ref, pack, pack+262144) < 0):
                        continue
                    directory = file.parent / folder
                    if not directory.is_dir() or not directory.resolve().is_relative_to(file.parent.resolve()):
                        continue
                    for png in sorted(directory.glob('*.png')):
                        if png.is_symlink() or not png.is_file() or png.stat().st_size > 262144:
                            continue
                        content = png.read_bytes()
                        if (not content.startswith(b'\x89PNG\r\n\x1a\n\0\0\0\rIHDR') or len(content) < 33
                                or not all(0 < n <= 1024 for n in struct.unpack('>II', content[16:24]))):
                            continue
                        key = ('local:' if source == 2 else '') + f'{mod}/{folder}/{png.name}'
                        if key in icons or len(key.encode()) > 2000:
                            continue
                        icons[key] = dict(key=key, group=name if managed else group_name,
                                          group_id='local:' + mod if managed else f'{source}:{mod}/{folder}',
                                          pack=name, name=png.stem, local=source == 2,
                                          station='station' in str(group.get('model', '')).replace(' ', '').split(','),
                                          recolor=group.get('recolor') == 'true',
                                          digest=hashlib.sha256(content).hexdigest())
                        if len(content) <= budget:
                            icons[key]['png'] = base64.b64encode(content).decode('ascii')
                            budget -= len(content)
                if unsupported is not None and len(icons) == before:
                    unsupported.append(name)
            except (OSError, ValueError, StopIteration, KeyError):
                continue
    return icons


@dataclass
class TagTable:
    start: int
    index_start: int
    end: int
    tags: dict
    attributes: dict
    pairs: list


def _parse_tag_table(raw, start, expected):
    r = Reader(raw, start)
    count = r.num(16384)
    check(count == len(expected))
    tags, attributes = {}, {}
    for _ in range(count):
        ident = r.ident()
        key = hex(ident)
        check(ident and ident == r.ident() and key not in tags)
        parent, name = hex(r.ident()), r.text()
        check(name and expected.get(key) == (parent, name))
        tags[key] = dict(id=key, parent=parent, name=name)
        attributes[key] = (r.num(0xffffffff), r.num(1), r.num(), r.num())
    index_start = r.pos
    check(r.num() == count)
    pairs = [(hex(r.ident()), hex(r.ident())) for _ in range(count)]
    check(Counter(pairs) == Counter((t['parent'], key) for key, t in tags.items()))
    done = {'0x0'}
    for key in tags:
        branch = set()
        while key not in done:
            check(key in tags and key not in branch)
            branch.add(key)
            key = tags[key]['parent']
        done.update(branch)
    return TagTable(start, index_start, r.pos, tags, attributes, pairs)


def tag_table(raw, *, max_name=40):
    """Locate a unique table. A marker hit alone is never a write boundary."""
    from toolkit_savereader import read_tags_from_raw
    hints = read_tags_from_raw(raw, max_name=max_name)
    if not 1 <= len(hints) <= 16384:
        return None
    expected = {t.id: (t.parent, t.name) for t in hints}
    # One full-buffer anchor search, even for thousands of custom tags.
    hint = hints[0]
    anchor = uv(int(hint.id, 16)*2)*2 + uv(int(hint.parent, 16)*2) + string(hint.name)
    prefix = uv(len(hints))
    found = None
    pos = raw.find(anchor)
    while pos >= 0:
        # Name bytes plus IDs and metadata. Map reads also support long UTF-8 names.
        start = raw.find(prefix, max(0, pos - (max_name + 40) * len(hints)), pos)
        while start != -1:
            try:
                table = _parse_tag_table(raw, start, expected)
            except ValueError:
                pass
            else:
                if start < pos < table.index_start:
                    if found and start != found.start:
                        return None
                    found = table
            start = raw.find(prefix, start + 1, pos)
        pos = raw.find(anchor, pos + 1)
    return found


def verified_tags(raw):
    table = tag_table(raw)
    return table.tags if table else {}


def _tag_list(values):
    return uv(len(values)) + b''.join(uv(n * 2) for n in values)


def plan(raw, rows, tags, icons, request):
    selected = request.get('selected', [])
    assignments = request.get('icon_assignments', {})
    check(isinstance(assignments, dict) and all(i in rows for i in assignments)
          and isinstance(selected, list) and (selected or assignments)
          and all(isinstance(i, str) and i in rows for i in selected)
          and len(set(selected)) == len(selected), '请选择当前存档中的线路。')
    mode = request.get('mode', 'keep')
    check(mode in ('add', 'remove', 'replace', 'keep', 'clear'))
    check(mode == 'keep' or (tags and selected), '请选择有效的存档标签。')
    chosen = request.get('tags', [])
    check(isinstance(chosen, list) and all(isinstance(i, str) and i in tags for i in chosen)
          and len(set(chosen)) == len(chosen) and bool(chosen) == (mode in ('add', 'remove', 'replace')),
          '请选择有效的存档标签。')
    delta = {int(i, 16) for i in chosen}
    # A legacy single-icon request targets the current selection. Per-line
    # assignments stay independent of the lines selected for tag editing.
    if request.get('icon') is not None:
        check(not assignments and selected, '请选择当前存档中的线路。')
        assignments = dict.fromkeys(selected, request['icon'])
    check(all(isinstance(key, str) and (not key or key in icons) for key in assignments.values()),
          '此存档未启用该图标包，或本地图标已缺失。')
    edits, changes = [], []
    expected = {k: row.public() for k, row in rows.items()}
    tag_targets = set(selected) if mode != 'keep' else set()
    for ident in dict.fromkeys([*selected, *assignments]):
        row = rows[ident]
        before, after = row.public(), expected[ident]
        current = set(row.tags)
        target = {'keep': current, 'add': current | delta, 'remove': current - delta,
                  'replace': delta, 'clear': set()}[mode]
        if ident in tag_targets and target != current:
            check(all(hex(i) in tags for i in current), '存在未知标签，已保留原始数据。')
            check(not row.parent and not row.children and not row.secondary,
                  '存在父子线路，标签可能继承。请只选择独立线路修改标签。')
            edits.append((*row.tag_span, _tag_list(sorted(target))))
            after['tags'] = list(map(hex, sorted(target)))
        if ident in assignments:
            key = assignments[ident]
            check(row.icon_spans, '线路与时刻表的图标关系不明确，不能改图标。')
            if row.depot:
                check(row.station, '无法确认车辆段与车站的对应关系，已停止修改图标。')
                check(not key or icons[key].get('station'), '此图标包不支持车站图标，请为车辆段选择兼容图标。')
                if row.station.icon != key:
                    edits.append((*row.station.span, _station_binding(key)))
                    after['station_icon'] = key
            if row.icon != key:
                for span, content in zip(row.icon_spans, _binding(key, row.depot)):
                    edits.append((*span, content))
                after['icon'] = key
        if after != before:
            changes.append(dict(id=ident, name=row.name, before=before, after=after))
    if not edits:
        return raw, []
    patched = _apply_spans(raw, edits)
    verified = read_routes(patched)
    check(expected == {k: row.public() for k, row in verified.items()}, '写入后线路回读不一致。')
    check(tags == verified_tags(patched), '写入后线路回读不一致。')
    return patched, changes


def dispatch(path: Path, request: dict):
    from toolkit_backend import write_output
    from toolkit_workspace import read_save, fingerprint
    mark, header, raw, offset = read_save(path)
    check(header[:12] in MODERN_SAVE_PREFIXES and int.from_bytes(header[16:20], 'little') == 246,
          '请用 NIMBY Rails 1.20.4 / 1.20.5 另存一份，再读取线路图标与标签。')
    rows = read_routes(raw)
    tags = verified_tags(raw)
    inactive, unsupported = [], []
    reading = 'selected' not in request and 'icon_assignments' not in request and not request.get('apply')
    enabled = _enabled_toolkit_packs(raw)
    icons = icon_catalog(raw, private_root=path.resolve().parent / 'mods', inactive=inactive if reading else None, enabled_packs=enabled, unsupported=unsupported)
    if reading:
        missing = sorted({key for row in rows.values() for key in (row.icon, row.station.icon if row.station else '')
                          if key and key not in icons})
        backups = {}
        root = path.resolve().parent / 'Toolkit Icon Backups'
        for key in missing:
            if not key.startswith('local:tkt_icons_'):
                continue
            folder, relative = key[6:].split('/', 1)
            if not re.fullmatch(r'tkt_icons_[a-f0-9]{12}', folder) or not re.fullmatch(r'icons/[^/:\\]+\.png', relative):
                continue
            for entry in (root / folder).glob('*'):
                candidate = entry / relative
                if candidate.is_file() and candidate.resolve().is_relative_to(root.resolve()):
                    backups[key] = str(candidate)
                    break
        return dict(save_release=save_version_info(header)["save_release"], missing=missing, backup_files=backups, unsupported=unsupported, save=str(path), fingerprint=mark, lines=[row.public() for row in rows.values()],
                    tags=list(tags.values()), icons=list(icons.values()), inactive_packs=inactive,
                    enabled_icon_packs=sorted(enabled))
    check(request.get('fingerprint') == mark, '存档已变化，请重新读取后再写入')
    additions = []
    working = raw
    if 'new_tag_path' in request:
        from toolkit_tags import inspect, merge
        path_parts = request['new_tag_path']
        check(request.get('mode') in ('add', 'replace') and request.get('selected'))
        working, additions, _ = merge(raw, *inspect(raw, model=246), [path_parts], model=246)
        _, _, expanded = inspect(working, model=246)
        targets = [item['id'] for item in expanded if item['path'] == path_parts and not item['builtin']]
        check(len(targets) == 1 and isinstance(request.get('tags', []), list))
        requested = request.get('tags', [])
        check(all(isinstance(k, str) and k in tags for k in requested))
        request = dict(request, tags=list(dict.fromkeys(requested + targets)))
        tags = verified_tags(working)
        reread = read_routes(working)
        check([r.public() for r in rows.values()] == [r.public() for r in reread.values()])
        rows = reread
    patched, changes = plan(working, rows, tags, icons, request)
    assignments = request.get('icon_assignments', {})
    used_icons = set(assignments.values()) | {request.get('icon')}
    resources = {key: icons[key]['digest'] for key in used_icons if key}
    digest = hashlib.sha256(json.dumps([mark, request.get('selected'), request.get('mode'),
        request.get('tags'), request.get('icon'), assignments, resources,
        request.get('new_tag_path'), additions, changes], sort_keys=True).encode()).hexdigest()
    manifest = dict(changes=changes, additions=additions, source_fingerprint=mark, game_loaded=False, operation_verified=False)
    check(fingerprint(path) == mark, '处理期间存档发生变化，请重新预览')
    if not request.get('apply'):
        return dict(**manifest, preview=True, preview_hash=digest)
    check(changes and digest == request.get('preview_hash'), '方案已经改变或没有预览，请先重新预览')
    return write_output(path, Path(request['output']), header, raw, patched,
                        dict(**manifest, action='line-style'), offset, 3)
