"""Generated tag tables only. No player files or exported game data."""
import json

import pytest

import toolkit_binary as binary
import toolkit_tags as tags
import toolkit_workspace as ws
from toolkit_linestyle import string, uv, verified_tags


def raw_fixture(custom=(), last=10000):
    rows = [(int(key, 16), 0, 'base-' + key, (0xffffffff, 1, 2, 0)) for key in sorted(tags.BUILTINS)]
    rows += [(key, parent, name, tags.CUSTOM) for key, parent, name in custom]
    definitions = b''.join(uv(k*2)*2 + uv(p*2) + string(name) + b''.join(map(uv, attr))
                           for k, p, name, attr in rows[::-1])
    index = b''.join(uv(p*2) + uv(k*2) for k, p, _, _ in sorted(rows, key=lambda x: x[1]))
    return b'start' + uv(last*2) + uv(len(rows)) + definitions + uv(len(rows)) + index + b'end'


def test_custom_tree_reuses_parents_and_preserves_slashes_and_allocator():
    raw = raw_fixture([(10001, 0, 'Metro')], last=10123)
    paths = [['Metro','A/B','Yard'], ['Metro','C','Yard'], ['Metro','A/B'], ['Metro','C','Yard']]
    patched, new, reused = tags.merge(raw, *tags.inspect(raw), paths)
    assert reused == 1 and len(new) == 4
    assert new[0]['id'] == hex(10124) and new[0]['name'] == 'A/B'
    assert new[1]['parent'] != new[3]['parent']
    assert patched.startswith(b'start') and patched.endswith(b'end')
    assert verified_tags(raw).items() <= verified_tags(patched).items()
    assert tags.merge(patched, *tags.inspect(patched), paths) == (patched, [], 5)


@pytest.mark.parametrize('paths', [[], [[]], ['bad'], [[1]], [['']], [['a ']], [['x\n']],
                                   [['界'*14]], [['z']*17], [['base-0x65']], [['A']]*4097])
def test_path_preflight(paths):
    raw = raw_fixture()
    with pytest.raises(ValueError):
        tags.merge(raw, *tags.inspect(raw), paths)


def test_reject_id_index_cycle_ambiguity_and_unrecognized_metadata():
    raw = raw_fixture()
    custom = raw_fixture([(10001, 0, 'a')], 10001)
    for corrupt in (raw+raw, raw[:-4]+b'\x02end', raw_fixture(last=500),
                    raw_fixture([(10001, 0, 'a')], 10000),
                    raw_fixture([(10001, 10002, 'a'), (10002, 10001, 'b')], 10002),
                    custom.replace(string('a')+uv(0xffffffff), string('a')+uv(0xfffffff0))):
        with pytest.raises(ValueError):
            tags.inspect(corrupt)
    duplicate = raw_fixture([(10001, 0, 'A'), (10002, 0, 'A')], 10002)
    with pytest.raises(ValueError):
        tags.merge(duplicate, *tags.inspect(duplicate), [['A','new']])


@pytest.mark.parametrize('model,prefix', [(230,'4e4d42590200010013000a00'),(246, binary.SAVE_1204.hex())])
def test_preview_copy_and_changed_request(tmp_path, model, prefix):
    source, output = [tmp_path / (s+'.nimbyrails5') for s in ('input','copy')]
    header = bytes.fromhex(prefix) + bytes(4) + model.to_bytes(4,'little') + bytes(40)
    original = header + binary.Zstd().compress(raw_fixture())
    source.write_bytes(original)
    base = dict(operation='tag-tree', save=str(source))
    initial = ws.dispatch(base)
    assert len(initial['tags']) == 64
    paths = [['Metro',str(k),'回库'] for k in range(56)]
    req = dict(base, paths=paths, fingerprint=initial['fingerprint'])
    preview = ws.dispatch(req)
    assert preview['total'] == 177 and len(preview['additions']) == 113
    req.update(apply=True, preview_hash=preview['preview_hash'], output=str(output))
    for change in (dict(paths=paths[:-1]), dict(preview_hash=None), dict(fingerprint='stale')):
        with pytest.raises(ValueError):
            ws.dispatch({**req, **change})
    assert not output.exists()
    with pytest.raises(RuntimeError):
        ws.dispatch(dict(req, output=str(source)))
    written = ws.dispatch(req)
    assert written['compressed_readback_verified'] and written['atomic_write_verified']
    assert json.loads(output.with_suffix('.manifest.json').read_text('utf-8'))['total'] == 177
    assert source.read_bytes() == original
    results = ws.dispatch(dict(base, save=str(output)))
    assert len(results['tags']) == len(verified_tags(ws.read_save(output)[2])) == 177
    with pytest.raises(RuntimeError):
        ws.dispatch(req)


def test_real_accounting_column_names(tmp_path):
    data = tmp_path/'pax.tsv'
    cols = ['pax_new','pax_spawned','pax_boarded','pax_reached_transfer','pax_reached_destination']
    data.write_text('id\tkind\tperiod\ttimestamp\t'+'\t'.join(cols)+'\nA\tline\tdaily\t1\t3\t4\t9\t2\t\n', 'utf-8')
    for column, value in zip(cols, (3,4,9,2,None)):
        assert ws.accounting(data, metric=column)['rankings'][0]['value'] == value

@pytest.mark.parametrize('attr', [0xfffdfdff, 0xffa7a7f5])
def test_existing_exo_metadata_is_preserved_only_in_verified_model(attr):
    raw = raw_fixture([(10001, 0, 'EXO')], 10001).replace(
        string('EXO') + uv(0xffffffff), string('EXO') + uv(attr))
    with pytest.raises(ValueError):
        tags.inspect(raw)
    before = tags.inspect(raw, readonly=True)[0]
    assert before.attributes[hex(10001)][0] == attr
    updated, added, _ = tags.merge(raw, *tags.inspect(raw, model=246),
                                   [['EXO', 'Toronto']], model=246)
    after = tags.inspect(updated, model=246)[0]
    assert before.attributes.items() <= after.attributes.items()
    assert [a['id'] for a in added] == [hex(10002)]
    for bad in (uv(attr) + bytes([0, 1, 0]), uv(0x7fffffff) + bytes(3)):
        changed = raw.replace(uv(attr) + bytes(3), bad)
        with pytest.raises(ValueError):
            tags.inspect(changed, model=246)


def test_create_tag_and_change_icon_in_one_verified_copy(tmp_path, monkeypatch):
    import toolkit_linestyle as style
    from test_compatibility_1204 import network, HEADER, SECOND, LINE_ID, KEY
    base = network().rsplit(uv(20000) + uv(2), 1)[0]
    raw = base + raw_fixture([(10001, 0, 'EXO')], 10001).replace(
        string('EXO') + uv(0xffffffff), string('EXO') + uv(0xffa7a7f5))
    source = tmp_path / 'city.nimbyrails5'
    output = tmp_path / 'result.nimbyrails5'
    original = HEADER + binary.Zstd().compress(raw)
    source.write_bytes(original)
    monkeypatch.setattr(style, 'icon_catalog', lambda raw, **kw: {KEY: {'digest': 'k'}})
    req = dict(operation='line-style', save=str(source), fingerprint=ws.fingerprint(source),
               selected=[SECOND], mode='add', icon_assignments={SECOND: KEY},
               new_tag_path=['EXO', 'Toronto'])
    preview = ws.dispatch(req)
    assert len(preview['additions']) == len(preview['changes']) == 1
    req.update(apply=True, preview_hash=preview['preview_hash'], output=str(output))
    with pytest.raises(ValueError):
        ws.dispatch(dict(req, new_tag_path=['EXO', 'Other']))
    assert not output.exists()
    result = ws.dispatch(req)
    assert result['compressed_readback_verified'] and result['atomic_write_verified']
    assert source.read_bytes() == original
    saved = ws.read_save(output)[2]
    rows = style.read_routes(saved)
    assert rows[SECOND].icon == KEY and set(rows[SECOND].tags) == {103, 10002}
    assert rows[LINE_ID].public() == style.read_routes(raw)[LINE_ID].public()
    assert tags.inspect(saved, model=246)[0].attributes[hex(10001)][0] == 0xffa7a7f5
