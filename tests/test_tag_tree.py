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
