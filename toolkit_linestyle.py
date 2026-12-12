"""Read and patch paired Line / Schedule records in 1.20.4 save snapshots."""
from __future__ import annotations

import base64
import hashlib
import json
import re
import struct
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

from toolkit_binary import SAVE_1204, uvarint as uv
from toolkit_savereader import _try_uv, _read_name
from toolkit_timetable_writer import _apply_spans

LINE = 'textures/line/icon_line2.svg'
DEPOT = 'textures/line/icon_line_depot.svg'
DEFAULT = b'\0\0\0\1\1'
MAX_OBJECTS = 300_000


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

    def text(self):
        pair = _read_name(self.buf, self.pos, mn=0, mx=2048)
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
    check(len(found) == 1)
    return found[0]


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

    def public(self):
        return dict(id=hex(self.id), name=self.name, code=self.code,
                    parent=hex(self.parent) if self.parent else '',
                    children=list(map(hex, self.children)), schedule=hex(self.schedule),
                    color='#' + self.color.to_bytes(4, 'little')[:3].hex(),
                    tags=list(map(hex, self.tags)), depot=self.depot, icon=self.icon,
                    paired=bool(self.icon_spans))


def _route(raw, start):
    r = Reader(raw, start)
    ident = r.ident(4)
    r.num()
    parent, children = r.ident(4), r.vector(4)
    r.num()
    schedule = r.ident(6)
    name, code = r.text(), r.text()
    r.text()  # branch suffix
    color = r.num(0xffffffff)
    check(raw.startswith(b'\x01\x00\x01', r.pos))
    r.pos += 3
    begin = r.pos
    tags = r.vector()
    span = begin, r.pos - begin
    secondary = r.vector()
    check(raw.startswith(bytes(3), r.pos))
    r.pos += 3
    service = r.num()
    check(schedule and name and service in (2, 4))
    return Route(start, ident, parent, children, schedule, name, code, color,
                 tags, span, secondary, service == 2)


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
        check(ident // 2 not in records)
        records[ident // 2] = record
    check(list(records) == ids)
    return records


def _schedule(raw, start):
    r = Reader(raw, start)
    r.ident(6)
    r.num()
    name, code, color = r.text(), r.text(), r.num(0xffffffff)
    check(name and raw.startswith(b'\x01\x00\x02', r.pos))
    r.pos += 3
    return start, name, code, color, r.ident(4)


def _binding(key, depot):
    if not key:
        return DEFAULT, b'\0' + string('icons') + string(DEPOT if depot else LINE) + b'\0\1'
    mod, path = key.split('/', 1)
    ref = b'\x04' + string(mod) + string(path) + b'\0'
    return ref + b'\1', ref + b'\0'


def _icon(raw, route, end, start2, end2):
    # The line ends immediately before the next Line (or Train registry).
    # Its linked Schedule has a separate resolved reference and default flag.
    if raw.startswith(DEFAULT, end - len(DEFAULT)):
        key = ''
    else:
        candidates = []
        for m in re.compile(rb'\x04[\x01-\x14][0-9]').finditer(raw, max(route.start, end-2100), end):
            try:
                r = Reader(raw, m.start()+1)
                mod, path = r.text(), r.text()
                if mod.isdecimal() and path and r.pos == end-2:
                    candidates.append(mod + '/' + path)
            except ValueError:
                continue
        if len(candidates) != 1:
            return
        key = candidates[0]
    line, schedule = _binding(key, route.depot)
    if not raw.startswith(line, end - len(line)):
        return
    p = raw.find(schedule, start2, end2)
    if p < 0 or raw.find(schedule, p + 1, end2) >= 0:
        return
    if end2 is None or p + len(schedule) != end2:
        return
    route.icon = key
    route.icon_spans = ((end - len(line), len(line)), (p, len(schedule)))


def read_routes(raw):
    _, begin, line_ids = _registry(raw, 4)
    end, _, _ = _registry(raw, 5)
    _, section, schedule_ids = _registry(raw, 6)
    check(begin < end < section)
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
    for row, limit in zip(lines.values(), ends):
        check(row.schedule in schedules)
        start, name, code, color, owner = schedules[row.schedule]
        check((name, code, color, owner) == (row.name, row.code, row.color, row.id))
        check(not row.parent or (row.parent in lines and row.id in lines[row.parent].children))
        check(all(c in lines and lines[c].parent == row.id for c in row.children))
        _icon(raw, row, limit, start, following[row.schedule])
    return {hex(row.id): row for row in lines.values()}


def icon_catalog(raw, roots=None):
    """Only offer declared Line icons from a local Workshop pack in this save."""
    from toolkit_autoroute import steam_roots
    from toolkit_modcatalog import mod_sections
    icons = {}
    budget = 6 * 1024 * 1024
    for root in steam_roots() if roots is None else roots:
        workshop = root / 'steamapps/workshop/content/1134710'
        if not workshop.is_dir():
            continue
        for file in sorted(workshop.glob('*/mod.txt')):
            mod = file.parent.name
            if not mod.isdecimal() or b'\x04' + string(mod) not in raw:
                continue
            try:
                if file.stat().st_size > 2_000_000:
                    continue
                sections = mod_sections(file.read_text('utf-8-sig'))
                meta = next(s for s in sections if s['section'] == 'ModMeta')
                name = str(meta['name'])
                pack = raw.find(b'\x04' + string(mod) + string(name))
                if pack < 0:
                    continue
                for group in sections:
                    if group['section'] != 'Icons' or 'line' not in str(group.get('model', '')).replace(' ', '').split(','):
                        continue
                    folder = str(group.get('folder', '')).replace('\\', '/')
                    group_name = str(group.get('name', ''))
                    if not folder or ':' in folder or any(part in ('', '.', '..') for part in folder.split('/')):
                        continue
                    group_ref = b'\x0e' + string(group_name) + string(group_name)
                    if not group_name or raw.find(group_ref, pack, pack+262144) < 0:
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
                        key = f'{mod}/{folder}/{png.name}'
                        if key in icons or len(key.encode()) > 2000:
                            continue
                        icons[key] = dict(key=key, group=group_name, pack=name, name=png.stem,
                                          recolor=group.get('recolor') == 'true',
                                          digest=hashlib.sha256(content).hexdigest())
                        if len(content) <= budget:
                            icons[key]['png'] = base64.b64encode(content).decode('ascii')
                            budget -= len(content)
            except (OSError, UnicodeError, StopIteration, KeyError):
                continue
    return icons


def verified_tags(raw):
    """Cross-check every definition against the separate parent -> child index."""
    from toolkit_savereader import read_tags_from_raw
    hints = read_tags_from_raw(raw)
    if not hints:
        return {}
    # Find the first candidate by its doubled id pair. The first entry has
    # no color marker before it, and the table need not be sorted by id.
    positions = []
    for hint in hints:
        token = uv(int(hint.id, 16)*2)*2 + uv(int(hint.parent, 16)*2) + string(hint.name)
        p = raw.find(token)
        if p >= 0:
            positions.append(p)
    if not positions:
        return {}
    first = min(positions)
    for start in range(max(0, first-3), first):
        try:
            r = Reader(raw, start)
            count = r.num(16384)
            if r.pos != first or count != len(hints):
                continue
            tags = {}
            for _ in range(count):
                ident = r.ident()
                check(ident and ident == r.ident() and hex(ident) not in tags)
                parent, name = r.ident(), r.text()
                check(name)
                tags[hex(ident)] = dict(id=hex(ident), parent=hex(parent), name=name)
                r.num(0xffffffff)  # color
                r.num(1)
                r.num()
                r.num()
            check(r.num() == count)
            index = Counter((hex(r.ident()), hex(r.ident())) for _ in range(count))
            check(index == Counter((t['parent'], key) for key, t in tags.items()))
            check(all(t['parent'] == '0x0' or t['parent'] in tags for t in tags.values()))
            return tags
        except ValueError:
            continue
    return {}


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
    check(header[:12] == SAVE_1204 and int.from_bytes(header[16:20], 'little') == 246,
          '请用 NIMBY Rails 1.20.4 另存一份，再读取线路图标与标签。')
    rows = read_routes(raw)
    tags = verified_tags(raw)
    icons = icon_catalog(raw)
    if 'selected' not in request and 'icon_assignments' not in request and not request.get('apply'):
        return dict(save=str(path), fingerprint=mark, lines=[row.public() for row in rows.values()],
                    tags=list(tags.values()), icons=list(icons.values()))
    check(request.get('fingerprint') == mark, '存档已变化，请重新读取后再写入')
    patched, changes = plan(raw, rows, tags, icons, request)
    assignments = request.get('icon_assignments', {})
    used_icons = set(assignments.values()) | {request.get('icon')}
    resources = {key: icons[key]['digest'] for key in used_icons if key}
    digest = hashlib.sha256(json.dumps([mark, request.get('selected'), request.get('mode'),
        request.get('tags'), request.get('icon'), assignments, resources,
        changes], sort_keys=True).encode()).hexdigest()
    manifest = dict(changes=changes, source_fingerprint=mark, game_loaded=False, operation_verified=False)
    check(fingerprint(path) == mark, '处理期间存档发生变化，请重新预览')
    if not request.get('apply'):
        return dict(**manifest, preview=True, preview_hash=digest)
    check(changes and digest == request.get('preview_hash'), '方案已经改变或没有预览，请先重新预览')
    return write_output(path, Path(request['output']), header, raw, patched,
                        dict(**manifest, action='line-style'), offset, 3)
