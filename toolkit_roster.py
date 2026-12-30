"""Generation-aware vehicle names and single-owner station tags, model 246."""
import hashlib
import json
import unicodedata
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

import toolkit_binary as binary
import toolkit_linestyle as ls
import toolkit_savereader as sr
import toolkit_scheduleconfig as sc
import toolkit_tags as tree
from toolkit_linestyle import check, string
from toolkit_workspace import read_save


@dataclass(frozen=True)
class Vehicle:
    start: int
    span: tuple
    name: str
    code: str
    model: int
    cars: int
    tags: tuple


def _vehicle(raw, start):
    r = ls.Reader(raw, start)
    r.ident(5)
    r.num()
    p = r.pos
    name, code = r.text(), r.text()
    span = p, r.pos - p
    check(raw[p:r.pos] == string(name) + string(code))
    model = r.num()
    r.num(3)  # Four observed variants, followed by a vector and a separate boolean.
    for _ in range(r.num(4096)):
        r.num()
    r.num(1)
    tags = r.vector()
    check(all(t < 0x80000 for t in tags))
    r.num()
    r.num()
    cars = r.num(4096)
    unit = r.num()
    check(cars and unit)
    return Vehicle(start, span, name, code, model or unit, cars, tags)


def vehicles(raw):
    _, start, ids = ls._registry(raw, 5)
    end = ls._registry(raw, 6)[0]
    data = ls._records(raw, start, end, ids, 5, _vehicle)
    check(data[ids[0]].start == start)
    limits = [x.start for x in data.values()][1:] + [end]
    check(all(sum(x.span) < limit for x, limit in zip(data.values(), limits)))
    return {hex(k): v for k, v in data.items()}


def stations(raw):
    _, begin, ids = ls._registry(raw, 2)
    headers = ls.station_headers(raw, begin, ls._registry(raw, 3)[0], ids)
    return {hex(k): v for k, v in headers.items()}


def branches(raw):
    tags = tree.inspect(raw, model=246, readonly=True)[2]
    tags = {t['id']: t for t in tags if not t['builtin']}
    parents = {t['parent'] for t in tags.values()}
    for k, t in tags.items():
        root = k
        while tags[root]['parent'] != tree.ROOT:
            root = tags[root]['parent']
        t.update(root=root, leaf=k not in parents)
    return tags


def conflicts(names):
    output = {}
    for i, key in enumerate(('name', 'code')):
        index = defaultdict(list)
        for ident, row in names.items():
            value = unicodedata.normalize('NFKC', row[i]).strip().casefold()
            if value:
                index[value].append(ident)
        output[key] = {value: ids for value, ids in index.items() if len(ids) > 1}
    return output


def new_conflicts(before, after):
    return any(not set(ids).issubset(before[key].get(value, ()))
               for key, groups in after.items() for value, ids in groups.items())


def fleet_catalog(raw, rows, tags, routes, assignments):
    served = defaultdict(set)
    for a in assignments:
        for train in a.train_ids:
            served[train].update(k for k in a.line_ids if k in routes)
    result = []
    for k, v in rows.items():
        lines = [routes[q] for q in sorted(served[k])]
        systems = {hex(t) for line in lines for t in line.tags} | set(map(hex, v.tags))
        result.append(dict(id=k, name=v.name, code=v.code, model=hex(v.model), cars=v.cars,
                           lines=[line.name for line in lines],
                           systems=sorted(' / '.join(tags[t]['path']) for t in systems if t in tags)))
    return dict(rows=result, duplicates=conflicts({k: (v.name, v.code) for k, v in rows.items()}))


def station_catalog(raw, rows, tags, routes, assignments):
    # Resolve selectors within the assigned service. Exclude unused parts of
    # a line template when orders only operate a short turn.
    groups = sc.read_operating_groups(raw)
    lines = {l.line_id: l for l in sc.read_operating_lines(raw, groups)}
    templates = {l.id: l.stops for l in sr.read_lines_from_raw(raw)}
    active = {a.schedule_id for a in assignments if a.train_ids}
    served = defaultdict(set)
    depots = set()
    for k, line in routes.items():
        if line.depot:
            stops = templates.get(hex(line.schedule), [])
            if line.station:
                stops = [hex(line.station.id)]
            if len(stops) == 1:
                depots.add(stops[0])
                served[stops[0]].add(k)
    for group in groups:
        if group.schedule_id not in active or group.readonly_reason:
            continue
        for entry in group.all_entries:
            k = entry.line_id
            if k not in routes or routes[k].depot or not entry.days_mask:
                continue
            stops = templates.get(hex(routes[k].schedule), [])
            enter, leave = entry.parameters[3:5]
            if (enter, leave) != (1, 1):
                keys = {x.selector: x.route_index for x in lines[k].selectors} if k in lines else {}
                a, b = keys.get(enter), keys.get(leave)
                if a is None or b is None:
                    continue
                stops = stops[a:b+1] if a < b else stops[a:] + stops[:b+1]
            for sid in stops:
                served[sid].add(k)
    result = []
    for sid, h in rows.items():
        lines = [routes[k] for k in sorted(served[sid])]
        by_line = [sorted(hex(t) for t in x.tags if hex(t) in tags and tags[hex(t)]['leaf'])
                   for x in lines]
        choices = {k for options in by_line for k in options}
        result.append(dict(id=sid, name=h.name, depot=sid in depots,
                           lines=[x.name for x in lines], candidates=sorted(choices), by_line=by_line,
                           tags=[hex(t) for t in h.tags if hex(t) in tags]))
    return dict(rows=result, tags=tags)


def replace_owner(old, tags, root, owner):
    check(root in tags and tags[root]['root'] == root and owner in tags
          and tags[owner]['root'] == root and tags[owner]['leaf'], '请在所选分类树下指定已有的末级标签。')
    if [hex(k) for k in old if tags.get(hex(k), {}).get('root') == root] == [owner]:
        return old
    return tuple(k for k in old if tags.get(hex(k), {}).get('root') != root) + (int(owner, 16),)


def plan(raw, fleet, rows, tags, root, edits):
    check(isinstance(edits, dict) and edits and edits.keys() <= rows.keys(), '请选择有效的对象。')
    spans, changes = [], []
    if fleet:
        original = {k: (x.name, x.code) for k, x in rows.items()}
        expected = dict(original)
    else:
        expected = {k: x.tags for k, x in rows.items()}
    for ident in sorted(edits):
        obj, value = rows[ident], edits[ident]
        if fleet:
            check(isinstance(value, dict) and value and value.keys() <= {'name', 'code'})
            name, code = target = value.get('name', obj.name), value.get('code', obj.code)
            if target == original[ident]:
                continue
            for text, old, limit in ((name, obj.name, 80), (code, obj.code, 40)):
                if text != old:
                    check(isinstance(text, str) and text.strip() == text and text.isprintable()
                          and len(text.encode('utf-8')) <= limit, '全名和短代码限 80 和 40 个 UTF-8 字节，不能含控制符或首尾空格。')
            check(bool(name) or name == obj.name, '全名不能为空。')
            spans.append((*obj.span, string(name) + string(code)))
            changes.append(dict(id=ident, before=original[ident], after=target))
        else:
            check(isinstance(value, str) and isinstance(root, str))
            target = replace_owner(obj.tags, tags, root, value)
            if target == obj.tags:
                continue
            p, n = obj.tag_span
            check(raw[p:p+n] == ls._tag_list(obj.tags))
            spans.append((p, n, ls._tag_list(target)))
            changes.append(dict(id=ident, name=obj.name, before=list(map(hex, obj.tags)),
                                after=list(map(hex, target))))
        expected[ident] = target
    check(changes, '没有待写入的改动。')
    result = dict(changes=changes, blocked=False)
    if fleet:
        old, new = conflicts(original), conflicts(expected)
        result.update(duplicates=new, blocked=new_conflicts(old, new))
        if result['blocked']:
            return raw, result
    patched = sc._apply_spans(raw, spans)
    after = vehicles(patched) if fleet else stations(patched)
    actual = {k: (x.name, x.code) if fleet else x.tags for k, x in after.items()}
    check(actual == expected and list(rows) == list(after), '副本对象回读不一致，已停止写入。')
    return patched, result


def dispatch(path, request):
    from toolkit_backend import write_output
    mark, header, raw, offset = read_save(path)
    check(header[:12] in binary.MODERN_SAVE_PREFIXES and binary.require_verified_save(header)['safe_to_write'],
          '批量管理目前支持 1.20.4 / 1.20.5 存档。')
    fleet = request['operation'] == 'fleetNames'
    rows = vehicles(raw) if fleet else stations(raw)
    tags = branches(raw) if not fleet else {}
    if 'edits' not in request and not request.get('apply'):
        if fleet:
            try:
                tags = branches(raw)
            except ValueError:
                pass
        catalog = fleet_catalog if fleet else station_catalog
        data = catalog(raw, rows, tags, ls.read_routes(raw), sr.read_schedule_assignments(raw))
        return dict(source_fingerprint=mark, **data)
    check(mark == request.get('source_fingerprint'), '存档已变化，请重新读取后再写入')
    root = request.get('root')
    patched, result = plan(raw, fleet, rows, tags, root, request.get('edits'))
    signature = [mark, request['operation'], root, result['changes']]
    digest = hashlib.sha256(json.dumps(signature, sort_keys=True).encode()).hexdigest()
    if not request.get('apply'):
        return dict(preview_hash=digest, **result)
    check(not result['blocked'] and request.get('preview_hash') == digest, '存在新增重名或预览已失效。')
    return write_output(path, Path(request['output']), header, raw, patched, dict(
        source_fingerprint=mark, action=request['operation'], game_loaded=False,
        operation_verified=False, **result), offset, 3)
