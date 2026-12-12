const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const script = fs.readFileSync(path.join(__dirname, '../web/linestyle.js'), 'utf8');

async function editor() {
  const nodes = new Map(), tasks = [];
  const element = id => {
    if (!nodes.has(id)) nodes.set(id, {value:'', options:[], replaceChildren(){}, addEventListener(){},
      querySelectorAll:()=>[], classList:{toggle(){}}, querySelector:()=>null});
    return nodes.get(id);
  };
  const field = id => element('ls-' + id);
  const window = {};
  element('#save-select').value = 'sample';
  vm.runInNewContext(script, {
    window, document:{getElementById:element}, $:element, state:{}, escapeHtml:String,
    MutationObserver:class {observe(){}}, api:async()=>({value:{}}), confirm:()=>true,
    outputPath:()=>'copy', startTask:(action,payload,context)=>tasks.push({payload,context})
  });
  field('load').onclick();
  await window.lineStyleResult({
    save:'sample', fingerprint:'mark', tags:[{id:'0x1',name:'Tag'}],
    icons:['a','b'].map(key=>({key,name:key,group:'Rail',pack:'Pack'})),
    lines:['first','second','third'].map((id,i)=>({
      id, name:'Route', code:id, tags:[], children:[], paired:true, icon:i===2?'a':''
    }))
  },tasks.pop().context);
  const select = value => field('list').onchange({target:{checked:true,value}});
  const click = key => field('gallery').onclick({target:{closest:()=>({dataset:{key}})}});
  const preview = () => {
    assert.equal(field('preview').disabled,false);
    field('preview').onclick();
    return JSON.parse(JSON.stringify(tasks.at(-1).payload));
  };
  return {field,select,click,preview,tasks,window};
}

test('icon assignments survive filtering, replacement, removal, reset and undo, then export together',async()=>{
  const {field,select,click,preview,tasks,window} = await editor();
  select('first'); click('a');
  field('query').value='second'; field('query').oninput();
  field('visible').onclick(); click('b');
  select('third'); field('default').onclick();
  const expected = {first:'a',second:'b',third:''};
  assert.deepEqual(preview().icon_assignments,expected);
  select('first'); click('b');
  assert.equal(preview().icon_assignments.first,'b');
  field('undo').onclick();
  field('assignments').onclick({target:{closest:()=>({dataset:{remove:'third'}})}});
  assert.deepEqual(preview().icon_assignments,{first:'a',second:'b'});
  field('undo').onclick();
  field('reset').onclick();
  assert.equal(field('preview').disabled,true);
  field('undo').onclick();
  assert.deepEqual(preview().icon_assignments,expected);
  const row = {paired:true,icon:'a',tags:[]};
  await window.lineStyleResult({preview:true,preview_hash:'hash',
    changes:[{id:'first',name:'Route',before:row,after:row}]},tasks.at(-1).context);
  assert.equal(field('write').disabled,false);
  field('write').onclick();
  const result = JSON.parse(JSON.stringify(tasks.at(-1).payload));
  assert.equal(result.apply,true);
  assert.equal(result.preview_hash,'hash');
  assert.deepEqual(result.icon_assignments,expected);
  assert.deepEqual(result.selected,[]);
});

test('tag targets stay separate from pending icon assignments',async()=>{
  const {field,select,click,preview} = await editor();
  select('first'); click('a');
  field('mode').value='clear'; field('mode').onchange();
  assert.equal(field('preview').disabled,true);
  select('second'); click('b');
  const result=preview();
  assert.deepEqual(result.selected,['second']);
  assert.deepEqual(result.icon_assignments,{first:'a',second:'b'});
  assert.equal(result.mode,'clear');
});
