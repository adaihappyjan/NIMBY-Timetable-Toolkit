"""Offline ORM coverage and a narrow editor for the game's local ORM overlay."""
from __future__ import annotations

import contextlib
import json
import math
import os
from pathlib import Path
import sqlite3
import tempfile
import threading
import time

from toolkit_tilecache import read_config, SERVICE, STYLES, tile_key, urls
from toolkit_tilewatch import game_running

_map_lock = threading.Lock()


def coverage(root: Path, style: str, zoom: str) -> dict:
    if style not in STYLES or zoom not in {'all', *map(str, range(20))}:
        raise ValueError('无效的图层或缩放级别')
    db = Path(read_config(root)['directory']) / SERVICE / 'tiles.sqlite3'
    prefix = style + '/' + ('' if zoom == 'all' else zoom + '/')
    summary = dict(style=style, zoom=zoom, count=0, fresh=0, cells=[], latest=None)
    if not db.is_file():
        return summary
    # Use the primary key range. Never load PNGs, touch LRU times or start a service.
    now = time.time()
    cells = {}
    latest = 0
    limit = 19
    with contextlib.closing(sqlite3.connect(db.as_uri() + '?mode=ro', uri=True, timeout=2)) as conn:
        for key, expires, used in conn.execute(
                'SELECT key,expires,used FROM tiles WHERE key>=? AND key<?',
                (prefix, prefix[:-1] + '0')):
            try:
                _, z, x, y = tile_key('/tiles/' + key)[:-4].split('/')
                z, x, y = int(z), int(x), int(y)
            except ValueError:
                continue
            fresh = int(expires > now)
            summary['count'] += 1
            summary['fresh'] += fresh
            if used > latest:
                latest = used
                summary['latest'] = [z, x, y]
            shift = max(0, z - limit)
            pos = (z - shift, x >> shift, y >> shift)
            counts = cells.setdefault(pos, [0, 0])
            counts[0] += 1
            counts[1] += fresh
            # Bound the map even for very large caches. Never merge styles.
            while len(cells) > 4096:
                smaller = {}
                limit -= 1
                for (level, col, row), (total, valid) in cells.items():
                    delta = max(0, level - limit)
                    group = (level - delta, col >> delta, row >> delta)
                    values = smaller.setdefault(group, [0, 0])
                    values[0] += total
                    values[1] += valid
                cells = smaller
    summary['cells'] = [[*pos, *counts] for pos, counts in sorted(cells.items())]
    summary['resolution'] = limit
    return summary


def _map_path():
    return Path(os.environ['APPDATA']) / 'Weird and Wry' / 'NIMBY Rails' / 'usermap.json'


def _read(path, url):
    raw = path.read_bytes()
    doc = json.loads(raw.decode('utf-8-sig'))
    def matches(entry):
        return entry.get('origin', {}).get('http', {}).get('url') == url
    layers = [f['global'] for f in doc['filters'] if matches(f.get('locator', {}))]
    if len(layers) != 1 or sum(map(matches, doc['stack'])) != 1:
        raise ValueError('未找到唯一的本机标准铁路图层')
    opacity = layers[0]['opacity']
    for k in ('from_value', 'to_value', 'from_zoom', 'to_zoom'):
        if type(opacity[k]) not in (float, int) or not math.isfinite(opacity[k]) or (
                k.endswith('_value') and not 0 <= opacity[k] <= 1):
            raise ValueError('无法识别图层的不透明度')
    return raw, doc, layers[0]


def layer_info(root: Path):
    if 'APPDATA' not in os.environ:
        return {'found': False}
    try:
        path = _map_path()
        url = urls(read_config(root))['standard']
        _, _, layer = _read(path, url)
        backup = root / 'orm-usermap-before.json'
        opacity = layer['opacity']
        return dict(found=True, visible=bool(layer['display']), restore=backup.is_file(),
                    **{k: opacity[k] for k in ('from_value', 'to_value', 'from_zoom', 'to_zoom')})
    except (OSError, KeyError, TypeError, AttributeError, ValueError):
        return {'found': False}


def _replace(path: Path, raw: bytes, updated: bytes, running):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        partial = Path(tmp.name)
        tmp.write(updated)
    try:
        if running() or path.read_bytes() != raw:
            raise RuntimeError('游戏正在运行或设置已变化，请退出游戏后重试')
        partial.replace(path)
    finally:
        partial.unlink(missing_ok=True)


def change_opacity(root: Path, restore=False, running=game_running, expected=None):
    """Only change the two opacity endpoints. Never replace the user's entire map from backup."""
    with _map_lock:
        if running():
            raise RuntimeError('请退出游戏后再调整铁路图层')
        path = _map_path()
        url = urls(read_config(root))['standard']
        raw, doc, layer = _read(path, url)
        op = layer['opacity']
        if expected is not None and expected != op:
            raise RuntimeError('图层已手动更改，已取消调整')
        backup = root / 'orm-usermap-before.json'
        if restore:
            values = _read(backup, url)[2]['opacity']
        else:
            values = dict(from_value=max(.45, op['from_value']), to_value=max(.7, op['to_value']))
        if all(op[k] == values[k] for k in ('from_value', 'to_value')):
            return
        if not restore:
            root.mkdir(parents=True, exist_ok=True)
            if not backup.exists():
                with backup.open('xb') as f:
                    f.write(raw)
            _read(backup, url)
        op.update({k: values[k] for k in ('from_value', 'to_value')})
        updated = json.dumps(doc, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode('utf-8')
        _replace(path, raw, updated, running)
