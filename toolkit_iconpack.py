"""Build and edit private NIMBY Rails icon packs while keeping stable paths."""
from __future__ import annotations

import base64
import binascii
import hashlib
import io
import json
import re
import struct
import tempfile
import threading
import time
import unicodedata
import uuid
import zipfile
import zlib
from pathlib import Path

from toolkit_modcatalog import mod_sections

SIDE = 64
MAX_ICONS = 128
MAX_BODY = 3_100_000
PACK_ID = re.compile(r'tkt_icons_[0-9a-f]{12}')
DELETED_ID = re.compile(r'deleted-(\d{19})-[0-9a-f]{8}')
_LOCK = threading.RLock()


def _name(value, *, filename=False):
    if not isinstance(value, str):
        raise ValueError('请检查图标包名称、作者和图标名称。')
    value = unicodedata.normalize('NFC', value).strip()
    if (not value or len(value) > 48 or value.endswith('.') or
            any(unicodedata.category(c).startswith('C') for c in value) or
            re.search(r'[\r\n\u2028\u2029\[\]=;#]', value)):
        raise ValueError('名称须为单行文本，最多 48 个字符，请移除特殊符号。')
    if filename and (re.search(r'[/\\:*?"<>|]', value) or
                     re.fullmatch(r'(?i)(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])', value.split('.')[0].strip())):
        raise ValueError('图标名称不能用作文件名，请重命名。')
    return value


def _chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))


def _badge(value):
    if not isinstance(value, dict):
        return None
    value = dict(value)
    for key in ('bg','fg'):
        if re.fullmatch(r'#[0-9a-fA-F]{3}', str(value.get(key))):
            value[key] = '#' + ''.join(c*2 for c in value[key][1:])
    text = value.get('text')
    if (not isinstance(text, str) or not 1 <= len(text) <= 8 or not text.isprintable()
            or value.get('shape') not in ('round','circle','pill','plain')
            or not all(re.fullmatch(r'#[0-9a-fA-F]{6}', str(value.get(k))) for k in ('bg','fg'))):
        return None
    return {k:value[k] for k in ('text','shape','bg','fg')}


def _png(encoded, badge=None):
    stride = 4 * SIDE
    try:
        if not isinstance(encoded, str) or len(encoded) != ((stride * SIDE + 2) // 3) * 4:
            raise ValueError
        pixels = base64.b64decode(encoded, validate=True)
        if len(pixels) != stride * SIDE or not any(pixels[3::4]):
            raise ValueError
    except (ValueError, binascii.Error):
        raise ValueError('图标数据无效或完全透明，请重新添加。') from None
    scan = b''.join(b'\0' + pixels[i:i+stride] for i in range(0, len(pixels), stride))
    header = struct.pack('>IIBBBBB', SIDE, SIDE, 8, 6, 0, 0, 0)
    recipe = _badge(badge)
    extra = _chunk(b'tEXt', b'TKTBadge\0'+json.dumps(recipe).encode('ascii')) if recipe else b''
    return (b'\x89PNG\r\n\x1a\n' + _chunk(b'IHDR', header)
            + extra + _chunk(b'IDAT', zlib.compress(scan, 9)) + _chunk(b'IEND', b''))


MODELS = ('line,schedule,station', 'line,schedule,station,pax_category', 'pax_category')


def _pack_files(payload, originals):
    model = payload.get('model', MODELS[0])
    if model not in MODELS:
        raise ValueError('请选择有效的图标用途。')
    name = _name(payload.get('name'))
    author = _name(payload.get('author') or 'Local')
    items = payload.get('icons')
    recolor = payload.get('recolor', False)
    if not isinstance(items, list) or not 1 <= len(items) <= MAX_ICONS or not isinstance(recolor, bool):
        raise ValueError('每个图标包可包含 1 至 128 个图标。')
    files = {}
    seen = set()
    for item in items:
        if not isinstance(item, dict):
            raise ValueError('图标数据无效或完全透明，请重新添加。')
        stem = _name(item.get('name'), filename=True)
        if stem.casefold() in seen:
            raise ValueError('图标名称重复，请重命名。')
        seen.add(stem.casefold())
        if 'original' in item:
            source = item['original']
            if not isinstance(source, str) or source not in originals:
                raise ValueError('原图标不可用，请重新打开本地包。')
            content = originals[source]
        else:
            content = _png(item.get('rgba'), item.get('badge'))
        files[f'icons/{stem}.png'] = content

    mod = (f'[ModMeta]\nschema=1\nname={name}\nauthor={author}\n'
           f'desc=Local icon pack\nversion=1.0.0\n\n'
           f'[Icons]\nname={name}\nmodel={model}\n'
           f'recolor={str(recolor).lower()}\nfolder=icons\n')
    return {'mod.txt':mod.encode('utf-8'), **files}, name, author, recolor


def build_icon_pack(payload):
    files, name, author, recolor = _pack_files(payload, {})
    # Keep the resource identifier private. User-facing names never include it.
    digest = hashlib.sha256(f'{name}\0{author}\0{recolor}'.encode())
    if payload.get('model', MODELS[0]) != MODELS[0]:
        digest.update(b'\0' + payload['model'].encode())
    for path, content in sorted(files.items()):
        if path == 'mod.txt':
            continue
        digest.update(b'\0' + path.encode() + b'\0' + hashlib.sha256(content).digest())
    folder = 'tkt_icons_' + digest.hexdigest()[:12]
    return _archive(folder, files, name, payload.get('model', MODELS[0]))


def _archive(folder, files, name, model):
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as out:
        for path, content in files.items():
            out.writestr(f'{folder}/{path}', content)
    return archive.getvalue(), dict(mod_id=folder, name=name, group=name, count=len(files)-1,
                                    model=model)


def _location(save_dir, ident):
    if not isinstance(ident, str) or not PACK_ID.fullmatch(ident):
        raise ValueError('请选择工具箱创建的本地图标包。')
    root = save_dir.resolve()
    target = root/'mods'/ident
    backups = root/'Toolkit Icon Backups'/ident
    for path in (target.parent, target, backups.parent, backups):
        if path.is_symlink() or path.resolve() != path:
            raise ValueError('图标包路径无效。')
    return target, backups


def _read(folder, ident):
    """Only manage known standalone packs. Never drop unrelated mod files."""
    error = '本地包结构不受支持或已被修改，请检查原文件。'
    if (not folder.is_dir() or folder.is_symlink() or folder.resolve() != folder
            or {p.name for p in folder.iterdir()} != {'mod.txt','icons'}):
        raise ValueError(error)
    mod, directory = folder/'mod.txt', folder/'icons'
    if (mod.is_symlink() or mod.resolve() != mod or not mod.is_file() or mod.stat().st_size > 16384
            or directory.is_symlink() or directory.resolve() != directory or not directory.is_dir()):
        raise ValueError(error)
    files = {'mod.txt':mod.read_bytes()}
    sections = mod_sections(files['mod.txt'].decode('utf-8-sig'))
    if [s['section'] for s in sections] != ['ModMeta','Icons']:
        raise ValueError(error)
    meta, group = sections
    name = _name(meta.get('name'))
    author = _name(meta.get('author'))
    suffix = ident[-12:]
    if (len(meta['_pairs']) != 5 or len(group['_pairs']) != 4
            or meta.get('schema') != '1' or meta.get('version') != '1.0.0'
            or meta.get('desc') not in ('Local icon pack', 'Local icon pack '+suffix)
            or group.get('name') not in (name, name+' - '+suffix)
            or group.get('folder') != 'icons' or group.get('model') not in MODELS
            or group.get('recolor') not in ('true','false')):
        raise ValueError(error)
    images = sorted(directory.iterdir(), key=lambda p:p.name.casefold())
    if not 1 <= len(images) <= MAX_ICONS:
        raise ValueError(error)
    for file in images:
        if (file.suffix != '.png' or file.is_symlink() or file.resolve() != file or not file.is_file()
                or file.stat().st_size > 32768 or _name(file.stem, filename=True) != file.stem):
            raise ValueError(error)
        data = file.read_bytes()
        if not data.startswith(b'\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0@\0\0\0@\x08\x06'):
            raise ValueError(error)
        files['icons/'+file.name] = data
    summary = dict(mod_id=ident, name=name, author=author, count=len(images),
                   model=group['model'], recolor=group['recolor']=='true', legacy=group['name']!=name)
    return files, summary


def _revision(files):
    h = hashlib.sha256()
    for key, value in sorted(files.items()):
        h.update(key.encode()+b'\0'+hashlib.sha256(value).digest())
    return h.hexdigest()


def list_packs(save_dir):
    packs = []
    for path in sorted((save_dir/'mods').glob('tkt_icons_*')):
        try:
            target, _ = _location(save_dir, path.name)
            packs.append(_read(target, path.name)[1])
        except (ValueError, OSError):
            continue
    return packs


def _deleted_packs(save_dir):
    deleted = []
    for folder in (save_dir/'Toolkit Icon Backups').glob('tkt_icons_*'):
        try:
            _, backups = _location(save_dir, folder.name)
            for path in backups.glob('deleted-*'):
                match = DELETED_ID.fullmatch(path.name)
                if not match:
                    continue
                try:
                    files, summary = _read(path, folder.name)
                except (ValueError, OSError):
                    continue
                deleted.append(dict(**summary, ticket=path.name, revision=_revision(files),
                                    deleted_ms=int(match[1]) // 1_000_000))
        except (ValueError, OSError):
            continue
    return sorted(deleted, key=lambda p: p['ticket'], reverse=True)


def _move_pack(source, destination, ident, files):
    """Move a single verified pack on the same volume without merging folders."""
    if destination.exists() or destination.is_symlink():
        raise ValueError('原目录已存在，无法恢复。请先检查本地图标包。')
    destination.parent.mkdir(exist_ok=True, parents=True)
    source.rename(destination)
    try:
        if _read(destination, ident)[0] != files:
            raise ValueError('本地包已变化，请重新打开后再保存。')
    except Exception:
        if not source.exists():
            destination.rename(source)
        raise


def _previous(backups):
    return max((p for p in backups.glob('v-*') if re.fullmatch(r'v-\d{19}-[a-f0-9]{8}', p.name)),
               default=None, key=lambda p:p.name)


def _view(files, summary, backups):
    images = []
    for path, content in files.items():
        if path == 'mod.txt':
            continue
        item = dict(name=Path(path).stem, original=path, png=base64.b64encode(content).decode('ascii'))
        if content[37:50] == b'tEXtTKTBadge\0':
            size = int.from_bytes(content[33:37], 'big')
            try:
                item['badge'] = _badge(json.loads(content[50:41+size]))
            except (ValueError, RecursionError):
                pass
        images.append(item)
    return dict(**summary, revision=_revision(files), icons=images, can_restore=_previous(backups) is not None)


def _publish(target, backups, before, after):
    ident = target.name
    backups.mkdir(parents=True, exist_ok=True)
    backup = backups / f'v-{time.time_ns()}-{uuid.uuid4().hex[:8]}'
    # Stage outside mods on the same volume. Recheck after moving the old
    # directory, and roll back if the replacement cannot be published.
    with tempfile.TemporaryDirectory(dir=backups, prefix='stage-') as tmp:
        stage = Path(tmp)/ident
        (stage/'icons').mkdir(parents=True)
        for name, data in after.items():
            (stage/name).write_bytes(data)
        if _read(stage,ident)[0] != after or _read(target,ident)[0] != before:
            raise ValueError('本地包已变化，请重新打开后再保存。')
        target.rename(backup)
        try:
            if _read(backup,ident)[0] != before:
                raise ValueError('本地包已变化，请重新打开后再保存。')
            stage.rename(target)
        except Exception:
            if not target.exists():
                backup.rename(target)
            raise


def edit_pack(save_dir, action, payload):
    """Read, export, update or undo a toolkit pack using its stable folder."""
    with _LOCK:
        if action == 'list':
            return {'packs':list_packs(save_dir), 'deleted':_deleted_packs(save_dir)}
        ident = payload.get('mod_id')
        target, backups = _location(save_dir, ident)
        source = target
        if action == 'undelete':
            ticket = payload.get('ticket')
            if not isinstance(ticket, str) or not DELETED_ID.fullmatch(ticket):
                raise ValueError('请选择要恢复的图标包。')
            source = backups/ticket
            if not source.is_dir():
                raise ValueError('未找到已删除的图标包，请刷新列表。')
        files, summary = _read(source, ident)
        if action == 'open':
            return _view(files, summary, backups)
        if payload.get('revision') != _revision(files):
            raise ValueError('本地包已变化，请重新打开后再保存。')
        if action == 'delete':
            if payload.get('confirm_delete') is not True:
                raise ValueError('请先确认删除本地图标包。')
            removed = backups / f'deleted-{time.time_ns()}-{uuid.uuid4().hex[:8]}'
            _move_pack(target, removed, ident, files)
            return dict(mod_id=ident, name=summary['name'], deleted=True)
        if action == 'undelete':
            if any(p['name'].casefold() == summary['name'].casefold() for p in list_packs(save_dir)):
                raise ValueError('已有同名本地图标包，请更换名称。')
            _move_pack(source, target, ident, files)
            return _view(files, summary, backups)
        if action == 'restore':
            previous = _previous(backups)
            if not previous:
                raise ValueError('未找到可恢复的备份。')
            after, old = _read(previous,ident)
            name = old['name']
            if old['legacy']:
                # Keep the exact legacy files in the backup, but restore a clean display name.
                after = _pack_files(_view(after, old, backups), after)[0]
        elif action in ('save','export'):
            payload = {'model':summary['model'], **payload}
            after, name, _, _ = _pack_files(payload, {k:v for k,v in files.items() if k != 'mod.txt'})
            if action == 'export':
                return _archive(ident, after, name, payload['model'])
            removed_models = set(summary['model'].split(',')) - set(payload['model'].split(','))
            if (removed_models or files.keys() - after.keys()) and payload.get('confirm_remove') is not True:
                raise ValueError('删除或改名会影响旧存档中的图标引用，请先确认。')
        else:
            raise ValueError('图标包操作无效。')
        if name != summary['name'] and any(p['name'].casefold() == name.casefold() and p['mod_id'] != ident
                                           for p in list_packs(save_dir)):
            raise ValueError('已有同名本地图标包，请更换名称。')
        if files != after:
            _publish(target, backups, files, after)
        return _view(*_read(target, ident), backups)
