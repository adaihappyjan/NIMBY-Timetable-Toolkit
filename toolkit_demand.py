"""Read the active demand table and patch selected weights in a new save only."""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
import struct

import toolkit_binary as core
import toolkit_pax as pax
from toolkit_linestyle import Reader, check, uv

# Km, last km (inclusive), step. Each segment also stores the number of nodes.
GRID = ((5,95,5), (100,480,20), (500,2400,100), (2500,9500,500), (10000,20000,1000))
ANCHOR = b'\x05\x0a\xbe\x01\x0a\x13'
INVALID = '无法唯一确认存档需求曲线，请改用游戏导出的 TSV 文件。'
BAD = '需求曲线数值或范围无效，请重新读取。'


def _curve(r, modern):
    key = r.num()
    check(key == r.num())
    linked = r.num(1)
    # A customized local copy can still retain its source resource key.
    has_resource = r.num(1)
    check(has_resource or not linked)
    if has_resource:
        check(r.num() == 4 and r.text())
    name = r.text()
    check(name)
    offsets = {}
    def weights(field, count):
        values = struct.unpack_from(f'<{count}f', r.buf, r.pos)
        check(all(0 <= v <= 1 for v in values))
        offsets.setdefault(field, []).extend(range(r.pos, r.pos+count*4, 4))
        r.pos += count*4
        return values
    weights('origin', 168)
    weights('destination', 168)
    check(r.num() == len(GRID))
    for start, end, step in GRID:
        check((r.ident(), r.ident(), r.ident()) == (start, end, step))
        count = r.num()
        check(count == (end-start)//step+1)
        weights('distance', count)
    if modern:
        seconds = struct.unpack_from('<168f', r.buf, r.pos)
        check(all(math.isfinite(x) and x >= 0 for x in seconds))
        offsets['return_s'] = list(range(r.pos, r.pos+168*4, 4))
        r.pos += 168*4
        weights('commuter_p', 168)
    return dict(id=hex(key), name=name, linked=bool(linked), offsets=offsets)


def locate(raw, modern):
    # Workshop definitions can repeat later in the file. Require the whole
    # active map, starting with the unlinked population record (key zero).
    anchor = raw.find(ANCHOR)
    tables = []
    while anchor >= 0:
        pos = anchor - 336*4
        for start in range(max(0, pos-2056), pos-5):
            if raw[start] == 0 or raw[start+1:start+5] != bytes(4):
                continue
            try:
                r = Reader(raw, start)
                count = r.num(127)
                check(r.num() == r.num() == r.num() == r.num() == 0 and r.text() and r.pos == pos)
                r.pos = start + len(uv(count))
                rows = [_curve(r, modern) for _ in range(count)]
                check(len({row['id'] for row in rows}) == count)
                # Adjacent settings signature observed in both supported models.
                # Model 246 also stores 4 before the resource list. The
                # complete list and fixed trailer still have to match.
                check(r.num() in ((0, 2, 4) if modern else (0, 2)))
                if modern:
                    for _ in range(r.num(4096)):
                        check(r.text() and r.num() == 1 and r.num() == r.num() == 0)
                check(r.num() == 0 and raw[r.pos:r.pos+8] == struct.pack('<d', 1.25))
                tables.append(rows)
            except (ValueError, struct.error):
                continue
        anchor = raw.find(ANCHOR, anchor+1)
    check(len(tables) == 1, INVALID)
    return tables[0]


def _scale(field):
    return 1 if field == 'return_s' else 100


def public(raw, curve):
    data = {field: [format(struct.unpack_from('<f',raw,pos)[0]*_scale(field), '.9g') for pos in offsets]
            for field, offsets in curve['offsets'].items()}
    return dict(id=curve['id'], name=curve['name'], linked=curve['linked'], data=data)


def dispatch(path: Path, request: dict):
    from toolkit_backend import write_output
    from toolkit_workspace import read_save
    mark, header, raw, offset = read_save(path)
    core.require_verified_save(header)
    modern = header[:12] in core.MODERN_SAVE_PREFIXES
    check(int.from_bytes(header[16:20], 'little') == (246 if modern else 230), INVALID)
    curves = locate(raw, modern)
    if 'changes' not in request and 'pax_changes' not in request and not request.get('apply'):
        result = dict(save=str(path), fingerprint=mark, curves=[public(raw, row) for row in curves],
                      save_release=core.save_version_info(header)['save_release'])
        if modern:
            try:
                _, _, snapshot = pax.locate(raw, curves)
            except ValueError:
                result['pax_warning'] = pax.INVALID
            else:
                result['pax'] = dict(**snapshot, icons=list(pax.catalog(raw, path).values()))
        return result
    check(request.get('fingerprint') == mark, '存档已变化，请重新读取后再写入')
    target = next((c for c in curves if c['id'] == request.get('curve')), None)
    changes = request.get('changes', [])
    settings = request.get('pax_changes', [])
    check(target and isinstance(changes, list) and isinstance(settings, list)
          and (changes or settings) and (not changes or not target['linked'])
          and len(changes) <= (757 if modern else 421), BAD)
    edits, report = {}, []
    for entry in changes:
        check(isinstance(entry,list) and len(entry) == 3, BAD)
        field, index, value = entry
        check(isinstance(field,str) and field in target['offsets'] and type(index) is int
              and 0 <= index < len(target['offsets'][field])
              and type(value) in (int,float) and 0 <= value <= (86400 if field == 'return_s' else 100), BAD)
        position = target['offsets'][field][index]
        scale = _scale(field)
        encoded = struct.pack('<f', value/scale)
        check(position not in edits and encoded != raw[position:position+4], BAD)
        edits[position] = encoded
        report.append(dict(field=field, index=index, before=struct.unpack_from('<f',raw,position)[0]*scale,
                           after=struct.unpack('<f',encoded)[0]*scale))
    pax_report, resources = [], {}
    if settings:
        check(modern, pax.INVALID)
        start, end, snapshot = pax.locate(raw, curves)
        revised, pax_report, resources = pax.revise(snapshot, target, settings, pax.catalog(raw, path))
        block = pax.encode(revised)
    digest = hashlib.sha256(json.dumps([mark,target['id'],changes,settings,resources]).encode()).hexdigest()
    result = dict(source_fingerprint=mark, curve=target['id'], name=target['name'], changes=report,
                  pax_changes=pax_report)
    if not request.get('apply'):
        return dict(**result, preview=True, preview_hash=digest)
    check(request.get('preview_hash') == digest, '方案已经改变或没有预览，请先重新预览')
    patched = bytearray(raw)
    for pos, value in edits.items():
        patched[pos:pos+4] = value
    check(locate(patched, modern) == curves, INVALID)
    result_bytes = bytes(patched)
    for pos, value in edits.items():
        check(result_bytes[pos:pos+4] == value, BAD)
        patched[pos:pos+4] = raw[pos:pos+4]
    check(patched == raw, BAD)
    if settings:
        patched = result_bytes[:start] + block + result_bytes[end:]
        shifted = locate(patched, modern)
        check(pax.locate(patched, shifted) == (start, start+len(block), revised), pax.INVALID)
        check([public(patched, row) for row in shifted] ==
              [public(result_bytes, row) for row in curves], INVALID)
        result_bytes = patched
    return write_output(path, Path(request['output']), header, raw, result_bytes,
                        dict(**result, action='demand', game_loaded=False, operation_verified=False), offset, 3)
