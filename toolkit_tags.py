"""Append-only NIMBY tag trees. Templates contain names, never save IDs."""
from __future__ import annotations

import hashlib
import json
from collections import defaultdict
from itertools import groupby
from pathlib import Path

import toolkit_binary as core
from toolkit_linestyle import Reader, check, string, tag_table, uv

BUILTINS = {hex(n) for start, stop in ((101, 111), (201, 208), (301, 305),
                                      (401, 412), (501, 528)) for n in range(start, stop+1)}
ROOT = '0x0'
CUSTOM = (0xffffffff, 0, 0, 0)
MAX_DEPTH = 16
MAX_CUSTOM = 4096
INVALID = '标签表、编号或父子索引校验失败，已停止写入。'
BAD_PATH = '标签路径无效。每级名称限 40 个 UTF-8 字节，最多 16 级。'


def inspect(raw, *, model=230, readonly=False):
    table = tag_table(raw)
    check(table and table.start >= 3, INVALID)
    # The observed last-issued ID is doubled, not a count or a free slot.
    # Accept only the three-byte range bounded by the reader's small ID limit.
    r = Reader(raw, table.start - 3)
    last = r.ident()
    check(r.pos == table.start and 10000 <= last < 0x80000, INVALID)
    check({k for k, a in table.attributes.items() if a[1]} == BUILTINS, INVALID)
    groups = [p for p, _ in groupby(table.pairs, key=lambda pair: pair[0])]
    check(len(groups) == len(set(groups)), INVALID)
    rows = []
    for key, tag in table.tags.items():
        builtin = key in BUILTINS
        if not builtin:
            check(10000 < int(key, 16) <= last, INVALID)
            attr = table.attributes[key]
            # Model 246 stores non-default opaque values on user tags. Never
            # interpret or normalize them. The entire definition is copied.
            if not readonly:
                check(attr == CUSTOM or (model == 246 and attr[0] >> 24 == 255
                                         and attr[1:] == CUSTOM[1:]), INVALID)
        node, path = key, []
        while node != ROOT:
            check(len(path) < MAX_DEPTH and (node in BUILTINS) == builtin, INVALID)
            path.append(table.tags[node]['name'])
            node = table.tags[node]['parent']
        rows.append(dict(**tag, builtin=builtin, path=path[::-1]))
    rows.sort(key=lambda row: int(row['id'], 16))
    return table, last, rows


def validate(paths):
    check(isinstance(paths, list) and 0 < len(paths) <= MAX_CUSTOM, '请提供 1 至 4096 条标签路径。')
    for path in paths:
        check(isinstance(path, list) and 1 <= len(path) <= MAX_DEPTH, BAD_PATH)
        for name in path:
            check(isinstance(name, str) and name.strip() and name.lstrip("\t") == name.strip()
                  and all(ch.isprintable() for ch in name.strip()) and len(name.encode('utf-8')) <= 40, BAD_PATH)


def merge(raw, table, last, rows, paths, *, model=230):
    validate(paths)
    siblings = defaultdict(list)
    for row in rows:
        siblings[row['parent'], row['name']].append(row['id'])
    additions, reused = [], set()
    for path in paths:
        parent = ROOT
        for depth, name in enumerate(path, 1):
            matches = siblings[parent, name]
            if matches:
                check(len(matches) == 1 and matches[0] not in BUILTINS,
                      '与内置标签或同级重名标签冲突，请更换名称或上级。')
                parent = matches[0]
                if parent in table.tags:
                    reused.add(parent)
                continue
            last += 1
            check(last < 0x80000 and len(table.tags)+len(additions) < MAX_CUSTOM+len(BUILTINS),
                  '标签数量或编号已达到工具箱支持的上限。')
            key = hex(last)
            additions.append(dict(id=key, name=name, parent=parent, path=path[:depth], builtin=False))
            matches.append(key)
            parent = key
    if not additions:
        return raw, additions, len(reused)
    count = uv(len(table.tags) + len(additions))
    # Retain all old definitions verbatim and keep each sibling group contiguous.
    definitions = raw[table.start + len(uv(len(table.tags))):table.index_start]
    children = defaultdict(list)
    for parent, child in table.pairs:
        children[parent].append(child)
    new_defs = bytearray()
    for row in additions:
        children[row['parent']].append(row['id'])
        new_defs += uv(int(row['id'], 16)*2)*2 + uv(int(row['parent'], 16)*2)
        new_defs += string(row['name']) + b''.join(map(uv, CUSTOM))
    index = b''.join(uv(int(p, 16)*2) + uv(int(k, 16)*2) for p, ids in children.items() for k in ids)
    patched = b''.join((raw[:table.start-3], uv(last*2), count, definitions, new_defs,
                        count, index, raw[table.end:]))
    after, counter, result = inspect(patched, model=model)
    check(table.attributes.items() <= after.attributes.items(), INVALID)
    check(counter == last and result == rows + additions and after.start == table.start
          and patched[after.end:] == raw[table.end:]
          and [pair for pair in after.pairs if pair[1] in table.tags] == table.pairs, INVALID)
    return patched, additions, len(reused)


def dispatch(path: Path, request: dict):
    from toolkit_backend import write_output
    from toolkit_workspace import read_save
    mark, header, raw, offset = read_save(path)
    core.require_verified_save(header)
    check(int.from_bytes(header[16:20], 'little') == (246 if header[:12] in core.MODERN_SAVE_PREFIXES else 230),
          INVALID)
    model = int.from_bytes(header[16:20], 'little')
    if 'paths' not in request and not request.get('apply'):
        _, _, rows = inspect(raw, model=model, readonly=True)
        try:
            inspect(raw, model=model)
        except ValueError:
            return dict(save=str(path), fingerprint=mark, tags=rows, readonly=True)
        return dict(save=str(path), fingerprint=mark, tags=rows, readonly=False)
    table, last, rows = inspect(raw, model=model)
    check(request.get('fingerprint') == mark, '存档已变化，请重新读取后再写入')
    paths = request.get('paths')
    patched, additions, reused = merge(raw, table, last, rows, paths, model=model)
    digest = hashlib.sha256(json.dumps([mark, paths, additions], sort_keys=True).encode()).hexdigest()
    result = dict(source_fingerprint=mark, additions=additions, reused=reused, total=len(rows)+len(additions))
    if not request.get('apply'):
        return dict(**result, preview=True, preview_hash=digest)
    check(additions and request.get('preview_hash') == digest, '方案已经改变或没有预览，请先重新预览')
    return write_output(path, Path(request['output']), header, raw, patched,
                        dict(**result, action='tag-tree', game_loaded=False, operation_verified=False), offset, 3)
