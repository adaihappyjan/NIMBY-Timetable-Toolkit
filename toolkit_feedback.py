"""Bounded local feedback. Never serialize requests, task history or raw exceptions."""
from __future__ import annotations

import contextlib
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import threading
import time

from toolkit_binary import save_version_info
from toolkit_workspace import atomic_store

LIMIT = 100
LOCK = threading.Lock()
ACTIONS = set("""
    autotrack workspace inventory compare map-data network-diff find-reference
    network-read save-overview save-health line-timetable operating-rules
    operating-rule-write timetable-write station-name-write track-geometry
    ops-analyze align-coords analyze recover-template fix-tasks batch-migrate
    extension readiness settings config/save-dir cleanup/preview cleanup/execute
    cleanup/protect icons/generate icons/local icons/draft workspace/state
    workspace/diagnostic workspace/install-mod workspace/log script/generate
    script/validate vehicle/import vehicle/generate map/export tilecache/action
    update/install update/check task/start task/status task/cancel ui
""".split())
OPERATIONS = set("""
    catalog pair batch timeline audit corridor accounting line-style tag-tree demand
    preview discover track timetable
""".split())
CODES = set("""
    REGISTRY RECORD-DUPLICATE STATION-BOUNDARY STATION-TAGS LINE-BOUNDARY
    LINE-SCHEDULE LINE-OWNER LINE-BRANCH STATION-RECORD LINE-RECORD SCHEDULE-RECORD
    STATION-ORDER LINE-ORDER SCHEDULE-ORDER NO-RESULT TRACK-RECORD OBJECT-TYPE
""".split())
NUMBERS = set("""
    model ms exit kind matches found expected first missing stations lines tags
    track_nodes track_types nodes changes curves groups conflicts actual slot track_count
""".split())
FIELDS = {
    'action': ACTIONS, 'operation': OPERATIONS,
    'track_direction': {'forward', 'reverse', 'left', 'right'},
    'phase': {'read', 'preview', 'write', 'request', 'startup', 'runtime'},
    'script': set('app startup autotrack demand iconpack linestyle livefiles locale metro metro-poster '
                  'stationnames tagtree tilecache tutorial ui-icons workspace'.split()),
    'event': {'script', 'error', 'rejection'},
    'status': {'started', 'ok', 'failed', 'cancelled', 'blocked'},
    'code': CODES,
    'error': set('StructureError RuntimeError ValueError TypeError IndexError KeyError OSError '
                 'FileNotFoundError FileExistsError PermissionError TimeoutError ConnectionError '
                 'JSONDecodeError UnicodeDecodeError RouteConflict AssertionError error '
                 'Error ReferenceError RangeError SyntaxError'.split()),
}
PATTERNS = {
    'utc': r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ', 'id': r'[a-f0-9]{8}',
    'toolkit': r'\d{1,5}\.\d{1,5}\.\d{1,5}', 'game': r'\d{1,5}\.\d{1,5}\.\d{1,5}',
    'at': r'(?:toolkit_[a-z0-9_]{1,40}:\d{1,6})(?:>toolkit_[a-z0-9_]{1,40}:\d{1,6}){0,2}',
    'line': r'[0-9]{1,6}',
}


def _known_message(text):
    # Only verbatim, built-in diagnostics from the shipped translation catalog.
    # Formatted values (e.g. station names and OS error paths) never qualify.
    if isinstance(text, str) and 4 <= len(text) <= 180 and not any(c in text for c in '\r\n{}'):
        from toolkit_locale import messages
        with contextlib.suppress(OSError, ValueError):
            return text in messages()
    return False


def _safe(row):
    result = {}
    if isinstance(row, dict):
        for key, value in row.items():
            if key in NUMBERS and type(value) is int and -2**32 <= value <= 2**32:
                result[key] = value
            elif isinstance(value, str) and len(value) <= 180:
                if (value in FIELDS.get(key, ()) or
                        (key in PATTERNS and re.fullmatch(PATTERNS[key], value, flags=re.ASCII)) or
                        (key == 'reason' and _known_message(value))):
                    result[key] = value
    return result


def failure(exc):
    """Code locations without frame locals, absolute paths or source lines."""
    result = {'error': type(exc).__name__}
    with contextlib.suppress(Exception):
        frames = []
        tb = exc.__traceback__
        while tb:
            code = tb.tb_frame.f_code
            name = Path(code.co_filename).stem
            if name.startswith('toolkit_') and code.co_name != 'check':
                frames.append(f'{name}:{tb.tb_lineno}')
            tb = tb.tb_next
        result['at'] = '>'.join(frames[-3:])
        from toolkit_linestyle import StructureError
        if isinstance(exc, StructureError):
            result.update(code=exc.code, **exc.counts)
        elif _known_message(str(exc)):
            result['reason'] = str(exc)
    return _safe(result)


def context(action, payload, save_dir=None):
    info = {'action': action, 'phase': 'read'}
    with contextlib.suppress(Exception):
        if action in ('workspace', 'autotrack'):
            info['operation'] = payload.get('operation')
        track_plan = action == 'autotrack' and payload.get('operation', 'preview') == 'preview'
        if track_plan:
            info.update(track_count=payload.get('track_count'), track_direction=payload.get('track_direction'))
        workspace_plan = action == 'workspace' and (
            payload.get('operation') == 'batch' or
            any(k in payload for k in ('selected', 'changes', 'icon_assignments', 'paths')))
        if payload.get('preview') or track_plan or workspace_plan:
            info['phase'] = 'preview'
        if payload.get('apply') or (not payload.get('preview') and action in {
                'station-name-write', 'align-coords', 'operating-rule-write', 'timetable-write',
                'batch-migrate', 'recover-template', 'fix-tasks', 'extension'}):
            info['phase'] = 'write'
        if save_dir and payload.get('save'):
            path = Path(payload['save']).resolve()
            if path.parent == save_dir.resolve() and path.suffix.lower() == '.nimbyrails5' and path.is_file():
                with path.open('rb') as stream:
                    header = stream.read(20)
                if len(header) == 20 and header.startswith(b'NMBY'):
                    info.update(game=save_version_info(header)['save_release'],
                                model=int.from_bytes(header[16:20], 'little'))
    return _safe(info)


def ui_event(payload):
    if not isinstance(payload, dict):
        return {}
    event = _safe({key: payload.get(key) for key in ('phase', 'event', 'script', 'line', 'error')})
    if event.get('phase') in ('startup', 'runtime') and event.get('event'):
        return dict(event, action='ui')
    return {}


def _read(path):
    try:
        if path.stat().st_size <= 256 * 1024:
            rows = json.loads(path.read_text('utf-8')).get('events')
            if isinstance(rows, list):
                return [entry for row in rows[-LIMIT:] if (entry := _safe(row)).get('status')]
    except (OSError, ValueError, AttributeError, RecursionError):
        pass
    return []


def record(root, version, info, status, *, token='', started=None, result=None, diagnostic=None):
    """Keep one row per task, even when a worker exits without a result."""
    try:
        row = dict(info, toolkit=version, status=status, id=token[:8],
                   utc=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'))
        if started is not None:
            row['ms'] = max(0, round((time.time() - started) * 1000))
        if result:
            for key in ('stations', 'lines', 'tags', 'track_types', 'track_nodes', 'nodes',
                        'changes', 'curves', 'groups', 'conflicts'):
                value = result.get(key)
                if isinstance(value, list):
                    row[key] = len(value)
                elif type(value) is int:
                    row[key] = value
            if 'station_count' in result:
                row['stations'] = result['station_count']
        if isinstance(diagnostic, dict):
            for key in ('code', 'error', 'reason', 'at', 'kind', 'expected', 'actual', 'slot', 'first',
                        'found', 'matches', 'missing', 'exit'):
                if key in diagnostic:
                    row[key] = diagnostic[key]
        row = _safe(row)
        path = root / 'logs' / 'feedback.json'
        with LOCK:
            rows = _read(path)
            if row.get('id'):
                rows = [old for old in rows if old.get('id') != row['id']]
            atomic_store(path, {'events': [*rows[-(LIMIT-1):], row]})
        return True
    except Exception:
        # A full disk or locked log must never change task or save semantics.
        return False


def export(root, version, language='zh-CN'):
    from toolkit_locale import translate_message
    with LOCK:
        rows = _read(root / 'logs' / 'feedback.json')
    lines = [f'NIMBY Timetable Toolkit v{version} | UTC | {len(rows)} events']
    for row in rows:
        if 'reason' in row:
            row['reason'] = translate_message(row['reason'], language)
        lines.append(' '.join(f'{k}={v}' for k, v in row.items()))
    return '\n'.join(lines) + '\n'
