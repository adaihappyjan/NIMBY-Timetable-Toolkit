const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const script = fs.readFileSync(path.join(__dirname, '../web/linestyle.js'), 'utf8');

async function editor(depots=false, local=false, group_id=undefined,configure=data=>data) {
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
  await window.lineStyleResult(configure({
    save:'sample', fingerprint:'mark', tags:[{id:'0x1',name:'Tag'}],
    enabled_icon_packs:group_id ? [group_id.slice(6)] : [],
    icons:['a','b'].map((key,i)=>({key,name:local?['FIRST','second'][i]:key,group:'Rail',group_id,pack:'Pack',station:true,local})),
    lines:['first','second','third'].map((id,i)=>({
      id, name:'Route', code:id, tags:[], children:[], paired:true, icon:depots || i===2?'a':'',
      depot:depots,station_id:depots?id:'',station_name:depots?'Yard':'',station_icon:depots?(i===2?'b':''):null
    }))
  }),tasks.pop().context);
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

test('repair only missing depot icons and preserve assigned or manually customized stations',async()=>{
  const {field,select,click,preview} = await editor(true);
  select('first'); click('b');
  field('sync').onclick();
  assert.deepEqual(preview().icon_assignments,{first:'b',second:'a'});
  assert.equal(field('repair').hidden,true);
  field('undo').onclick();
  assert.deepEqual(preview().icon_assignments,{first:'b'});
  select('second'); click('a');
  assert.deepEqual(preview().icon_assignments,{first:'b',second:'a'});
});

test('editing an enabled pack preserves the gallery filter and valid pending choices', async()=>{
  const {field,window,select,click,preview}=await editor(false,true,'local:demo');
  field('pack').value='local:demo';
  const pack={mod_id:'demo',name:'Clean',icons:[{name:'Metro',original:'icons/Metro.png'}]};
  window.lineStylePackChanged(pack);
  assert.equal(field('pack').value,'local:demo');
  assert.match(field('gallery').innerHTML,/Metro/);
  const key='local:demo/icons/Metro.png';
  select('first'); click(key);
  window.lineStylePackChanged({...pack,mod_id:'inactive',name:'Other'});
  assert.doesNotMatch(field('pack').innerHTML,/Other/);
  window.lineStylePackChanged({...pack,name:'Renamed'});
  assert.match(field('pack').innerHTML,/Renamed/);
  assert.deepEqual(preview().icon_assignments,{first:key});
  window.lineStylePackChanged({...pack,icons:[{name:'New',original:'icons/New.png'}]});
  assert.equal(field('preview').disabled,true);
  assert.doesNotMatch(field('gallery').innerHTML,/Metro/);
});

test('removing a pack drops only its pending icons and allows recovery in an enabled save',async()=>{
  const {field,window,select,click,preview}=await editor(false,true,'local:demo');
  const pack={mod_id:'demo',name:'Metro',icons:[{name:'Red',original:'icons/Red.png'}]};
  window.lineStylePackChanged(pack,[pack]);
  field('pack').value='local:demo';
  select('first'); click('local:demo/icons/Red.png');
  select('third'); field('default').onclick();
  assert.equal(window.lineStylePackUsage('demo').pending.length,1);
  window.lineStylePackChanged({mod_id:'demo',deleted:true},[]);
  assert.doesNotMatch(field('gallery').innerHTML,/Red/);
  assert.equal(field('pack').value,'');
  assert.deepEqual(preview().icon_assignments,{third:''});
  window.lineStylePackChanged(pack,[pack]);
  assert.match(field('gallery').innerHTML,/Red/);
  assert.equal(window.lineStylePackUsage('demo').pending.length,0);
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

test('local pack matches only selected codes or the entire save and keeps existing assignments',async()=>{
  const {field,select,click,preview}=await editor(false,true);
  field('pack').value='Rail';
  field('pack').onchange();
  assert.equal(field('match').hidden,false);
  select('second');
  field('auto').onclick();
  assert.deepEqual(preview().icon_assignments,{second:'b'});
  field('undo').onclick();
  field('none').onclick();
  field('auto').onclick();
  assert.deepEqual(preview().icon_assignments,{first:'a',second:'b'});
  field('undo').onclick();
  select('first');click('b');
  field('auto').onclick();
  assert.deepEqual(preview().icon_assignments,{first:'b',second:'b'});
  assert.equal(field('match').hidden,true);
});

test('mixed selections narrow to editable lines, a new tag and icon share a preview',async()=>{
  const {field,select,click,preview}=await editor(false,false,undefined,data=>{
    data.lines[0].tags=['0x1'];
    Object.assign(data.lines[1],{name:'Branch',paired:false,parent:'first'});
    return data;
  });
  select('first');select('second');
  field('mode').value='replace';field('mode').onchange();
  assert.equal(field('preview').disabled,true);
  field('eligible').onclick();
  assert.match(field('skipped').textContent,/Branch/);
  assert.match(field('selection').textContent,/将移除 Tag/);
  field('new-tag').value='Metro > Toronto';field('new-tag').oninput();
  click('a');
  const req=preview();
  assert.deepEqual(req.selected,['first']);
  assert.deepEqual(req.new_tag_path,['Metro','Toronto']);
  assert.deepEqual(req.icon_assignments,{first:'a'});
});

test('workshop matching uses the line number, not the prefix, and skips ambiguous badges',async()=>{
  for (const ambiguous of [true,false]){
    const {field,preview}=await editor(false,false,'workshop:city',data=>{
      data.lines[0].code='1'; data.lines[1].code='2';
      data.icons[0].name='02 上海 1号线.png';
      data.icons[1].name=ambiguous?'03 南京 1号线.png':'03 上海 3号线.png';
      return data;
    });
    field('pack').value='workshop:city';field('pack').onchange();
    assert.equal(field('match').hidden,ambiguous);
    if(!ambiguous){
      field('auto').onclick();
      assert.deepEqual(preview().icon_assignments,{first:'a'});
    }
  }
});

test('a single read-only icon does not cancel the whole selection',async()=>{
  const {field,select,click,preview}=await editor(false,false,undefined,data=>{
    Object.assign(data.lines[1],{name:'Locked',paired:false});
    return data;
  });
  select('first');select('second');click('a');
  assert.match(field('skipped').textContent,/Locked/);
  assert.deepEqual(preview().icon_assignments,{first:'a'});
});
