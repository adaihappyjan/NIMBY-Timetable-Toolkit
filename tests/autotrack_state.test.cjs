const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../web/autotrack.js'),'utf8');
test('signal plans require their own approval, sections reach preview and changes invalidate it', async()=>{
  const h=harness(), $=h.$;
  $('#at-signal-mode').value='oneway';$('#at-signal-mode').events.change();
  $('#at-signal-spacing').value='600';$('#at-signal-clearance').value='80';
  await $('#at-add-speed').click();
  await $('#at-preview').click();
  const {payload,ctx}=h.calls[0];
  assert.equal(payload.signal_mode,'oneway');
  assert.equal(payload.signal_spacing_m,600);
  assert.equal(payload.signal_clearance_m,80);
  assert.deepEqual(JSON.parse(JSON.stringify(payload.speed_sections)),[{leg:1,start_m:0,end_m:null,kmh:60}]);
  await h.context.window.autotrackResult({...h.result,requires_signal_confirmation:true},ctx);
  $('#at-accept').checked=true;$('#at-accept').events.change();
  assert.equal($('#at-apply').disabled,true);
  await $('#at-apply').click();assert.equal(h.calls.length,1);
  $('#at-signal-accept').checked=true;$('#at-signal-accept').events.change();
  assert.equal($('#at-apply').disabled,false);
  await $('#at-apply').click();assert.equal(h.calls[1].payload.allow_signals,true);
  $('#at-signal-spacing').events.input();assert.equal($('#at-signal-accept').checked,false);
  $('#at-tracks').value='1';$('#at-tracks').events.change();
  assert.equal($('#at-signal-mode').disabled,true);
  assert.equal($('#at-signal-mode').value,'off');
});
test('player avoidance choice reaches backend, invalidates preview and disables in forced mode',async()=>{
  const h=harness();h.$('#at-structure').value='auto';h.$('#at-player-obstacles').value='tunnel';
  h.$('#at-player-obstacles').events.change();assert.equal(h.$('#at-player-radius').disabled,false);
  h.$('#at-player-radius').value='85';await h.$('#at-preview').click();
  assert.equal(h.calls[0].payload.player_obstacle_mode,'tunnel');assert.equal(h.calls[0].payload.player_station_radius_m,85);
  await h.context.window.autotrackResult(h.result,h.calls[0].ctx);
  h.$('#at-player-radius').value='100';h.$('#at-player-radius').events.input();
  assert.equal(h.$('#at-download').disabled,true);
  await h.$('#at-preview').click();h.$('#at-player-obstacles').value='bridge';
  await h.context.window.autotrackResult(h.result,h.calls[1].ctx);
  assert.equal(h.$('#at-download').disabled,true);
  h.$('#at-structure').value='ground';h.$('#at-structure').events.change();
  assert.equal(h.$('#at-player-obstacles').disabled,true);assert.equal(h.$('#at-player-radius').disabled,true);
  await h.$('#at-preview').click();assert.equal(h.calls[2].payload.player_obstacle_mode,'off');
});
function harness(){
  const nodes=new Map(),calls=[];
  function element(){return {value:'',checked:false,disabled:false,textContent:'',files:[],events:{},children:[],
    get id(){return this._id;},set id(value){this._id=value;nodes.set('#'+value,this);},
    addEventListener(type,fn){this.events[type]=fn;},replaceChildren(...items){this.children=items;},append(...items){this.children.push(...items);},setAttribute(){},click(){return this.events.click?.();}};}
  function $(id){if(!nodes.has(id)){const el=element();el._id=id.slice(1);nodes.set(id,el);}return nodes.get(id);}
  $('#save-select').value='source.nimbyrails5';$('#at-preset').value='vandry-dessane';$('#at-variant').value='6';$('#at-gap').value='50';$('#at-start').value='0';
  const context=vm.createContext({$,window:{},state:{taskActive:false},viewMeta:{},JSON,Math,Number,String,Error,SVG_NS:'svg',setTimeout,
    toast:()=>{},startTask:async(action,payload,ctx)=>{calls.push({action,payload,ctx});return true;},outputPath:()=> 'new.nimbyrails5',
    api:async()=>({value:{}}),
    document:{querySelector:$,createElement:element,createElementNS:element}});
  vm.runInContext(source,context);
  const result={coordinates:[[0,0],[.01,.01]],levels:[0,0],length_m:1000,nodes:4,bridge_nodes:0,start_m:0,end_m:1000,avoided_intervals:0,warnings:[],fingerprint:'token'};
  return {$,context,calls,result};
}
test('changing sides and track count invalidates previews and retains each selection',async()=>{
  const h=harness(), $=h.$;
  const change=(id,value)=>{$(id).value=value;$(id).events.change();};
  async function preview(n,d){
    await $('#at-preview').click();
    const {payload,ctx}=h.calls.at(-1);
    assert.equal(payload.track_count,n);assert.equal(payload.track_direction,d);
    await h.context.window.autotrackResult({...h.result,track_count:n,track_direction:d},ctx);
    assert.equal($('#at-download').disabled,false);
    $('#at-accept').checked=true;$('#at-accept').events.change();
    assert.equal($('#at-apply').disabled,false);
  }
  await preview(2,'left');
  change('#at-direction','right');
  assert.equal($('#at-map').children.length,0);assert.equal($('#at-accept').checked,false);
  await preview(2,'right');
  change('#at-tracks','1');
  assert.equal($('#at-apply').disabled,true);assert.equal($('#at-download').disabled,true);
  await preview(1,'forward');
  change('#at-direction','reverse');
  await preview(1,'reverse');
  assert.match($('#at-summary').textContent,/单线 · 终点 → 起点/);
  await $('#at-apply').click();
  const write=h.calls.at(-1).payload;
  assert.ok(write.apply);assert.equal(write.track_count,1);assert.equal(write.track_direction,'reverse');
  change('#at-tracks','2');assert.equal($('#at-direction').value,'right');
  change('#at-tracks','1');assert.equal($('#at-direction').value,'reverse');
});
test('summary shows route mileage by level independently of control count',async()=>{
  const h=harness();await h.$('#at-preview').click();
  await h.context.window.autotrackResult({...h.result,bridge_m:236,tunnel_m:123},h.calls[0].ctx);
  assert.match(h.$('#at-summary').textContent,/高架约 0\.24 公里 · 隧道约 0\.12 公里/);
});
test('acknowledgement and a fresh matching preview are mandatory',async()=>{
  const h=harness();await h.$('#at-preview').click();await h.context.window.autotrackResult(h.result,h.calls[0].ctx);
  assert.equal(h.$('#at-apply').disabled,true);
  h.$('#at-accept').checked=true;h.$('#at-accept').events.change();assert.equal(h.$('#at-apply').disabled,false);
  await h.$('#at-apply').click();assert.equal(h.calls[1].payload.fingerprint,'token');assert.equal(h.calls[1].payload.apply,true);
  await h.context.window.autotrackResult({...h.result,output_save:'new.nimbyrails5'});
  assert.equal(h.$('#at-apply').disabled,true);assert.equal(h.$('#at-download').disabled,true);
});
test('late results cannot restore a stale preview',async()=>{
  const h=harness();await h.$('#at-preview').click();h.$('#at-gap').value='80';h.$('#at-gap').events.change();
  await h.context.window.autotrackResult(h.result,h.calls[0].ctx);
  assert.equal(h.$('#at-apply').disabled,true);assert.equal(h.$('#at-download').disabled,true);
});
test('save selection changed without an event still invalidates preview',async()=>{
  const h=harness();await h.$('#at-preview').click();h.$('#save-select').value='different.nimbyrails5';
  await h.context.window.autotrackResult(h.result,h.calls[0].ctx);assert.equal(h.$('#at-apply').disabled,true);
});
test('failed operations have persistent visible feedback and disable writing',async()=>{
  const h=harness();await h.$('#at-preview').click();await h.context.window.autotrackResult(h.result,h.calls[0].ctx);
  h.context.window.autotrackFailure('duplicate tracks');assert.equal(h.$('#at-output').textContent,'duplicate tracks');
  assert.equal(h.$('#at-apply').disabled,true);
});

test('catalog is scoped to selected save and station IDs disambiguate names',async()=>{
  const h=harness();h.$('#at-preset').value='auto';h.$('#at-rail-type').value='auto';
  const stations=[{id:'one',name:'Same',lon:1,lat:2},{id:'two',name:'Same',lon:3,lat:4}];
  await h.context.window.autotrackResult({operation:'catalog',save:'source.nimbyrails5',stations,maps:['map'],routes:[],node_ready:true},{catalogSave:'wrong'});
  h.$('#at-from').value='Same — one';h.$('#at-to').value='Same — two';
  await h.$('#at-preview').click();assert.equal(h.calls.length,0);
  await h.context.window.autotrackResult({operation:'catalog',save:'source.nimbyrails5',stations,maps:['map'],routes:[],node_ready:true},{catalogSave:'source.nimbyrails5'});
  await h.$('#at-preview').click();assert.equal(h.calls[0].payload.from_station,'one');assert.equal(h.calls[0].payload.to_station,'two');
});

test('first-open tutorial can be completed and reopened without starting writes',async()=>{
  const h=harness();await h.$('[data-view="autotrack"]').click();
  assert.equal(h.$('#at-tutorial').hidden,false);
  for(let i=0;i<4;i++)await h.$('#at-tutorial-next').click();
  assert.equal(h.$('#at-tutorial').hidden,true);
  await h.$('[data-view="autotrack"]').click();assert.equal(h.$('#at-tutorial').hidden,true);
  await h.$('#at-help').click();assert.equal(h.$('#at-tutorial').hidden,false);
  assert.ok(h.calls.every(c=>c.payload.operation==='catalog'));
});

test('typed names match exact unique stops in preview and discovery without guessing missing or duplicate names',async()=>{
  const h=await autoHarness(), $=h.$;
  const stations=[{id:'east',name:'益阳东'},{id:'center',name:'益阳'},{id:'west',name:'益阳西'}];
  const load=()=>h.context.window.autotrackResult({operation:'catalog',stations,maps:['map'],routes:[],node_ready:true,
    source_sha256:'catalog-hash'},{catalogSave:'source.nimbyrails5'});
  await load();$('#at-from').value=' 益阳东 ';$('#at-to').value='益阳西';
  await $('#at-add-via').click();$('#at-via-0').value='益阳 — center';
  await $('#at-preview').click();
  const plan=h.calls[0].payload;
  assert.equal(plan.from_station,'east');assert.equal(plan.to_station,'west');
  assert.equal(plan.station_source_sha256,'catalog-hash');
  assert.equal(plan.via[0].station,'center');
  assert.match($('#at-to-hint').textContent,/已匹配.*west/);
  $('#at-via-0').value='益阳';await $('#at-discover').click();
  assert.equal(h.calls[1].payload.operation,'discover');
  assert.equal(h.calls[1].payload.via[0].station,'center');
  stations.push({name:'益阳西',id:'another-west'});await load();
  await $('#at-preview').click();
  assert.equal(h.calls[2].payload.to_station,undefined);
  assert.equal(h.calls[2].payload.to_name,'益阳西');
  assert.match($('#at-to-hint').textContent,/同名站/);
  $('#at-to').value='益阳西 — another-west';await $('#at-preview').click();
  assert.equal(h.calls[3].payload.to_station,'another-west');
  $('#at-to').value='益阳西北';await $('#at-discover').click();assert.equal(h.calls.length,4);
  await $('#at-preview').click();assert.equal(h.calls[4].payload.to_name,'益阳西北');
  assert.match($('#at-to-hint').textContent,/未读到/);
  $('#at-to').value='益阳 — wrong';await $('#at-preview').click();
  assert.equal(h.calls[5].payload.to_station,undefined);
});

async function autoHarness(){
  const h=harness();h.$('#at-preset').value='auto';h.$('#at-rail-type').value='auto';
  await h.context.window.autotrackResult({operation:'catalog',stations:[],maps:['map'],routes:[],node_ready:true},{catalogSave:'source.nimbyrails5'});
  h.$('#at-from').value='30,20';h.$('#at-to').value='30.02,20';return h;
}
test('via entries are ordered, movable, removable and use whole-leg mileage',async()=>{
  const h=await autoHarness();await h.$('#at-add-via').click();h.$('#at-via-0').value='30.005,20';
  await h.$('#at-add-via').click();h.$('#at-via-1').value='30.01,20';h.$('#at-start').value='123';
  await h.$('#at-via-list').children[1].children[1].click(); // move second up
  await h.$('#at-preview').click();
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0].payload.via)),[{coord:[30.01,20]},{coord:[30.005,20]}]);
  assert.equal(h.calls[0].payload.start_m,0);
  await h.$('#at-via-list').children[0].children[3].click(); // remove first
  await h.$('#at-preview').click();assert.equal(h.calls[1].payload.via.length,1);
});
test('all-failed preview cannot write even when acknowledged; deleting station invalidates it',async()=>{
  const h=await autoHarness();await h.$('#at-add-via').click();h.$('#at-via-0').value='bad input';
  await h.$('#at-preview').click();
  const result={...h.result,multi_station:true,can_apply:false,successful_legs:0,failed_legs:2,
    waypoints:[{index:0,label:'A',coord:[30,20]},{index:1,label:'B'},{index:2,label:'C',coord:[30.02,20]}],
    legs:[{index:0,from_index:0,to_index:1,from_name:'A',to_name:'B',status:'error',error:'站点无效'}]};
  await h.context.window.autotrackResult(result,h.calls[0].ctx);
  h.$('#at-accept').checked=true;h.$('#at-accept').events.change();assert.equal(h.$('#at-apply').disabled,true);
  await h.$('#at-apply').click();assert.equal(h.calls.length,1);
  await h.$('#at-leg-results').children[1].children[3].click(); // delete B
  assert.equal(h.$('#at-download').disabled,true);
  await h.$('#at-preview').click();assert.equal(h.calls[1].payload.via.length,0);
});

test('blocked station leg shows the reported contact and leaves writing disabled',async()=>{
  const h=await autoHarness();await h.$('#at-preview').click();
  const conflict={coordinates:[[30,20],[30.02,20]],levels:[0,0],conflicts:[0],
    track_contact:{segment:0,coord:[30.006,20]}};
  const result={...h.result,multi_station:true,can_apply:false,successful_legs:0,failed_legs:1,
    waypoints:[{index:0,label:'A',coord:[30,20]},{index:1,label:'B',coord:[30.02,20]}],
    legs:[{index:0,from_index:0,to_index:1,from_name:'A',to_name:'B',status:'error',error:'接近已建轨道',conflict}]};
  await h.context.window.autotrackResult(result,h.calls[0].ctx);
  assert.equal(h.$('#at-leg-results').children[1].children[2].textContent,'经度 30.006000 · 纬度 20.000000');
  assert.equal(h.$('#at-conflict').disabled,false);
  const map=h.$('#at-map');map.setAttribute=(k,v)=>map[k]=v;
  h.$('#at-conflict').click();
  assert.ok(Math.abs(Number(map.viewBox.split(' ')[0])-196)<.01);
  assert.equal(h.$('#at-apply').disabled,true);
});

test('mixed preview needs separate consent and writes only the fingerprinted plan',async()=>{
  const h=await autoHarness();await h.$('#at-preview').click();
  const result={...h.result,multi_station:true,can_apply:true,requires_partial_confirmation:true,successful_legs:1,failed_legs:1,
    waypoints:[{index:0,label:'A',coord:[30,20]},{index:1,label:'B',coord:[30.01,20]},{index:2,label:'C',coord:[30.02,20]}],
    legs:[{index:0,from_index:0,to_index:1,from_name:'A',to_name:'B',status:'ok',preview:{...h.result,routing:{}}},
      {index:1,from_index:1,to_index:2,from_name:'B',to_name:'C',status:'error',error:'断线'}],
    skipped_legs:[{index:1,from_name:'B',to_name:'C',error:'断线'}]};
  await h.context.window.autotrackResult(result,h.calls[0].ctx);
  assert.equal(h.$('#at-partial-wrap').hidden,false);
  h.$('#at-accept').checked=true;h.$('#at-accept').events.change();
  assert.equal(h.$('#at-apply').disabled,true);
  await h.$('#at-apply').click();assert.equal(h.calls.length,1);
  h.$('#at-partial-accept').checked=true;h.$('#at-partial-accept').events.change();
  assert.equal(h.$('#at-apply').disabled,false);
  await h.$('#at-apply').click();assert.equal(h.calls[1].payload.allow_partial,true);
  assert.equal(h.calls[1].payload.fingerprint,'token');
  await h.context.window.autotrackResult({...result,partial_output:true,output_save:'new.nimbyrails5'});
  assert.match(h.$('#at-output').textContent,/跳过 1 个区间.*B → C/);
  assert.equal(h.$('#at-partial-accept').checked,false);
});

test('a confirmed parallel approach shows the map and blueprint offsets separately',async()=>{
  const h=await autoHarness(), $=h.$;
  await $('#at-preview').click();
  const routing={snap_m:[0.8,20.8],approach_adjustments:[{endpoint:1,old_snap_m:2,snap_m:20.8,blueprint_gap_m:645}]};
  const result={...h.result,multi_station:true,requires_snap_confirmation:true,successful_legs:1,failed_legs:0,
    waypoints:[{index:0,label:'A',coord:[30,20]},{index:1,label:'B',coord:[30.02,20]}],
    legs:[{index:0,from_index:0,to_index:1,from_name:'A',to_name:'B',status:'ok',preview:{...h.result,routing}}]};
  await h.context.window.autotrackResult(result,h.calls[0].ctx);
  const note=$('#at-leg-results').children[0].children[2];
  assert.match(note.textContent,/B .*2 → 20\.8 米.*蓝图端点距站点约 645 米/);
  $('#at-accept').checked=true;$('#at-accept').events.change();
  assert.equal($('#at-apply').disabled,true);
  $('#at-snap-accept').checked=true;$('#at-snap-accept').events.change();
  assert.equal($('#at-apply').disabled,false);
  await $('#at-apply').click();assert.equal(h.calls[1].payload.allow_snap,true);
});

test('isolated spur can be inspected without altering the preview or accepting the move',async()=>{
  const h=await autoHarness(), $=h.$;
  await $('#at-preview').click();
  const change={endpoint:1,reason:'isolated_spur',old_snap_m:4.6,snap_m:13.4,
    coord:[30.02,20],old_coord:[30.02,20.00008]};
  const routing={snap_m:[0,13.4],approach_adjustments:[change]};
  const result={...h.result,multi_station:true,requires_snap_confirmation:true,successful_legs:1,failed_legs:0,
    waypoints:[{index:0,label:'A',coord:[30,20]},{index:1,label:'B',coord:[30.02,20.00012]}],
    legs:[{index:0,from_index:0,to_index:1,from_name:'A',to_name:'B',status:'ok',
      preview:{...h.result,coordinates:[[30,20],change.coord],routing}}]};
  const before=JSON.stringify(result);
  await h.context.window.autotrackResult(result,h.calls[0].ctx);
  const row=$('#at-leg-results').children[0].children,map=$('#at-map');
  assert.match(row[2].textContent,/B .*4\.6 → 13\.4 米/);
  map.setAttribute=(k,v)=>map[k]=v;
  await row.find(c=>c.textContent==='对照支线与正线').click();
  assert.ok(Number(map.viewBox.split(' ')[2])<900);
  assert.equal(JSON.stringify(result),before);
  assert.equal($('#at-snap-accept').checked,false);
  assert.equal($('#at-apply').disabled,true);
});

test('unreachable spur highlights the affected station and track ends without a path',async()=>{
  const h=await autoHarness(), $=h.$;
  await $('#at-preview').click();
  const result={...h.result,multi_station:true,can_apply:false,successful_legs:0,failed_legs:1,
    waypoints:[{index:0,label:'A',coord:[30,20]},{index:1,label:'B',coord:[30.02,20]}],
    legs:[{index:0,from_index:0,to_index:1,from_name:'A',to_name:'B',status:'error',error:'断线',
      isolated_endpoints:[{endpoint:1,coord:[30.02,20],snap_m:1,service:'spur',tips:[[30.021,20]]}]}]};
  await h.context.window.autotrackResult(result,h.calls[0].ctx);
  const labels=$('#at-leg-results').children[1].children.map(c=>c.textContent);
  assert.ok(labels.some(s=>s.includes('B · 支线吸附点')&&s.includes('红叉')));
  assert.ok(labels.includes('修改站点 2')&&labels.includes('定位吸附点'));
  assert.equal($('#at-conflict').disabled,false);
  assert.equal($('#at-apply').disabled,true);
});

test('editing geometry clears partial consent and output permission',async()=>{
  const h=harness();await h.$('#at-preview').click();
  await h.context.window.autotrackResult({...h.result,requires_partial_confirmation:true,successful_legs:1,can_apply:true},h.calls[0].ctx);
  h.$('#at-partial-accept').checked=true;
  h.$('#at-gap').value='80';h.$('#at-gap').events.change();
  assert.equal(h.$('#at-partial-accept').checked,false);
  assert.equal(h.$('#at-partial-wrap').hidden,true);
  assert.equal(h.$('#at-apply').disabled,true);
});
test('late result after waypoint edit cannot restore write permission',async()=>{
  const h=await autoHarness();await h.$('#at-add-via').click();h.$('#at-via-0').value='30.005,20';
  await h.$('#at-preview').click();h.$('#at-via-0').value='30.008,20';h.$('#at-via-0').events.input();
  await h.context.window.autotrackResult(h.result,h.calls[0].ctx);assert.equal(h.$('#at-apply').disabled,true);
});

async function discoveryHarness(count=2){
  const h=await autoHarness();
  const candidates=Array.from({length:count},(_,i)=>({id:'mid'+i,name:'同名候选站',lon:30.001+i*.001,lat:20,along_m:100+i*100,distance_m:30,ambiguous:false}));
  const stations=[{id:'a',name:'A'},{id:'z',name:'Z'},...candidates];
  await h.context.window.autotrackResult({operation:'catalog',stations,maps:['map'],routes:[],node_ready:true},{catalogSave:'source.nimbyrails5'});
  h.$('#at-from').value='A — a';h.$('#at-to').value='Z — z';
  await h.$('#at-discover').click();
  const result={operation:'discover',candidates,source_sha256:'snapshot',warnings:['请核对平行线']};
  return {...h,discoveryResult:result};
}

test('discovery is read-only, requires selection and replacement consent, then fills ordered IDs',async()=>{
  const h=await discoveryHarness();
  assert.equal(h.calls[0].payload.operation,'discover');assert.equal(h.calls[0].payload.apply,undefined);
  await h.context.window.autotrackResult(h.discoveryResult,h.calls[0].ctx);
  assert.equal(h.$('#at-discovery').hidden,false);assert.equal(h.$('#at-use-discovery').disabled,true);
  for(const row of h.$('#at-discovery-list').children){assert.equal(row.children[0].checked,false);row.children[0].checked=true;row.children[0].events.change();}
  assert.equal(h.$('#at-use-discovery').disabled,true);
  h.$('#at-discovery-replace').checked=true;h.$('#at-discovery-replace').events.change();
  assert.equal(h.$('#at-use-discovery').disabled,false);
  await h.$('#at-use-discovery').click();
  assert.equal(h.$('#at-via-0').value,'同名候选站 — mid0');assert.equal(h.$('#at-via-1').value,'同名候选站 — mid1');
  assert.equal(h.$('#at-apply').disabled,true);
  await h.$('#at-preview').click();
  assert.equal(h.calls[1].payload.discovery_source_sha256,'snapshot');
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls[1].payload.via)),[{station:'mid0'},{station:'mid1'}]);
});

test('discovery results and chosen candidates cannot survive stale parameters',async()=>{
  const h=await discoveryHarness();h.$('#at-to').value='A — a';
  await h.context.window.autotrackResult(h.discoveryResult,h.calls[0].ctx);
  assert.equal(h.$('#at-discovery').hidden,true);assert.equal(h.$('#at-use-discovery').disabled,true);
});

test('discovery rejects coordinates, too many selected stations and empty selection',async()=>{
  const coord=await autoHarness();await coord.$('#at-discover').click();assert.equal(coord.calls.length,0);
  const h=await discoveryHarness(39);await h.context.window.autotrackResult(h.discoveryResult,h.calls[0].ctx);
  h.$('#at-discovery-replace').checked=true;h.$('#at-discovery-replace').events.change();
  assert.equal(h.$('#at-use-discovery').disabled,true);
  for(const row of h.$('#at-discovery-list').children){row.children[0].checked=true;row.children[0].events.change();}
  assert.equal(h.$('#at-use-discovery').disabled,true);
  await h.$('#at-use-discovery').click();assert.equal(h.$('#at-via-list').children.length,0);
});

test('nineteen intermediate stations can be selected for a twenty-one station plan',async()=>{
  const h=await discoveryHarness(19);await h.context.window.autotrackResult(h.discoveryResult,h.calls[0].ctx);
  for(const row of h.$('#at-discovery-list').children){row.children[0].checked=true;row.children[0].events.change();}
  h.$('#at-discovery-replace').checked=true;h.$('#at-discovery-replace').events.change();
  assert.equal(h.$('#at-use-discovery').disabled,false);
  await h.$('#at-use-discovery').click();
  assert.equal(h.$('#at-via-list').children.length,19);
  await h.$('#at-preview').click();assert.equal(h.calls[1].payload.via.length,19);
});

test('map points become ordered routing inputs, never a straight imported track', async()=>{
  const h=await autoHarness();
  h.context.confirm=()=>true;
  const pins=h.context.window.autotrackWaypoints;
  for(const wrong of [[],[[0,0]],[[0,0],[0,0]],[[0,91],[0,1]],[[0,0],[181,0]],Array(41).fill([0,0])])
    assert.equal(pins(wrong),false);
  assert.equal(h.$('#at-from').value,'30,20');
  const features=[[30,20],[30.01,20],[30.02,20]].map(coordinates=>({type:'Feature',geometry:{type:'Point',coordinates}}));
  h.$('#at-file').files=[{name:'test.geojson',text:async()=>JSON.stringify({type:'FeatureCollection',features})}];
  await h.$('#at-file').events.change();
  assert.equal(h.$('#at-preset').value,'auto');
  assert.equal(h.$('#at-from').value,'30.0000000, 20.0000000');
  assert.equal(h.$('#at-to').value,'30.0200000, 20.0000000');
  assert.equal(h.$('#at-apply').disabled,true);
  await h.$('#at-preview').click();
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0].payload.via)),[{coord:[30.01,20]}]);
});

test('mod track choices survive filtering, sync across structures and reset on a new catalog',async()=>{
  const h=harness(), ctx={catalogSave:'source.nimbyrails5'};
  const catalog={operation:'catalog',source_sha256:'ok',stations:[],maps:[],routes:[],track_types:[
    {variant:260,title:'Rapid',key:'rapid_mod',available:true,speeds:[110,220,330],nodes:9},
    {variant:262,title:'Disabled',key:'old',available:false,speeds:[10,20,30],nodes:7}]};
  await h.context.window.autotrackResult(catalog,ctx);
  const ground=h.$('#at-variant'),bridge=h.$('#at-bridge-variant'),search=h.$('#at-track-search');
  assert.equal(ground.children.at(-1).children.length,1);
  assert.match(bridge.children.at(-1).children[0].textContent,/330 km\/h/);
  ground.value='260';search.value='no matches';search.events.input();
  assert.equal(ground.children.at(-1).children[0].value,'260');
  await h.$('#at-track-sync').click();
  assert.equal(bridge.value,'260');
  await h.$('#at-preview').click();
  assert.equal(h.calls[0].payload.track_source_sha256,'ok');
  assert.equal(h.calls[0].payload.tunnel_variant,260);
  await h.context.window.autotrackResult({...catalog,source_sha256:'changed'},ctx);
  assert.equal(ground.value,'6');assert.equal(bridge.value,'6');
});

test('large real network map batches segments without phantom connections',()=>{
  const app=fs.readFileSync(path.join(__dirname,'../web/app.js'),'utf8');
  const draw=app.slice(app.indexOf('function realnetDrawTracks()'),app.indexOf('function onTrackGeometry('));
  const batches=[],segments=Array.from({length:1025},(_,i)=>[121,31,121+i/10000,32]);
  const L={canvas:()=>({}),layerGroup:()=>({addTo:()=>({clearLayers(){}})}),
    polyline:paths=>({addTo(){batches.push(paths);}})};
  vm.runInNewContext(draw+'realnetDrawTracks();',{L,REALNET:{ready:true,map:{}},state:{trackSegments:segments},$:()=>({checked:true})});
  assert.deepEqual(batches.map(b=>b.length),[1024,1]);
  assert.deepEqual(JSON.parse(JSON.stringify(batches[0][1])),[[31,121],[32,121.0001]]);
});
