import base64
import io
import struct
import zipfile
import zlib

import pytest

from test_compatibility_1204 import depot_network, HEADER, LINE_ID, SECOND, KEY
import toolkit_binary as binary
import toolkit_linestyle as style
from toolkit_iconpack import build_icon_pack, edit_pack, MAX_BODY
from toolkit_diagnostics import record_generated_archive, install_generated_archive
from toolkit_modcatalog import mod_sections


def payload():
    pixels = bytes([20, 56, 100, 255]) * (64 * 64)
    return dict(name='Metro', author='Local', recolor=True,
                icons=[dict(name='蓝线', rgba=base64.b64encode(pixels).decode('ascii'))])


def metadata(meta):
    s = style.string
    return (b'\2' + s(meta['mod_id']) + s(meta['name']) + s('Local') + s('Local icon pack') +
            s('1.0.0') + b'\0\0\1\x16\1\x0e' + s(meta['group'])*2)


def install(tmp_path):
    archive, meta = build_icon_pack(payload())
    path = tmp_path / 'test.zip'
    path.write_bytes(archive)
    record_generated_archive(path)
    install_generated_archive(path, tmp_path)
    return meta


def test_pack_contains_only_mod_and_lossless_rgba_png():
    package = payload()
    data, meta = build_icon_pack(package)
    folder = meta['mod_id']
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        assert archive.namelist() == [f'{folder}/mod.txt', f'{folder}/icons/蓝线.png']
        header, rules = mod_sections(archive.read(f'{folder}/mod.txt').decode())
        assert header['name'] == package['name']
        assert rules['name'] == meta['group'] and rules['recolor'] == 'true'
        assert rules['model'] == 'line,schedule,station' and rules['folder'] == 'icons'
        png = archive.read(f'{folder}/icons/蓝线.png')
        assert png[:8] == b'\x89PNG\r\n\x1a\n'
        assert struct.unpack('>IIBB', png[16:26]) == (64,64,8,6)
        pos = 8
        for type_id in [b'IHDR', b'IDAT', b'IEND']:
            size = int.from_bytes(png[pos:pos+4], 'big')
            chunk = png[pos+4:pos+8+size]
            assert chunk[:4] == type_id
            assert zlib.crc32(chunk) == int.from_bytes(png[pos+8+size:pos+12+size], 'big')
            if type_id == b'IDAT':
                assert zlib.decompress(chunk[4:]) == (b'\0'+bytes([20,56,100,255])*64)*64
            pos += size + 12
        assert pos == len(png)
    assert build_icon_pack(package)[1] == meta
    assert build_icon_pack(dict(package, recolor=False))[1]['mod_id'] != folder


def test_only_locally_installed_and_enabled_pack_is_available(tmp_path):
    meta = install(tmp_path)
    raw = metadata(meta)
    root = tmp_path/'mods'
    catalog = lambda buf: style.icon_catalog(buf, [], private_root=root)
    inactive = []
    assert not style.icon_catalog(b'', [], private_root=root, inactive=inactive)
    assert inactive == [meta['name']]
    assert not catalog(b'')
    assert not catalog(b'\4' + raw[1:])
    assert not catalog(raw.replace(b'\x16', b'\x12'))
    assert not catalog(raw.replace(b'\x0e\x05Metro', b'\x0e\x05Other') + raw[raw.index(b'\x0e'):])
    key = 'local:' + meta['mod_id'] + '/icons/蓝线.png'
    assert list(catalog(raw)) == [key] and catalog(raw)[key]['station']
    with pytest.raises(ValueError):
        install_generated_archive(tmp_path/'test.zip', tmp_path)


@pytest.mark.parametrize('model', ['pax_category','line,schedule,station,pax_category'])
def test_passenger_pack_enabled_only_and_model_change_confirmation(tmp_path, model):
    package, meta = build_icon_pack(dict(payload(), model=model))
    assert meta['model'] == model and meta['mod_id'] != build_icon_pack(payload())[1]['mod_id']
    path = tmp_path / 'pax.zip'
    path.write_bytes(package)
    record_generated_archive(path)
    install_generated_archive(path, tmp_path)
    raw = metadata(meta)
    root = tmp_path / 'mods'
    assert style.icon_catalog(raw, [], private_root=root, model='pax_category')
    assert not style.icon_catalog(b'', [], private_root=root, model='pax_category')
    assert bool(style.icon_catalog(raw, [], private_root=root)) == ('line' in model)
    current = edit_pack(tmp_path,'open',meta)
    assert current['model'] == model
    with pytest.raises(ValueError):
        edit_pack(tmp_path,'save',dict(current,model='line,schedule,station'))
    with pytest.raises(ValueError):
        build_icon_pack(dict(payload(),model='line\n[Icons]'))


def test_private_icons_readback_on_depot_line_schedule_and_station(tmp_path):
    meta = install(tmp_path)
    raw = depot_network() + metadata(meta)
    source = tmp_path / 'model.nimbyrails5'
    source.write_bytes(HEADER + binary.Zstd().compress(raw))
    view = style.dispatch(source,{})
    key = 'local:' + meta['mod_id'] + '/icons/蓝线.png'
    assert view['icons'][0]['key'] == key
    request = dict(fingerprint=view['fingerprint'],icon_assignments={LINE_ID:key})
    preview = style.dispatch(source,request)
    out = tmp_path / 'out.nimbyrails5'
    style.dispatch(source,dict(request,apply=True,preview_hash=preview['preview_hash'],output=str(out)))
    changed = binary.Zstd().decompress(binary.split_save(out)[1])
    ref = b'\2'+style.string(meta['mod_id'])+style.string('icons/蓝线.png')
    assert all(changed.count(ref+suffix)==1 for suffix in (b'\1',b'\0\0',b'\0\1'))
    rows = style.read_routes(changed)
    assert rows[LINE_ID].station.icon == rows[LINE_ID].icon == key
    assert rows[SECOND].icon == ''
    tags = style.verified_tags(changed)
    catalog = style.icon_catalog(raw, [], private_root=tmp_path/'mods')
    mixed, _ = style.plan(changed, rows, tags, {**catalog, KEY:{}},
                          dict(icon_assignments={SECOND:KEY, LINE_ID:key}))
    parsed = style.read_routes(mixed)
    assert parsed[SECOND].icon == KEY and parsed[LINE_ID].station.icon == key
    restore, _ = style.plan(mixed, parsed, tags, {}, dict(icon_assignments={LINE_ID:'', SECOND:''}))
    assert restore == raw
    (tmp_path/'mods'/meta['mod_id']/'icons'/'蓝线.png').unlink()
    with pytest.raises(ValueError):
        style.dispatch(source,request)


def test_invalid_images_names_and_injected_sections_are_rejected():
    base = payload()
    for name in ['../foo', 'A:stream', 'bad\\path', 'nul', 'COM1.foo', 'a\n[Icons]', 'a' * 49]:
        with pytest.raises(ValueError):
            build_icon_pack(dict(base,icons=[dict(base['icons'][0],name=name)]))
    for data in [dict(author='owner\n[Script]'),dict(name='bad\nmodel=x'),dict(icons=[]),
                 dict(icons=base['icons']*2),dict(icons=base['icons']*129),dict(recolor='true')]:
        with pytest.raises(ValueError):
            build_icon_pack(dict(base, **data))
    for data in ['untrusted', None, base64.b64encode(bytes(16384)).decode()]:
        with pytest.raises(ValueError):
            build_icon_pack(dict(base,icons=[dict(name='A',rgba=data)]))


def test_full_pack_fits_dedicated_endpoint():
    import json
    base = payload()
    base['icons'] = [dict(base['icons'][0],name='线路'+str(i)) for i in range(128)]
    assert len(json.dumps(base).encode()) < MAX_BODY
    assert build_icon_pack(base)[1]['count'] == 128


def test_legacy_pack_clean_name_edit_and_restore_keep_references(tmp_path):
    meta = install(tmp_path)
    ident = meta['mod_id']
    folder = tmp_path/'mods'/ident
    mod = folder/'mod.txt'
    png = folder/'icons/蓝线.png'
    original = png.read_bytes()
    suffix = ident[-12:]
    legacy = mod.read_bytes().replace(b'Local icon pack', ('Local icon pack '+suffix).encode()).replace(
        b'[Icons]\nname=Metro', ('[Icons]\nname=Metro - '+suffix).encode())
    mod.write_bytes(legacy)
    raw = metadata(dict(meta, group='Metro - '+suffix)).replace(
        style.string('Local icon pack'), style.string('Local icon pack '+suffix))
    key = 'local:' + ident + '/icons/蓝线.png'
    catalog = lambda: style.icon_catalog(raw, [], private_root=tmp_path/'mods')
    assert catalog()[key]['group'] == 'Metro'
    assert edit_pack(tmp_path,'list',{})['packs'][0]['name'] == 'Metro'
    old = edit_pack(tmp_path,'open',meta)
    assert old['legacy'] and not old['can_restore']
    clean = edit_pack(tmp_path,'save',old)
    assert not clean['legacy'] and clean['can_restore']
    assert png.read_bytes() == original and suffix.encode() not in mod.read_bytes()
    assert next((tmp_path/'Toolkit Icon Backups'/ident).glob('v-*/mod.txt')).read_bytes() == legacy
    modified = dict(clean,name='City',author='阿达',recolor=False)
    modified['icons'] = clean['icons'] + [dict(payload()['icons'][0], name='East',
        badge=dict(text='东', shape='pill', bg='#00ffff', fg='#ff0000'))]
    archive, info = edit_pack(tmp_path,'export',modified)
    assert info['name'] == 'City' and info['mod_id'] == ident and not (folder/'icons/East.png').exists()
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        assert z.read(f'{ident}/icons/蓝线.png') == original
    saved = edit_pack(tmp_path,'save',modified)
    assert saved['name'] == 'City' and saved['count'] == 2 and not saved['recolor']
    assert catalog()[key]['group'] == 'City' and png.read_bytes() == original
    assert saved['icons'][0]['badge'] == modified['icons'][1]['badge']
    with pytest.raises(ValueError, match='变化'):
        edit_pack(tmp_path,'save',clean)
    restored = edit_pack(tmp_path,'restore',saved)
    assert restored['name'] == 'Metro' and restored['count'] == 1 and png.read_bytes() == original
    assert edit_pack(tmp_path,'restore',restored)['name'] == 'City'


def test_edit_replacement_removal_confirmation_and_protection(tmp_path):
    meta = install(tmp_path)
    folder = tmp_path/'mods'/meta['mod_id']
    png = folder/'icons/蓝线.png'
    original = png.read_bytes()
    view = edit_pack(tmp_path,'open',meta)
    replacement = dict(name='蓝线',rgba=base64.b64encode(b'\xff'*16384).decode())
    updated = edit_pack(tmp_path,'save',dict(view, icons=[replacement]))
    assert png.read_bytes() != original
    renamed = dict(updated,icons=[dict(updated['icons'][0],name='New')])
    with pytest.raises(ValueError, match='确认'):
        edit_pack(tmp_path,'save',renamed)
    with pytest.raises(ValueError):
        edit_pack(tmp_path,'save',dict(updated,icons=[dict(name='Bad',original='../mod.txt')]))
    with pytest.raises(ValueError):
        edit_pack(tmp_path,'open',dict(mod_id='../'+meta['mod_id']))
    final = edit_pack(tmp_path,'save',dict(renamed,confirm_remove=True))
    assert not png.exists() and (folder/'icons/New.png').exists()
    (folder/'custom.txt').write_text('preserve')
    assert not edit_pack(tmp_path,'list',{})['packs']
    with pytest.raises(ValueError):
        edit_pack(tmp_path,'restore',final)
    assert (folder/'custom.txt').read_text() == 'preserve'


def test_delete_and_undelete_verified_pack_across_sessions(tmp_path):
    meta = install(tmp_path)
    ident = meta['mod_id']
    folder = tmp_path/'mods'/ident
    src = tmp_path/'model.nimbyrails5'
    original = HEADER + binary.Zstd().compress(depot_network() + metadata(meta))
    src.write_bytes(original)
    view = edit_pack(tmp_path, 'open', meta)
    snapshot = {p.relative_to(folder): p.read_bytes() for p in folder.rglob('*') if p.is_file()}
    for options in [{}, {'confirm_delete':1}, {'confirm_delete':True, 'revision':'stale'}]:
        with pytest.raises(ValueError):
            edit_pack(tmp_path, 'delete', {**view, **options})
        assert folder.exists()
    assert edit_pack(tmp_path,'delete',dict(view,confirm_delete=True))['deleted']
    assert not folder.exists()
    listing = edit_pack(tmp_path,'list',{})
    assert not listing['packs'] and len(listing['deleted']) == 1
    save = style.dispatch(src,{})
    assert not save['icons'] and save['enabled_icon_packs'] == [ident]
    entry = listing['deleted'][0]
    assert entry['name'] == 'Metro' and entry['mod_id'] == ident
    for patch in [dict(ticket='../mod.txt'),dict(revision='old'),dict(mod_id='../other')]:
        with pytest.raises(ValueError):
            edit_pack(tmp_path,'undelete',{**entry, **patch})
    folder.mkdir()
    with pytest.raises(ValueError, match='原目录'):
        edit_pack(tmp_path,'undelete',entry)
    folder.rmdir()
    restored = edit_pack(tmp_path,'undelete',entry)
    assert restored == view
    assert not edit_pack(tmp_path,'list',{})['deleted']
    assert snapshot == {p.relative_to(folder):p.read_bytes() for p in folder.rglob('*') if p.is_file()}
    assert src.read_bytes() == original and style.dispatch(src,{})['icons'][0]['local']
    with pytest.raises(ValueError):
        edit_pack(tmp_path,'undelete',entry)


def test_delete_excludes_unmanaged_files_and_keeps_save_history(tmp_path):
    meta = install(tmp_path)
    view = edit_pack(tmp_path,'open',meta)
    former = edit_pack(tmp_path,'save',dict(view,author='Other'))
    target = tmp_path/'mods'/meta['mod_id']
    extra = target/'readme.txt'
    extra.write_text('private')
    with pytest.raises(ValueError):
        edit_pack(tmp_path,'delete',dict(former,confirm_delete=True))
    assert extra.read_text() == 'private'
    extra.unlink()
    edit_pack(tmp_path,'delete',dict(former,confirm_delete=True))
    entry, = edit_pack(tmp_path,'list',{})['deleted']
    restored = edit_pack(tmp_path,'undelete',entry)
    assert restored['can_restore'] and restored['author'] == 'Other'
    assert edit_pack(tmp_path,'restore',restored)['author'] == 'Local'


def test_real_private_icon_roundtrip():
    """Optional user-supplied game save with a private icon selected in-game."""
    import os
    from pathlib import Path
    from toolkit_workspace import read_save
    path = os.environ.get('NIMBY_TEST_PRIVATE_ICONS')
    if not path:
        pytest.skip('Set NIMBY_TEST_PRIVATE_ICONS to a save with an enabled private icon')
    source = Path(path)
    _, _, raw, _ = read_save(source)
    rows = style.read_routes(raw)
    icons = style.icon_catalog(raw, private_root=source.resolve().parent/'mods')
    tags = style.verified_tags(raw)
    keys = {k:r.icon for k,r in rows.items() if r.icon.startswith('local:') and
            r.public()['paired'] and (not r.depot or r.station.icon == r.icon)}
    assert keys and all(icons[key]['local'] for key in keys.values())
    cleared, _ = style.plan(raw, rows, tags, icons, dict(icon_assignments=dict.fromkeys(keys,'')))
    restored, _ = style.plan(cleared, style.read_routes(cleared), tags, icons, dict(icon_assignments=keys))
    assert restored == raw
