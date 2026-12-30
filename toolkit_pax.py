"""Model 246 passenger settings, anchored to the validated active demand map."""
from copy import deepcopy
import struct

import toolkit_linestyle as icons
from toolkit_linestyle import Reader, check, string, uv

INVALID = '无法唯一确认乘客设置，已停用分类与寻路编辑。'
BAD = '乘客设置无效，请检查分类、权重与寻路参数。'
BUILTIN = b'\0' + string('icons') + string('textures/pax_category/icon_sax_0.svg')
DEFAULT = [100] + [0] * 19
LIMITS = dict(bias=240, delay=600, fare_km=4, fare_allowance=20, speed=200, slow_s=3600)
FLOATS = ('bias', 'fare_km', 'fare_allowance')


def _category(r):
    name, profile = r.text(), r.num(3)
    if r.buf.startswith(BUILTIN, r.pos):
        key = 'builtin'
        r.pos += len(BUILTIN)
    elif r.buf.startswith(bytes(3), r.pos):
        key = ''
        r.pos += 3
    else:
        key = icons._resource_key(r)
    return dict(name=name, profile=profile, icon=key)


def _profile(r):
    row = dict(path_name=r.text())
    for field, limit in LIMITS.items():
        if field in FLOATS:
            value, = struct.unpack_from('<f', r.buf, r.pos)
            r.pos += 4
        else:
            value = r.ident()
        check(0 <= value <= limit)
        row[field] = value
    return row


def encode(data):
    block = bytearray()
    for row in data['categories']:
        key = row['icon']
        block += string(row['name']) + uv(row['profile'])
        block += BUILTIN if key == 'builtin' else icons._resource_ref(key) if key else bytes(3)
    for row in data['paths']:
        block += string(row['path_name'])
        for field in LIMITS:
            value = row[field]
            block += struct.pack('<f', value) if field in FLOATS else uv(2 * value)
    block += uv(len(data['weights']))
    for key, values in data['weights'].items():
        block += uv(int(key, 16))
        for weight in values:
            block += uv(2 * weight)
    return bytes(block)


def _parse(raw, start, boundary):
    r = Reader(raw, start)
    categories = [_category(r) for _ in range(20)]
    paths = [_profile(r) for _ in range(4)]
    weights = {}
    for _ in range(r.num(127)):
        key = hex(r.num())
        row = [r.ident() for _ in range(20)]
        check(key not in weights and max(row) <= 100)
        weights[key] = row
    end = r.pos
    # Do not treat the following global settings and object pairs as editable.
    check(r.num() in (0, 2, 4))
    r.num(172800)
    for _ in range(r.num(16384)):
        r.num()
        r.ident()
    check(r.pos == boundary)
    data = dict(categories=categories, paths=paths, weights=weights)
    check(encode(data) == raw[start:end])
    return start, end, data


def locate(raw, curves):
    population = curves[0]
    t = (population['offsets']['origin'][0] - len(string(population['name']))
         - 4 - len(uv(len(curves))))
    found = None
    candidates = 0
    # Two track spacings and a pathfinding factor precede the 20 fixed slots.
    # Bound both the scan and the number of variable-length parses.
    for start in range(t - 168, max(11, t - 524288), -1):
        x, y, factor = struct.unpack_from('<fff', raw, start - 12)
        if not (0.01 <= x <= 500 and 0.01 <= y <= 500 and 0 <= factor <= 1):
            continue
        candidates += 1
        check(candidates <= 4096, INVALID)
        try:
            candidate = _parse(raw, start, t)
        except (ValueError, struct.error):
            continue
        check(found is None, INVALID)
        found = candidate
    check(found, INVALID)
    return found


def catalog(raw, path):
    return icons.icon_catalog(raw, private_root=path.resolve().parent / 'mods', model='pax_category')


def revise(snapshot, target, changes, available):
    check(isinstance(changes, list) and len(changes) <= 89, BAD)
    revised = deepcopy(snapshot)
    seen, report, resources = set(), [], {}
    for item in changes:
        check(isinstance(item, list) and len(item) == 3, BAD)
        field, index, value = item
        check(isinstance(field, str) and type(index) is int and (field, index) not in seen, BAD)
        seen.add((field, index))
        if field == 'weights':
            check(index == 0 and isinstance(value, list) and len(value) == 20 and
                  all(type(n) is int and 0 <= n <= 100 for n in value) and sum(value) > 0, BAD)
            row, key = revised['weights'], target['id']
            before = row.get(key, DEFAULT)
        else:
            group = 'categories' if field in ('name', 'profile', 'icon') else 'paths'
            check(0 <= index < len(revised[group]), BAD)
            row, key = revised[group][index], field
            check(field in row, BAD)
            before = row[key]
            if field in ('name', 'path_name'):
                check(isinstance(value, str) and len(value.encode('utf-8')) <= 128
                      and value.isprintable(), BAD)
            elif field == 'profile':
                check(type(value) is int and 0 <= value <= 3, BAD)
            elif field == 'icon':
                check(isinstance(value, str), BAD)
                if value not in ('', 'builtin'):
                    check(value in available, '该乘客图标未启用或已变化，请重新读取存档。')
                    resources[value] = available[value]['digest']
            else:
                check(type(value) in ((int, float) if field in FLOATS else (int,))
                      and 0 <= value <= LIMITS[field], BAD)
                check(field != 'speed' or value == 0 or value >= 5, BAD)
                if field in FLOATS:
                    value, = struct.unpack('<f', struct.pack('<f', value))
        check(value != before, BAD)
        row[key] = value
        report.append(dict(field=field, index=index, before=before, after=value))
    return revised, report, resources
