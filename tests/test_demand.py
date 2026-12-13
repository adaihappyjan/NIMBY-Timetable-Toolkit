import struct

import pytest

import toolkit_binary as binary
import toolkit_demand as demand
import toolkit_workspace as ws
from toolkit_linestyle import string, uv


def curve(key, name, modern, linked=False):
    row = uv(key)*2 + (b'\1\1\4'+string('mod') if linked else b'\0\0') + string(name)
    row += struct.pack('<336f', *([.75]*168+[1.0]*168)) + uv(5)
    for a,b,c in demand.GRID:
        count = (b-a)//c+1
        row += uv(a*2)+uv(b*2)+uv(c*2)+uv(count)+struct.pack('<f', .2)*count
    if modern:
        row += struct.pack('<f', 20000)*168 + struct.pack('<f', .5)*168
    return row


def table(modern):
    return (b'test'+uv(3)+curve(0, 'School', modern)+curve(12, 'Default', modern)
            +curve(14, 'Workshop', modern, True)+bytes(3 if modern else 2)
            +struct.pack('<d',1.25)+b'suffix'+curve(14,'Workshop',modern, True)[1:])


@pytest.mark.parametrize('modern', [True,False])
def test_demand_scope_and_stale_preview(tmp_path, modern):
    source, output = [tmp_path / (name+'.nimbyrails5') for name in ('source','copy')]
    prefix = binary.SAVE_1204 if modern else bytes.fromhex('4e4d42590200010013000a00')
    header = prefix + bytes(4) + (246 if modern else 230).to_bytes(4,'little') + bytes(40)
    raw = table(modern)
    source.write_bytes(header + binary.Zstd().compress(raw))
    req = dict(operation='demand', save=str(source))
    initial = ws.dispatch(req)
    assert [c['name'] for c in initial['curves']] == ['School','Default','Workshop']
    assert initial['curves'][0]['id']=='0x0' and initial['curves'][2]['linked']
    changes = [['origin',7,15],['destination',167,22],['distance',84,25]]
    req.update(curve='0xc', fingerprint=initial['fingerprint'], changes=changes)
    preview = ws.dispatch(req)
    req.update(output=str(output), apply=True, preview_hash=preview['preview_hash'])
    for bad in (dict(curve='0x0'), dict(curve='0xe'), dict(fingerprint='stale'),
                dict(changes=changes[:-1]),dict(preview_hash=None)):
        with pytest.raises(ValueError):
            ws.dispatch({**req,**bad})
    for bad in ([], changes*2, [['distance',85,10]], [['commuter_p',0,50]],
                [['origin',0,101]],[['origin',168,1]],[['origin',-1,5]],
                [['origin',7,True]],[['origin',7,float('nan')]]):
        with pytest.raises(ValueError):
            ws.dispatch(dict(req,apply=False,changes=bad))
    assert not output.exists()
    result = ws.dispatch(req)
    assert result['compressed_readback_verified'] and result['atomic_write_verified']
    patched = ws.read_save(output)[2]
    original = bytearray(raw)
    offsets = demand.locate(raw,modern)[1]['offsets']
    for k,i,n in changes:
        struct.pack_into('<f',original,offsets[k][i],n/100)
    assert patched == original and ws.read_save(source)[2] == raw


def test_modern_demand_resource_list_after_setting_four():
    trailer = struct.pack('<d', 1.25)
    def sample(setting, flag=1):
        resources = uv(setting) + uv(1) + string('resource') + uv(flag) + bytes(3)
        return table(True).replace(bytes(3) + trailer, resources + trailer)
    assert len(demand.locate(sample(4), True)) == 3
    for malformed in (sample(6), sample(4, 2), sample(4).replace(trailer, bytes(8))):
        with pytest.raises(ValueError):
            demand.locate(malformed, True)


def test_demand_unknown_or_ambiguous_layout_blocked():
    raw = table(True)
    for invalid in (raw+raw,raw[:1300],raw.replace(demand.ANCHOR,bytes(6)),
                    raw.replace(struct.pack('<f',.75),struct.pack('<f',float('nan')),1)):
        with pytest.raises(ValueError):
            demand.locate(invalid,True)
    with pytest.raises(ValueError):
        demand.locate(raw,False)


def test_accounting_company_uses_calendar_order_for_unpadded_dates(tmp_path):
    path = tmp_path/'example.tsv'
    path.write_text('id\tkind\tperiod\ttimestamp\tpax_boarded\n'
                    '0\tcompany\tdaily\t2026-4-9\t10\n0\tcompany\tdaily\t2026-4-10\t20\n'
                    '1\tstation\tdaily\t2026-4-10\t7\n',encoding='utf-8')
    result = ws.accounting(path,kind='company',metric='pax_boarded')
    assert result['timestamp'] == '2026-4-10'
    assert [row['value'] for row in result['rankings']] == [20]
