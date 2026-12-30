const test = require('node:test');
const assert = require('node:assert/strict');
const {parse,serialize,adjust,km} = require('../web/demand.js');
const sample = {origin:Array(168).fill('85'),destination:Array(168).fill('0'),distance:km.map(k=>String(5/k))};
const opts = {field:'origin', mode:'scale', amount:1.5, from:7, to:10, day:'work'};

test('TSV preserves unedited precision, BOM, CRLF and padded distance fields',()=>{
  assert.equal(km.length,85);
  const text = serialize(sample);
  assert.deepEqual(parse('\ufeff'+text.replace('km\tdemand','km\tdemand\t')),sample);
  assert.equal(serialize(parse(text.replaceAll('\r',''))),text);
  assert.deepEqual(adjust(sample,{...opts,amount:1,field:'distance',from:5,to:20000}).data,sample);
});
test('hours are half-open and limited to selected days, clipped at 100%',()=>{
  const {data,changed,clipped}=adjust(sample,opts);
  assert.equal(changed,15);
  assert.equal(clipped,15);
  assert.equal(data.origin[7],'100');
  assert.equal(data.origin[10],'85');
  assert.equal(data.origin[127],'85');
  assert.equal(sample.origin[7],'85');
  assert.deepEqual(parse(serialize(data)),data);
  const weekend=adjust(data,{...opts,day:'weekend',field:'destination',mode:'set',amount:10});
  assert.equal(weekend.changed,6);
  assert.equal(weekend.data.destination[127],'10');
  const single=adjust(data,{...opts,day:'6',from:23,to:24,amount:0});
  assert.equal(single.changed,1);
  assert.equal(single.data.origin[167],'0');
});
test('distance points are inclusive and independent of hours',()=>{
  const r=adjust(sample,{field:'distance',mode:'set',from:95,to:120,amount:50});
  assert.equal(r.changed,3);
  assert.equal(r.data.distance[km.indexOf(95)],'50');
  assert.equal(r.data.distance[km.indexOf(120)],'50');
  assert.deepEqual(r.data.origin,sample.origin);
  assert.deepEqual(parse(serialize(r.data)),r.data);
});
test('rejects accounting, malformed or partial data and invalid edits',()=>{
  const s=serialize(sample);
  for(const bad of ['id\tkind\tname\tpax_boarded',s.replace('0\t85','0\t-1'),
    s.replace('167\t85','166\t85'),s.replace('0\t85','0\t101'),s.replace('0\t85','0\tNaN'),
    s.replace('20000\t','20001\t'),s.replace('hour\torigin','hour,origin'),s.slice(0,100)])
    assert.throws(()=>parse(bad));
  for(const op of [{amount:NaN},{amount:-1},{amount:11},{from:10},{day:'*'},{field:'new'},{mode:'off'}])
    assert.throws(()=>adjust(sample,{...opts,...op}));
});

test('1.20 TSV keeps both weekly commuter arrays with their original values',()=>{
  const extra=['','hour\treturn_s', ...sample.origin.map((_,i)=>i+'\t16200'),
    '', 'hour\tcommuter_p', ...sample.origin.map((_,i)=>i+'\t2.50')];
  const source = serialize({...sample, extra});
  const result = adjust(parse(source),opts);
  assert.deepEqual(parse(serialize(result.data)).extra, extra);
  assert.throws(()=>parse(source.replace('hour\treturn_s','hour\tcommuter_p')));
  assert.throws(()=>parse(source.slice(0,-28)));
  assert.throws(()=>parse(source.replace('167\t16200','167\t=bad')));
});

test('weekly commuter edits keep seconds, percentages, field order and undo state',()=>{
  const extra=['','hour\tcommuter_p', ...sample.origin.map((_,i)=>i+'\t2.50'),
    '', 'hour\treturn_s', ...sample.origin.map((_,i)=>i+'\t16200.5')];
  const input=parse(serialize({...sample,extra}));
  const a=adjust(input,{...opts,mode:'set',field:'return_s',amount:28800});
  assert.equal(a.changed,15);
  assert.equal(a.data.return_s[7],'28800');
  assert.equal(a.data.return_s[6],'16200.5');
  const b=adjust(a.data,{...opts,mode:'set',field:'commuter_p',amount:35});
  assert.equal(b.data.commuter_p[7],'35');
  assert.equal(a.data.commuter_p[7],'2.50');
  assert.deepEqual(input.extra, extra);
  assert.deepEqual(parse(serialize(b.data)),b.data);
  assert.throws(()=>adjust(sample,{...opts,field:'return_s'}));
  assert.throws(()=>adjust(input,{...opts,field:'return_s',amount:86401,mode:'set'}));
});
