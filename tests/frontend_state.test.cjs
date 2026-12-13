// Exercise the actual shipped handlers with a minimal DOM, without a browser
// dependency or any save writes. The interactive acceptance covers the real UI.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const app = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
const ws = fs.readFileSync(path.join(__dirname, '../web/workspace.js'), 'utf8');
function between(source, begin, end) {
  const a = source.indexOf(begin), b = source.indexOf(end, a + begin.length);
  assert.ok(a >= 0 && b > a, `source anchors: ${begin}`);
  return source.slice(a, b);
}
function harness() {
  const nodes = new Map(), messages = [];
  const $ = id => {
    if (!nodes.has(id)) nodes.set(id, {value:'', disabled:false, hidden:false,
      style:{}, textContent:'', innerHTML:'', focus(){this.focused=true;}});
    return nodes.get(id);
  };
  $('#save-select').value = 'save-A'; $('#export-select').value = 'export-A';
  const c = vm.createContext({$, state:{}, window:{}, console, JSON, Set,
    clearTimeout, toast:m=>messages.push(m), confirm:()=>true,
    ensureTicker:()=>null, fallbackLoop:()=>{}, pollOnce:()=>{},
    WRITE_ACTIONS:new Set(), messages, nodes});
  return c;
}

test('map JSON exports only selected lines and referenced original stations', () => {
  const c=harness();
  c.state.bootstrap={app_version:'1.8.0'};
  c.state.network={stations:{a:{name:'起点',lon:10,lat:20},b:{name:'终点',lon:11,lat:21},c:{name:'未选'}}};
  c.selectedMapLines=()=>[{id:'L1',stops:['a','b','missing']}];
  c.mapStyle=()=>'schematic'; c.mapOpts=()=>({W:1400,H:940});
  vm.runInContext(between(app,'function buildMapJsonData()', 'async function exportMapJson()'),c);
  const result=c.buildMapJsonData();
  assert.deepEqual(Object.keys(result.stations),['a','b']);
  assert.equal(result.stations.a.lon,10);
  assert.equal(result.schema,'nimby-toolkit-line-map.v1');
  assert.equal(result.missing_station_ids[0],'missing');
  assert.equal(result.drawing.style,'schematic');
  c.selectedMapLines=()=>[];
  assert.throws(()=>c.buildMapJsonData(),/勾选/);
});

test('map JSON export reports the actual path and errors without fake success', async () => {
  const c=harness();c.timestamp=()=>'test'; c.buildMapJsonData=()=>({schema:'test'});
  vm.runInContext(between(app,'function flushMapSelection()', 'function drawTransitMap()')+
    between(app,'async function exportMapJson()', 'async function saveMapExportFolder'),c);
  c.api=async(route,request)=>{assert.equal(route,'/api/map/export');assert.equal(JSON.parse(request.body).format,'json');return {path:'D:/maps/test.json'};};
  await c.exportMapJson(); assert.match(c.$('#map-export-status').textContent,/D:\/maps\/test.json/);
  c.api=async()=>{throw Error('permission denied');};
  await c.exportMapJson();assert.match(c.messages.at(-1),/导出失败.*permission denied/);
});
test('changing lines coalesces redraws and manual mode flushes the latest selection for export',async()=>{
  const c=harness(),timers=new Map(),rendered=[];
  Object.assign(c.state,{network:{lines:[{id:'a'},{id:'b'}]},mapSelected:new Set(),mapListCount:2});
  c.mapScopedLines=()=>c.state.network.lines;
  c.$('#map-line-list').addEventListener=(type,fn)=>{c.toggle=fn;};
  c.$('#map-auto-draw').checked=true;
  c.setTimeout=fn=>{timers.set(fn,fn);return fn;};
  c.clearTimeout=id=>timers.delete(id);
  c.drawTransitMap=()=>{
    rendered.push([...c.state.mapSelected]);
    c.clearTimeout(c.state.mapRedrawTimer);c.state.mapRedrawTimer=null;c.state.mapDirty=false;
  };
  vm.runInContext(between(app,'function queueMapSelection()', 'function drawTransitMap()')+
    between(app,'function mapSelectionSummary()', 'function renderMapLineList()')+
    between(app,"$('#map-line-list').addEventListener('change'", "$('#realnet-cache-start').onclick")+
    between(app,'async function exportMapJson()', 'async function saveMapExportFolder'),c);
  const toggle=(value,checked)=>c.toggle({target:{value,checked,classList:{contains:()=>true}}});
  toggle('a',true);toggle('b',true);toggle('a',false);
  assert.equal(timers.size,1);assert.deepEqual(rendered,[]);
  assert.match(c.$('#map-selection-summary').textContent,/已选 1 条/);
  [...timers.values()][0]();assert.deepEqual(rendered,[['b']]);
  c.$('#map-auto-draw').checked=false;
  toggle('a',true);toggle('b',false);
  assert.equal(timers.size,0);assert.equal(rendered.length,1);
  c.timestamp=()=>'test';c.buildMapJsonData=()=>({lines:rendered.at(-1)});
  let sent;c.api=async(_,r)=>{sent=JSON.parse(r.body);return {path:'test'};};
  await c.exportMapJson();assert.deepEqual(sent.data.lines,['a']);
  assert.equal(rendered.length,2);
});

test('switching views does not retry failed reads until manual retry or a new save', async()=>{
  const c=saveHarness();
  c.api=async()=>{throw Error('test failure');};
  vm.runInContext(between(app,'window.canAutoRead=', 'function switchView(')+
    between(app,'function finishTask()', 'const WRITE_ACTIONS')+
    between(app,'async function startTask(', 'async function pollOnce()'),c);
  assert.equal(c.window.canAutoRead('network-read'),true);
  await c.startTask('network-read',{save:'save-A'});
  assert.equal(c.window.canAutoRead('network-read'),false);
  assert.equal(c.window.canAutoRead('autotrack/catalog'),true);
  await c.startTask('autotrack',{operation:'catalog',save:'save-A'});
  assert.equal(c.window.canAutoRead('autotrack/catalog'),false);
  assert.equal(c.window.canAutoRead('workspace/catalog'),true);
  let started=0;c.api=async()=>{++started;return {task_id:'test'};};
  assert.equal(await c.startTask('network-read',{save:'save-A'}),true);
  assert.equal(started,1);c.finishTask();
  c.resetSaveViews();
  assert.equal(c.window.canAutoRead('network-read'),true);
  assert.equal(c.window.canAutoRead('autotrack/catalog'),true);
  c.state.sourceChanged=true;assert.equal(c.window.canAutoRead('network-read'),false);
});

test('double click keeps the original task and context alive', async () => {
  const c = harness(); let resolve, requests = 0, polls = 0;
  c.api = () => {requests++; return new Promise(r=>resolve=r);};
  c.pollOnce = () => polls++;
  vm.runInContext(between(app,'function finishTask()', 'const WRITE_ACTIONS') +
    between(app,'async function startTask(', 'async function pollOnce()'), c);
  const first = c.startTask('save-health', {save:'A'}, {key:'first'});
  assert.equal(await c.startTask('analyze', {save:'B'}, {key:'second'}), false);
  assert.equal(requests, 1);
  assert.equal(c.state.taskActive, true);
  assert.equal(c.state.taskContext.key, 'first');
  assert.equal(c.state.taskAction, 'save-health');
  resolve({ok:true}); assert.equal(await first, true); assert.equal(polls, 1);
});
test('start failure cleans up the task dock and permits retry', async () => {
  const c = harness(); c.api = async()=>{throw Error('test failure');};
  vm.runInContext(between(app,'function finishTask()', 'const WRITE_ACTIONS') +
    between(app,'async function startTask(', 'async function pollOnce()'), c);
  assert.equal(await c.startTask('save-health', {}), false);
  assert.equal(c.state.taskActive, false);
  assert.equal(c.$('#task-dock').hidden, true);
});
function workspaceHarness() {
  const c = harness(); c.W = {revision:0, preview:null, results:{}};
  c.clone = x=>JSON.parse(JSON.stringify(x)); c.status=m=>c.messages.push(m);
  c.guard = fn=>async()=>{try{return await fn();}catch(e){c.messages.push(e.message);}};
  c.batchRequest=()=>({selected:['OT4'],preset:{service_start:c.$('#ws-start').value}});
  c.outputPath=()=> 'unused-output'; c.esc=String; c.clock=String; c.opruleDayText=String; c.table=()=>'';
  c.started=[];
  c.startTask=(action,payload,context)=>{c.started.push({action,payload,context});return true;};
  const handlers = ws.split('\n').filter(s=>s.includes("$('#ws-preview').onclick=")||s.includes("$('#ws-apply').onclick=")).join('\n');
  vm.runInContext(between(ws,'  function run(', '  function requireCatalog') +
    between(ws,'  function invalidate()', "  section.addEventListener('change'") + handlers +
    between(ws,'  window.workspaceResult=', '  async function acceptance('), c);
  return c;
}
const result = {operation:'batch',preview:true,preview_hash:'hash',changes:[]};
function tileCacheHarness() {
  const c = harness();
  for (const node of c.nodes.values()) node.addEventListener = () => {};
  const original = c.$;
  c.$ = id => {
    const node = original(id);
    node.listeners ||= {};
    node.addEventListener = (event, fn) => node.listeners[event] = fn;
    node.setAttribute = () => {};
    node.querySelectorAll = () => ['start','stop','prune','clear','save','game-start','refresh'].map(k=>c.$('#tc-'+k));
    return node;
  };
  c.viewMeta = {}; c.formatBytes = String;
  c.navigator = {clipboard:{writeText:async()=>{}}};
  c.api = async()=>({cache:c.cache});
  c.cache = {running:true,config:{directory:'cache',port:58743,max_mb:2048,max_age_days:90,offline:false,autostart:false},urls:{standard:'http://127.0.0.1:58743/tiles/standard/{z}/{x}/{y}.png'},pending:2,active_downloads:1,coalesced:3,queue_full:4,wait_timeouts:5,average_fetch_ms:100,average_wait_ms:200,game_start:{enabled:true,watcher_running:true}};
  c.$('#tc-style').value = 'standard';
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../web/tilecache.js'),'utf8'),c);
  return c;
}
test('cache panel shows independent queue metrics and game startup state', async()=>{
  const c=tileCacheHarness(); await c.window.refreshTileCache();
  assert.match(c.$('#tc-performance').textContent,/队列满 4/);
  assert.match(c.$('#tc-performance').textContent,/等待超时 5/);
  assert.equal(c.$('#tc-game-start').textContent,'关闭随游戏启动');
  assert.equal(c.$('#tc-start').disabled,true);
});
test('cache refresh preserves unsaved settings', async()=>{
  const c=tileCacheHarness(); await c.window.refreshTileCache();
  c.$('#tc-max').value=4096; c.$('#tc-max').listeners.input();
  await c.window.refreshTileCache();
  assert.equal(c.$('#tc-max').value,4096);
});
test('cache duplicate clicks cannot enqueue two actions', async()=>{
  const c=tileCacheHarness(); let finish, calls=0;
  c.api=()=>{calls++;return new Promise(r=>finish=r);};
  const pending=c.$('#tc-start').onclick();
  await c.$('#tc-start').onclick();
  assert.equal(calls,1); finish({cache:c.cache}); await pending;
});
test('editing during preview discards old response and keeps write disabled', async()=>{
  const c=workspaceHarness(); c.$('#ws-start').value='06:00';
  await c.$('#ws-preview').onclick(); const context=c.started[0].context;
  c.$('#ws-start').value='07:00'; c.invalidate();
  await c.window.workspaceResult(result,context);
  assert.equal(c.W.preview,null); assert.equal(c.$('#ws-apply').disabled,true);
  await c.$('#ws-apply').onclick(); assert.equal(c.started.length,1);
});
test('switching save discards preview even without a DOM change event', async()=>{
  const c=workspaceHarness(); await c.$('#ws-preview').onclick();
  c.$('#save-select').value='save-B';
  await c.window.workspaceResult(result,c.started[0].context);
  assert.equal(c.$('#ws-apply').disabled,true);
});
test('accepted preview uses its immutable payload, and later edits require preview', async()=>{
  const c=workspaceHarness(); c.$('#ws-start').value='06:00';
  await c.$('#ws-preview').onclick(); await c.window.workspaceResult(result,c.started[0].context);
  assert.equal(c.$('#ws-apply').disabled,false);
  await c.$('#ws-apply').onclick(); assert.equal(c.started[1].payload.preset.service_start,'06:00');
  c.$('#ws-start').value='07:00'; // catch even a programmatic change without events
  await c.$('#ws-apply').onclick(); assert.equal(c.started.length,2);
  assert.equal(c.$('#ws-apply').disabled,true);
});
test('second preview click during active task cannot replace preview context', async()=>{
  const c=workspaceHarness(); await c.$('#ws-preview').onclick();
  const revision=c.W.revision; c.state.taskActive=true;
  await c.$('#ws-preview').onclick();
  assert.equal(c.W.revision,revision); assert.equal(c.started.length,1);
});
test('binder guides basic-health users to deep check and rejects another source', ()=>{
  const c=harness(); c.switchView=name=>c.view=name; c.renderBinderFleets=()=>c.loaded=true;
  vm.runInContext(between(app,'function binderAnalysisCurrent()', 'function renderBinderFleets()'),c);
  c.state.saveHealth={health:{health_score:100}}; c.loadBinderFleets();
  assert.equal(c.view,'dashboard'); assert.equal(c.$('#adv-json-box').open,true);
  assert.equal(c.$('#deep-scan-button').focused,true);
  c.state.analysis={save:'save-A',export:'export-A'}; c.loadBinderFleets(); assert.equal(c.loaded,true);
  c.$('#export-select').value='export-B'; assert.equal(c.binderAnalysisCurrent(),false);
  c.$('#export-select').value='export-A'; c.$('#save-select').value='save-B';
  assert.equal(c.binderAnalysisCurrent(),false);
});

test('unchanged batch is explained without enabling a redundant write',async()=>{
  const c=workspaceHarness();
  await c.$('#ws-preview').onclick();
  await c.window.workspaceResult({...result,no_changes:true,unchanged:[{name:'OT Line 1 Daily'}]},c.started[0].context);
  assert.match(c.$('#ws-batch-result').innerHTML,/OT Line 1 Daily/);
  assert.equal(c.$('#ws-apply').disabled,true);
  await c.$('#ws-apply').onclick();
  assert.equal(c.started.length,1);
});

function saveHarness(){
  const c=harness();
  c.Event=Event;
  c.state.saveRevision=1;
  c.state.sourceFingerprint='abc';
  c.state.trackSegments=[1,2];
  c.state.alignList=[{id:'001',name:'A',lon:1,lat:2}];
  c.state.networkSource={save:'save-A',fingerprint:'abc'};
  c.state.lineTimetable={save:'save-A',fingerprint:'abc'};
  c.TTD={routes:[{id:'001',name:'Line'}],plan:{name:'previous'}};
  c.REALNET={trackLayer:{clearLayers(){c.cleared=true;}}};
  c.timestamp=()=>1;
  c.outputPath=()=> 'output';
  c.$('#ttd-w-line').value='0';c.$('#ttd-w-stop').value='30';
  c.$('#save-select').dispatchEvent=()=>c.resetSaveViews();
  c.renderBinderLines=c.populateAlignStations=c.renderAlignList=()=>{};
  c.ttdPopulateLines=routes=>c.TTD.routes=routes;
  c.started=[];
  c.startTask=(action,payload)=>{c.started.push({action,payload});return true;};
  vm.runInContext(between(app,'function resetSaveViews()', 'function onNetworkRead(')+
    between(app,'function alignGenerate()', 'async function onAlignDone')+
    between(app,'function ttdWriteRoute()', '// De-duplicate')+
    between(app,'async function ttdWrite()', '/* ===== Custom persisted')+
    between(app,'function renderLineTimetable(', 'function renderOpsAnalyze('),c);
  return c;
}
test('map and stop writes require the same save and forward the read fingerprint',async()=>{
  const c=saveHarness();
  c.$('#save-select').value='save-B';
  c.alignGenerate();await c.ttdWrite();
  assert.equal(c.started.length,0);
  c.$('#save-select').value='save-A';
  c.alignGenerate();await c.ttdWrite();
  assert.deepEqual(c.started.map(t=>t.payload.fingerprint),['abc','abc']);
  c.renderLineTimetable({routes:[]});
  assert.equal(c.TTD.routes.length,0);
});
test('replacement under the same filename clears old layers and edits, not a re-read of identical data',()=>{
  const c=saveHarness();
  c.bindReadSnapshot({fingerprint:'abc'});
  assert.equal(c.state.alignList.length,1);
  c.bindReadSnapshot({fingerprint:'new'});
  assert.equal(c.cleared,true);
  assert.equal(c.state.trackSegments.length,0);
  assert.equal(c.state.alignList.length,0);
  assert.equal(c.state.lineTimetable,null);
  assert.equal(c.TTD.plan,null);
  assert.equal(c.state.sourceFingerprint,'new');
});
test('late save response cannot populate views even after a switch back to the first path',async()=>{
  const c=saveHarness();
  c.state.taskSource={save:'save-A',revision:1};c.state.taskActive=true;
  c.resetSaveViews();
  c.finishTask=()=>{c.state.taskActive=false;};
  c.api=async()=>({state:'complete',action:'network-read',result:{save:'save-A',fingerprint:'old'}});
  c.onNetworkRead=()=>c.stale=true;
  vm.runInContext(between(app,'async function pollOnce()', '// Snap the dock'),c);
  await c.pollOnce();
  assert.equal(c.stale,undefined);assert.equal(c.state.sourceFingerprint,null);
  assert.equal(c.state.taskActive,false);
});
test('editor keeps the selected table and any edits made after starting a write',()=>{
  const c=harness();
  const ctx={revision:1,schedule:'A',fingerprint:'old',save:'source'};
  const done={output_save:'new',output_file_sha256:'verified',after:{schedule_id:'A',entries:[]}};
  c.opruleClone=structuredClone;c.opruleRenderEntries=c.opruleRenderDerived=c.opruleRenderGroupEditor=c.opruleRefreshOutput=()=>{};
  c.opruleSetDirty=v=>c.OPR.dirty=v;c.window.workspaceDraftLoad=()=>c.loads++;
  c.loads=0;c.escapeHtml=String;
  vm.runInContext(between(app,'function onOperatingRuleWriteDone(', "$('#oprule-read')?.addEventListener"),c);
  for(const [selected,revision] of [['B',2],['A',2],['B',1]]){
    c.OPR={groups:[],selected,revision,baseSave:'source',fingerprint:'old',draft:{schedule_id:selected,edited:true},dirty:true};
    c.onOperatingRuleWriteDone(done,ctx);
    assert.equal(c.OPR.draft.edited,true);
    assert.equal(c.OPR.dirty,true);
    assert.equal(c.OPR.baseSave,'source');
    assert.equal(c.loads,0);
  }
  c.OPR={groups:[],selected:'A',revision:1,baseSave:'source',fingerprint:'old',dirty:true};
  c.onOperatingRuleWriteDone(done,ctx);
  assert.equal(c.OPR.dirty,false);assert.equal(c.OPR.baseSave,'new');
  assert.equal(c.OPR.fingerprint,'verified');assert.equal(c.loads,1);
});
test('updater and save worker are mutually exclusive in the interface',async()=>{
  const c=harness();
  c.state.update={available:true,install_supported:true,latest_version:'1.9.1'};
  let release;
  c.api=()=>new Promise(resolve=>release=resolve);
  vm.runInContext(between(app,'async function installToolkitUpdate()', 'function renderSaveDir(')+
    between(app,'async function startTask(', 'async function pollOnce()'),c);
  c.state.taskActive=true;
  await c.installToolkitUpdate();
  assert.equal(release,undefined);
  c.state.taskActive=false;
  const pending=c.installToolkitUpdate();
  assert.equal(c.state.updating,true);
  assert.equal(await c.startTask('align-coords',{}),false);
  release({update:{file_count:100}});await pending;
  assert.equal(c.state.updating,true);
  c.state.updating=false;c.api=async()=>{throw Error('offline');};
  await c.installToolkitUpdate();assert.equal(c.state.updating,false);
});

test('late autosave restore and drafts for a different schedule cannot replace the current edit',async()=>{
  const c=harness();
  c.OPR={revision:3,fingerprint:'file',selected:'A',draft:{schedule_id:'A',local:true}};
  c.W={};c.clone=structuredClone;c.status=()=>{};
  let complete;
  c.send=()=>new Promise(r=>complete=r);
  vm.runInContext(between(ws,'  let journal=Promise.resolve();','  function undo(redo)'),c);
  const load=c.window.workspaceDraftLoad();await new Promise(setImmediate);
  c.OPR.revision++;
  complete({value:{draft:{schedule_id:'A'}}});await load;
  assert.equal(c.OPR.draft.local,true);
  c.send=async()=>({value:{draft:{schedule_id:'B'}}});
  await c.window.workspaceDraftLoad();
  assert.equal(c.OPR.draft.schedule_id,'A');
});
test('oversized undo history is trimmed without dropping current draft or local undo',async()=>{
  const c=harness();
  const draft={schedule_id:'A',text:'车辆'.repeat(8500)};
  c.OPR={revision:1,fingerprint:'file',selected:'A',draft};
  c.W={undo:Array(20).fill(draft),redo:[]};c.clone=structuredClone;
  c.send=async(_,body)=>{c.stored=body;};
  vm.runInContext(between(ws,'  let journal=Promise.resolve();','  function undo(redo)'),c);
  c.persistDraft();await new Promise(setImmediate);
  assert.equal(c.stored.patch.draft.text,draft.text);
  assert.equal(c.stored.key,'draft:file:A');
  assert.ok(c.stored.patch.undo.length>0&&c.stored.patch.undo.length<20);
  assert.equal(c.W.undo.length,20);
});
test('a second window taking the task slot cannot deliver its result to the first editor',async()=>{
  const c=saveHarness();c.state.taskActive=true;
  c.state.taskSource={save:'save-A',revision:1,taskId:'first'};
  c.finishTask=()=>c.state.taskActive=false;
  c.onNetworkRead=()=>c.stale=true;
  c.api=async()=>({action:'network-read',task_id:'other',state:'complete',result:{save:'save-A',fingerprint:'abc'}});
  vm.runInContext(between(app,'async function pollOnce()', '// Snap the dock'),c);
  await c.pollOnce();
  assert.equal(c.stale,undefined);assert.equal(c.state.taskActive,false);
  assert.match(c.messages.at(-1),/任务记录/);
});

test('quick intervals switch to fixed mode in one edit and preserve inactive half-seconds',()=>{
  const c=harness(), group={mode:'line-duration',fixed_interval_seconds:6.5,manual_duration_seconds:353.5,duration_line_id:'L1'};
  const other={mode:'manual-duration'};
  c.OPR={activeGroup:1,draft:{offset_distributions:[other,group]}};
  let edits=0;
  c.opruleSetDirty=()=>edits++;
  c.opruleRenderGroupTabs=c.opruleRenderGroupEditor=()=>{};
  vm.runInContext(between(app,'function opruleSyncGroupFromEditor(', 'function opruleDiff('),c);
  c.opruleQuickInterval({target:{closest:()=>({dataset:{fixedMin:'7'}})}});
  assert.equal(edits,1);
  assert.deepEqual(group,{mode:'fixed',fixed_interval_seconds:420,manual_duration_seconds:353.5,duration_line_id:'L1'});
  assert.deepEqual(other,{mode:'manual-duration'});
  const edit=(sel,value)=>c.opruleSyncGroupFromEditor({target:{matches:s=>s===sel,value}});
  edit('[data-group-fixed]','7.008333');
  edit('[data-group-mode]','manual-duration');
  edit('[data-group-line]','L2');
  assert.deepEqual(group,{mode:'manual-duration',fixed_interval_seconds:420.5,manual_duration_seconds:353.5,duration_line_id:'L2'});
});

test('sibling order lists stay distinct after a write and when reopening drafts',()=>{
  const c=harness();
  vm.runInContext(between(app,'function onOperatingRuleWriteDone(', "$('#oprule-read')?.addEventListener"),c);
  vm.runInContext(between(ws,'  function draftSelection(', '  function persistDraft('),c);
  const one={schedule_id:'A',selection_key:'A/12',order_list_count:2,order_list_id_raw:12,group_name:'Local',schedule_name:'Test',entries:[]};
  const two={...one,selection_key:'A/14',order_list_id_raw:14};
  c.OPR={groups:[one,two],draft:two,selected:'A/14',revision:2,fingerprint:'old',baseSave:'source'};
  c.opruleClone=structuredClone;c.opruleRenderEntries=c.opruleRenderDerived=c.opruleRenderGroupEditor=c.opruleRefreshOutput=()=>{};
  c.opruleSetDirty=()=>{};c.escapeHtml=String;
  assert.notEqual(c.opruleLabel(one),c.opruleLabel(two));
  assert.equal(c.draftKey(),'draft:old:A/14');
  c.OPR.draft=one;
  assert.equal(c.draftKey(),null);
  c.OPR.draft=two;
  const updated={...two,edited:true};
  c.onOperatingRuleWriteDone({output_save:'new',output_file_sha256:'hash',after:updated},
    {revision:2,schedule:'A/14',fingerprint:'old',save:'source'});
  assert.equal(c.OPR.groups[0],one);
  assert.equal(c.OPR.groups[1],updated);
  assert.equal(c.draftKey(),'draft:hash:A/14');
});

function planEditor() {
  const c=harness();
  c.OPR={
    original:{entries:[{order_id:22, line_id:'L', time_seconds:300, days_mask:31,
      offset_group_index:0,repeat_count:1,repeat_is_max:false,stacked_entries:[],timing_loop_bias:0}],
      offset_distributions:Array.from({length:10},(_,group_index)=>({group_index,mode:'fixed',
        fixed_interval_seconds:60,manual_duration_seconds:0,duration_line_id:null}))},
    lines:[{id:'L', name:'Metro',selectors:[]}],selected:'S',revision:1
  };
  c.OPR.draft=structuredClone(c.OPR.original);
  c.opruleRenderAll=()=>{};c.opruleSetDirty=()=>c.OPR.revision++;
  vm.runInContext(between(app,'function opruleClone(', 'function opruleRefreshOutput(')+
    between(app,'function opruleEntryEditable(', 'function opruleSyncEntries(')+
    between(app,'function opruleLine(selected)', 'function opruleDeferredLine(')+
    between(app,'async function opruleImportPlan(', 'function onOperatingRuleWriteDone('),c);
  return c;
}
for(const version of ['v1','v2'])test('atomic timetable import including a late invalid offset ('+version+')',async()=>{
  const c=planEditor(), initial=JSON.stringify(c.OPR.draft);
  const plan=JSON.parse(initial);plan.format='nimby-custom-timetable-'+version;
  plan.entries[0].time_seconds=800;
  plan.offset_distributions[9].fixed_interval_seconds=-1;
  const file={text:async()=>JSON.stringify(plan)};
  await c.opruleImportPlan(file);
  assert.equal(JSON.stringify(c.OPR.draft), initial);
  assert.equal(c.OPR.revision,1);
  plan.offset_distributions[9].fixed_interval_seconds=60;
  await c.opruleImportPlan(file);
  assert.equal(c.OPR.draft.entries[0].time_seconds,800,c.messages.join());
  assert.equal(c.OPR.revision,2);
});
test('shift does not move an earlier row if a later time is invalid',()=>{
  const c=planEditor(), rows=[{value:'05:10'},{value:'bad'}];
  c.$('#oprule-shift').value='5';
  c.opruleSelectedRows=()=>rows.map(x=>({querySelector:()=>x}));
  vm.runInContext(between(app,'function opruleApplyShift(', 'function opruleNewRecord('),c);
  c.opruleApplyShift(1);
  assert.equal(rows[0].value,'05:10');
});
test('nested orders participate in workspace filtering and select-visible caps at 100',()=>{
  const c=harness();
  c.opruleKey=g=>g.selection_key;
  c.W={catalog:{groups:Array.from({length:108},(_,i)=>({
    kind:'timetable',editable:true,selection_key:String(i),entries:[{line_name:'A',stacked_entries:[
      {line_name:'Garage '+i,line_id:'D',order_id:i}]}]
  }))},selected:new Set()};
  c.invalidate=c.renderCatalog=c.saveProject=c.status=()=>{};
  vm.runInContext(between(ws,'  function orderRows(', '  function renderCatalog(')+
    between(ws,'  function selectGroups(', "  $('#ws-family').onclick"),c);
  c.$('#ws-search').value='garage 105';
  assert.equal(c.filtered().length,1);
  c.$('#ws-search').value='garage';
  c.selectGroups(c.filtered());
  assert.equal(c.W.selected.size,100);
});

test('editing inputs expires both exports and any staged service plan',()=>{
  const nodes={}, $=id=>nodes[id]??={};
  const state={plan:{},planCopy:{}},TTD={plan:{}};
  let dropped=false;
  const c=vm.createContext({$,state,TTD,window:{discardServicePlan(){dropped=true;}}});
  vm.runInContext(between(app,'function clearOffsetPlan()', 'function calculatePlan()')+
    between(app,'function clearTheory()', 'function ttdPopulateLines('),c);
  c.clearTheory(); c.clearOffsetPlan();
  assert.equal(state.plan,null); assert.equal(state.planCopy,null);assert.equal(TTD.plan,null);
  assert.equal($('#export-plan').disabled,true); assert.equal($('#ttd-exports').hidden,true);
  assert.equal(dropped,true);
});

test('changing the JSON twice rejects earlier checks even at the same pathname',()=>{
  const state={saveRevision:7,exportRevision:1};
  const $=key=>({value:key==='#save-select'?'a':'b'});
  const c=vm.createContext({$,state});
  vm.runInContext(between(app,'function currentTaskSource(', 'function bindReadSnapshot('),c);
  const src={revision:7,save:'a',export:'b',exportRevision:1};
  assert.ok(c.currentTaskSource(src)); state.exportRevision+=2;
  assert.ok(!c.currentTaskSource(src));
  assert.ok(c.currentTaskSource({...src,export:null}));
});

for (const root of ['../web', '../web/locales/en']) {
  test('tutorial steps and navigation targets resolve in ' + root, () => {
    const script = name => fs.readFileSync(path.join(__dirname, root, name + '.js'), 'utf8');
    const lessons = vm.runInNewContext(between(script('tutorial'), 'const lessons =', 'const faq =') + 'lessons');
    const appSource = script('app');
    const views = between(appSource, 'const viewMeta =', 'const SVG_NS') + between(appSource, 'const taskRoutes', 'function goTask');
    assert.ok(lessons.length >= 12);
    for (const [id, , , view, steps] of lessons) {
      assert.ok(steps.length, id);
      assert.match(views, new RegExp('\\b' + view + '\\s*:'), id + ' targets ' + view);
    }
  });
}
