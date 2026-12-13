/* Experimental blueprint UI; computation/writing uses the existing hidden worker. */
(() => {
  'use strict';
  viewMeta.autotrack = ['TRACK BLUEPRINTS', "Automatic track laying"];
  let imported = null, preview = null, revision = 0, catalog = null;
  let viaValues=[],pins={},breaks={};
  let discovery=null, discoveredSource=null;
  const tutorialKey='nimby.autotrack.tutorial.v6';
  let tutorialSeen=false,tutorialTouched=false;
  const tutorialReady=api('/api/workspace/state',{method:'POST',body:JSON.stringify({key:tutorialKey})}).then(r=>{if(!tutorialTouched)tutorialSeen=r.value?.seen===true;}).catch(()=>{});
  const lessons=[
    ["Select a save to read automatically","Select the recently saved file in the overview. This page reads station names, Steam map data and local routes automatically. Routing requires Node.js 22+; missing components are reported, never installed silently."],
    ["Add or find intermediate stations","Type full station names from your save. For duplicates, pick the station ID from the list. Use Find intermediate stations to review built and planned stops near the route and replace intermediate stops. You can also add stops manually, enter coordinates or reorder up to 40 stops."],
    ["Configure structures and avoidance separately","Auto mode respects mapped bridges and tunnels. Choose how to avoid roads, water, player tracks and station areas. Avoidance adjusts only new blueprints. An occupied target layer stops construction. Connect endpoints manually. Each structure can use built-in or mod tracks. Layers describe relative height."],
    ["You may generate only the sections that passed","Check each leg. When some fail, keep the successful legs and leave gaps, or remove stations or change track types and preview again. At least one leg must pass. Review connections, gaps and signals in the new test save in game. Keep your original."]
  ];
  let lesson=0;
  function showLesson(){
    $('#at-tutorial').hidden=false;$('#at-tutorial-title').textContent=`${lesson+1} / ${lessons.length} · ${lessons[lesson][0]}`;
    $('#at-tutorial-text').textContent=lessons[lesson][1];$('#at-tutorial-back').disabled=lesson===0;
    $('#at-tutorial-next').textContent=lesson===lessons.length-1?"Got it — get started":"Next";
  }
  function closeLesson(){
    $('#at-tutorial').hidden=true;tutorialSeen=true;tutorialTouched=true;
    api('/api/workspace/state',{method:'POST',body:JSON.stringify({key:tutorialKey,patch:{seen:true}})}).catch(()=>toast("Tutorial closed, but read status could not be saved.",true));
  }
  $('#at-help').addEventListener('click',()=>{lesson=0;showLesson();});
  $('#at-tutorial-back').addEventListener('click',()=>{lesson=Math.max(0,lesson-1);showLesson();});
  $('#at-tutorial-next').addEventListener('click',()=>{if(lesson===lessons.length-1)closeLesson();else{lesson++;showLesson();}});
  $('#at-tutorial-close').addEventListener('click',closeLesson);
  function option(label,value){const element=document.createElement('option');element.textContent=label;element.value=value;return element;}
  const trackSelect=$('#at-tracks'), directionSelect=$('#at-direction');
  const remembered={1:'forward',2:'left'};
  const signalMode=$('#at-signal-mode'), speedRows=[];
  function syncSignals(){
    signalMode.disabled=trackSelect.value==='1';
    if(signalMode.disabled)signalMode.value='off';
    $('#at-signal-spacing').disabled=$('#at-signal-clearance').disabled=!signalMode.value||signalMode.value==='off';
  }
  signalMode.addEventListener('change',()=>{syncSignals();invalidate();});
  for(const id of ['#at-signal-spacing','#at-signal-clearance'])$(id).addEventListener('input',invalidate);
  $('#at-add-speed').addEventListener('click',()=>{
    if(speedRows.length>=100)return;
    const row=document.createElement('div'), fields={};
    for(const [key,name,value,min,max] of [['leg',"Leg number",1,1,39],['start_m',"Start in m",0,0],['end_m',"End in m (optional)",'',1],['kmh',"Speed km/h",60,1,1000]]){
      const label=document.createElement('label'), input=document.createElement('input');
      input.type='number';input.value=String(value);input.min=min;if(max)input.max=max;
      input.addEventListener('input',invalidate);
      label.textContent=name;label.append(input);row.append(label);fields[key]=input;
    }
    const remove=document.createElement('button');remove.type='button';remove.textContent="Remove section";
    remove.addEventListener('click',()=>{
      speedRows.splice(speedRows.indexOf(fields),1);row.remove();$('#at-add-speed').disabled=false;invalidate();
    });
    speedRows.push(fields);row.append(remove);$('#at-speed-rows').append(row);
    $('#at-add-speed').disabled=speedRows.length>=100;invalidate();
  });
  function infraSettings(){
    const settings={};
    if(!signalMode.disabled&&signalMode.value&&signalMode.value!=='off'){
      settings.signal_mode=signalMode.value;
      settings.signal_spacing_m=Number($('#at-signal-spacing').value);
      settings.signal_clearance_m=Number($('#at-signal-clearance').value);
    }
    if(speedRows.length)settings.speed_sections=speedRows.map(fields=>Object.fromEntries(
      Object.entries(fields).map(([key,el])=>[key,el.value===''?null:Number(el.value)])));
    return settings;
  }
  function syncDirection(){
    syncSignals();
    const single=trackSelect.value==='1';
    const choices=single ? [option("Origin → Destination",'forward'),option("Destination → Origin",'reverse')]
      : [option("Forward on the left",'left'),option("Forward on the right",'right')];
    directionSelect.replaceChildren(...choices);
    directionSelect.value=remembered[single?1:2];
    $('#at-direction-note').textContent=single
      ? "Follows the centerline. Reverse keeps stop order and mileage unchanged. Set signals separately for one-way running."
      : "Face the destination to determine left and right. The opposite track runs back at 5 m spacing. Automatic signals are optional.";
  }
  trackSelect.addEventListener('change',()=>{syncDirection();invalidate();});
  directionSelect.addEventListener('change',()=>{
    remembered[trackSelect.value||2]=directionSelect.value;
    invalidate();
  });
  syncDirection();
  function layoutLabel(result){
    return {left:"Double track · Forward on the left",right:"Double track · Forward on the right",
      forward:"Single track · Origin → Destination",reverse:"Single track · Destination → Origin"}[result.track_direction]||'';
  }
  const materialInputs=['#at-variant','#at-tunnel-variant','#at-bridge-variant'];
  const builtins=materialInputs.map(id=>Array.from($(id).children));
  function showMaterials(reset=false){
    const query=($('#at-track-search').value||'').trim().toLowerCase();
    const mods=(catalog?.track_types||[]).filter(t=>t.variant>6&&t.available)
      .sort((a,b)=>b.nodes-a.nodes||a.title.localeCompare(b.title)||a.variant-b.variant);
    const matches=mods.filter(t=>[t.title,t.key,t.variant,...t.speeds].join(' ').toLowerCase().includes(query));
    materialInputs.forEach((id,index)=>{
      const select=$(id),previous=Number(select.value||6);
      select.replaceChildren(...builtins[index]);
      const keep=!reset&&mods.find(t=>t.variant===previous);
      const rows=keep&&!matches.includes(keep)?[keep,...matches]:matches;
      for(const used of [true,false]){
        const group=document.createElement('optgroup');
        group.label=used?"Used in this save":"Other enabled mods";
        for(const t of rows){
          if((t.nodes>0)!==used)continue;
          const title=t.title+' · '+t.speeds[index]+' km/h · #'+t.variant;
          const opt=option(title,String(t.variant));opt.title=t.key;group.append(opt);
        }
        if(group.children.length)select.append(group);
      }
      select.value=String(previous<=6||keep?previous:6);
    });
    $('#at-track-tools').hidden=!mods.length;
    $('#at-track-count').textContent=matches.length+' / '+mods.length+" mod track types";
    return mods.length;
  }
  $('#at-track-search').addEventListener('input',()=>showMaterials());
  $('#at-track-sync').addEventListener('click',()=>{
    $('#at-track-search').value='';
    showMaterials();
    for(const id of materialInputs.slice(1))$(id).value=$('#at-variant').value;
    invalidate();
  });
  function stationLabel(s){return `${s.name.replace(/[\r\n\t]+/g,' ')} — ${s.id}`;}
  const stationKey=text=>text.normalize('NFC').trim().replace(/\s+/gu,' ');
  function indexStations(stations){
    const labels=new Map(),names=new Map();
    for(const station of stations){
      labels.set(stationKey(stationLabel(station)),station);
      const name=stationKey(station.name);
      if(name)names.set(name,names.has(name)?null:station);
    }
    return {labels,names};
  }
  function endpoint(input,show=false){
    const value=stationKey(input.value);
    const selected=catalog.labels.get(value);
    const match=value.match(/^(-?\d+(?:\.\d+)?)\s*[,，]\s*(-?\d+(?:\.\d+)?)$/);
    const station=selected||(!match&&catalog.names.get(value));
    const issue=station||match?'':!value?"Enter a station name or coordinates"
      :catalog.names.has(value)?"Multiple stops have this name. Choose a station with its ID from the list"
      :"Station not found in this save. Check your saved progress and reload, or enter coordinates";
    if(show){
      const hint=$('#'+input.id+'-hint');
      input.setAttribute('aria-invalid',String(!!issue));
      hint.textContent=issue||(station?"Matched · "+stationLabel(station):"Using coordinates");
      hint.hidden=false;
    }
    if(station)return {station:station.id};
    if(match)return {coord:[Number(match[1]),Number(match[2])]};
    return {name:value};
  }
  function bindStationInput(input,hint,viaIndex){
    hint.className='at-station-hint';hint.hidden=true;
    input.setAttribute('aria-describedby',hint.id);
    input.addEventListener('input',()=>{
      if(viaIndex!==undefined)viaValues[viaIndex]=input.value;
      hint.textContent='';hint.hidden=true;input.setAttribute('aria-invalid','false');invalidate();
    });
    input.addEventListener('blur',()=>{if(catalog)endpoint(input,true);});
  }
  for(const key of ['from','to'])bindStationInput($('#at-'+key),$('#at-'+key+'-hint'));
  function refreshStationHints(){
    for(const id of ['at-from','at-to',...viaValues.map((_,i)=>'at-via-'+i)]){
      const input=$('#'+id);
      if(catalog&&input.value)endpoint(input,true);
      else{const hint=$('#'+id+'-hint');hint.textContent='';hint.hidden=true;input.setAttribute('aria-invalid','false');}
    }
  }
  function syncVia(){viaValues=viaValues.map((value,i)=>$(`#at-via-${i}`).value);}
  function renderVia(){
    const rows=viaValues.map((value,i)=>{
      const row=document.createElement('div');row.className='at-via-row';
      const label=document.createElement('label');label.textContent=`Intermediate stops ${i+1}`;
      const input=document.createElement('input');input.id=`at-via-${i}`;input.value=value;
      input.setAttribute('list','at-stations');input.placeholder="Enter the full station name or coordinates";
      const hint=document.createElement('small');hint.id=input.id+'-hint';
      bindStationInput(input,hint,i);
      label.append(input,hint);row.append(label);
      [["Move up",-1],["Move down",1],["Remove",0]].forEach(([name,delta])=>{
        const button=document.createElement('button');button.type='button';button.className='text-button';button.textContent=name;
        button.setAttribute('data-icon',delta<0?'up':delta?'down':'cleanup');
        button.setAttribute('aria-label',`${name} Intermediate stops ${i+1}`);
        button.disabled=(delta===-1&&i===0)||(delta===1&&i===viaValues.length-1);
        button.addEventListener('click',()=>{
          syncVia();if(delta)[viaValues[i],viaValues[i+delta]]=[viaValues[i+delta],viaValues[i]];else viaValues.splice(i,1);
          invalidate();renderVia();updateMode();
        });row.append(button);
      });return row;
    });
    $('#at-via-list').replaceChildren(...rows);$('#at-add-via').disabled=viaValues.length>=38;
    refreshStationHints();
  }
  function removeStation(index){
    syncVia();const all=[$('#at-from').value,...viaValues,$('#at-to').value];
    if(all.length<=2){toast("Keep at least an origin and destination; edit this stop instead.",true);return;}
    all.splice(index,1);$('#at-from').value=all[0];$('#at-to').value=all[all.length-1];viaValues=all.slice(1,-1);
    invalidate();renderVia();updateMode();toast("Stop removed from the plan; preview the new adjacent section.");
  }
  $('#at-add-via').addEventListener('click',()=>{
    syncVia();if(viaValues.length>=38)return;viaValues.push('');invalidate();renderVia();updateMode();
  });
  async function readCatalog(){
    const save=$('#save-select').value;if(!save)return;
    if(state.taskActive){toast("Wait for the current task before reading files again.",true);return;}
    invalidate();catalog=null;$('#at-track-search').value='';showMaterials(true);discoveredSource=null;$('#at-catalog-state').textContent="Reading stations, game map data and local routes in the background…";
    refreshStationHints();
    await startTask('autotrack',{save,operation:'catalog'},{catalogSave:save,sourceRevision:state.saveRevision});
  }
  function updateMode(){
    const mode=$('#at-preset').value;
    $('#at-via-panel').hidden=mode!=='auto';
    ['#at-start','#at-end'].forEach(id=>{$(id).disabled=mode==='auto'&&viaValues.length>0;});
    ['#at-from','#at-to','#at-map-path','#at-rail-type'].forEach(id=>{$(id).disabled=mode!=='auto';});
    $('#at-route-path').disabled=mode!=='file';$('#at-file').disabled=mode!=='custom';
    ['#at-from','#at-to','#at-map-path','#at-rail-type','#at-route-path','#at-file'].forEach(id=>{const label=$(id).closest?.('label');if(label)label.hidden=$(id).disabled;});
  }
  let focus=[450,160], zoom=1, contacts=[], contactIndex=0, editableParts=[], arrows=[];
  const points=$('#at-points'), undoPoints=[], redoPoints=[];
  let previous='';
  function updatePoints(value,record=true){
    if(value!==previous&&record){undoPoints.push(previous);if(undoPoints.length>30)undoPoints.shift();redoPoints.length=0;}
    points.value=previous=value;
    $('#at-undo-route').disabled=!undoPoints.length;$('#at-redo-route').disabled=!redoPoints.length;
  }
  points.addEventListener('input',()=>{updatePoints(points.value);invalidate();});
  function movePoints(from,to){
    if(!from.length)return;
    to.push(previous);updatePoints(from.pop(),false);invalidate();
  }
  $('#at-undo-route').addEventListener('click',()=>movePoints(undoPoints,redoPoints));
  $('#at-redo-route').addEventListener('click',()=>movePoints(redoPoints,undoPoints));
  function readPoints(){
    const coords=points.value.trim().split(/\r?\n/).map((s,i)=>{
      const row=s.trim().split(/\s*[,，]\s*|\s+/).map(v=>v?Number(v):NaN);
      if(row.length!==2||!row.every(Number.isFinite)||Math.abs(row[0])>180||Math.abs(row[1])>80)throw Error(`No. ${i+1} has invalid coordinates`);
      return row;
    });
    if(coords.length<2||coords.length>4000)throw Error("Route must have 2–4000 nodes");
    return {type:'LineString',coordinates:coords};
  }
  $('#at-use-route').addEventListener('click',()=>{
    try{
      imported=readPoints();discoveredSource=null;$('#at-preset').value='custom';$('#at-file').value='';
      $('#at-start').value='0';$('#at-end').value='';
      updateMode();invalidate();$('#at-preview').click();
    }catch(e){toast(e.message,true);}
  });
  $('#at-export-route').addEventListener('click',()=>{
    try{
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([JSON.stringify(readPoints())],{type:'application/geo+json'}));
      link.download='route.geojson';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    }catch(e){toast(e.message,true);}
  });
  function copyPart(part,index=0){
    if(!part)return;
    const lines=part.coordinates.map(row=>row.join(', '));
    updatePoints(lines.join('\n'));
    $('#at-geometry').open=true;
    const start=lines.slice(0,index).reduce((n,line)=>n+line.length+1,0);
    points.focus();points.setSelectionRange(start,start+lines[index].length);
  }
  $('#at-clone-route').addEventListener('click',()=>copyPart(editableParts[+$('#at-leg-choice').value]));
  function zoomMap(factor,center=focus){
    zoom=Math.min(1024,Math.max(1,zoom*factor));focus=zoom===1?[450,160]:center;
    for(const arrow of arrows)arrow.setAttribute('transform','scale('+(1/zoom)+')');
    $('#at-map').setAttribute('viewBox',`${focus[0]-450/zoom} ${focus[1]-160/zoom} ${900/zoom} ${320/zoom}`);
  }
  $('#at-zoom-in').addEventListener('click',()=>zoomMap(2));
  $('#at-zoom-out').addEventListener('click',()=>zoomMap(.5));
  $('#at-fit').addEventListener('click',()=>zoomMap(0));
  $('#at-conflict').addEventListener('click',()=>{
    if(contacts.length)zoomMap(5/zoom,contacts[contactIndex++%contacts.length]);
  });
  function invalidate() {
    revision++; preview = null;
    $('#at-grade-wrap').hidden=true;$('#at-grade-accept').checked=false;
    $('#at-signal-wrap').hidden=true;$('#at-signal-accept').checked=false;
    $('#at-infra-result').replaceChildren();
    $('#at-ports').replaceChildren();
    contacts=[];contactIndex=0;editableParts=[];arrows=[];zoomMap(0);
    $('#at-leg-choice').replaceChildren();$('#at-clone-route').disabled=$('#at-conflict').disabled=true;
    $('#at-snap-wrap').hidden=true;$('#at-snap-accept').checked=false;
    $('#at-overlap-wrap').hidden=true;$('#at-overlap-accept').checked=false;
    discovery=null;$('#at-discovery').hidden=true;$('#at-discovery-list').replaceChildren();
    $('#at-discovery-replace').checked=false;$('#at-use-discovery').disabled=true;
    $('#at-apply').disabled = $('#at-download').disabled = true;
    $('#at-accept').checked = false;
    $('#at-partial-accept').checked=false;$('#at-partial-wrap').hidden=true;
    $('#at-apply').textContent="Generate new test save";
    $('#at-state').textContent = "Parameters changed; preview again";
    $('#at-save-name').textContent = $('#save-select').value.split(/[\\/]/).pop() || "Not selected";
    $('#at-map').replaceChildren(); $('#at-summary').textContent = "Waiting for a preview of this save and these settings";
    $('#at-warnings').replaceChildren(); $('#at-output').textContent = '';
    $('#at-leg-results').replaceChildren();
  }
  function syncApply(){
    $('#at-apply').disabled=!!state.taskActive||!preview||preview.result.can_apply===false||!$('#at-accept').checked||
      (!!preview.result.requires_snap_confirmation&&!$('#at-snap-accept').checked)||
      (!!preview.result.requires_grade_confirmation&&!$('#at-grade-accept').checked)||
      (!!preview.result.requires_signal_confirmation&&!$('#at-signal-accept').checked)||
      (!!preview.result.requires_overlap_confirmation&&!$('#at-overlap-accept').checked)||
      (!!preview.result.requires_partial_confirmation&&!$('#at-partial-accept').checked);
  }
  function request(showHints=false) {
    const save = $('#save-select').value;
    if (!save) throw new Error("Select a save in the overview first");
    const preset = $('#at-preset').value;
    if (preset === 'custom' && !imported) throw new Error("Import a GeoJSON route file first");
    let extra={};
    if(preset==='auto'){
      if(!catalog||catalog.save!==save)throw new Error("Wait for the current save to finish loading");
      if(!catalog.node_ready)throw new Error("Node.js not found. Install Node.js 22+ and reopen the toolkit, or choose a local GeoJSON");
      syncVia();
      const from=endpoint($('#at-from'),showHints),to=endpoint($('#at-to'),showHints);
      const via=viaValues.map((_,i)=>endpoint($('#at-via-'+i),showHints));
      extra={inspect_platforms:true,connect_platforms:$('#at-connect').checked,platform_pins:{...pins},layer_breaks:{...breaks},from_station:from.station,from_coord:from.coord,from_name:from.name,
        to_station:to.station,to_coord:to.coord,to_name:to.name,via,
        station_source_sha256:catalog.source_sha256,map_path:$('#at-map-path').value,rail_type:$('#at-rail-type').value};
    }
    if(preset==='file')extra.route_path=$('#at-route-path').value;
    Object.assign(extra,infraSettings());
    const usesMods=materialInputs.some(id=>Number($(id).value)>6);
    if(usesMods&&(!catalog?.source_sha256||catalog.save!==save))throw new Error("Choose a verified mod track from the current save");
    return {save, preset, level_height_m:Number($('#at-height').value), map_conflicts:true, ...extra, ...(usesMods?{track_source_sha256:catalog.source_sha256}:{}), ...(discoveredSource?{discovery_source_sha256:discoveredSource}:{}),geojson:preset === 'custom' ? imported : null,
      bridge_variant:Number($('#at-bridge-variant').value||6),tunnel_variant:Number($('#at-tunnel-variant').value||6),structure_mode:$('#at-structure').value||'auto',
      obstacle_mode:$('#at-structure').value==='auto'?($('#at-obstacles')?.value||'off'):'off',
      player_obstacle_mode:($('#at-structure').value||'auto')==='auto'?($('#at-player-obstacles').value||'off'):'off',
      player_station_radius_m:Number($('#at-player-radius').value||60),
      track_count:Number(trackSelect.value||2),track_direction:directionSelect.value,
      variant:Number($('#at-variant').value), start_m:preset==='auto'&&viaValues.length?0:Number($('#at-start').value),
      end_m:preset==='auto'&&viaValues.length?null:($('#at-end').value === '' ? null : Number($('#at-end').value)), gap_m:Number($('#at-gap').value)};
  }
  function drawArrows(svg,positions,direction){
    // Space the arrows by screen distance, independent of control point density.
    const lengths=positions.slice(1).map(([x,y],i)=>Math.hypot(x-positions[i][0],y-positions[i][1]));
    const total=lengths.reduce((sum,n)=>sum+n,0);
    if(total<32)return;
    const count=Math.min(6,Math.max(1,Math.round(total/165)));
    const paired=direction==='left'||direction==='right';
    const offset=direction==='left'?-10:10;
    let i=0,start=0;
    for(let n=0;n<count;n++){
      const at=total*(n+0.5)/count;
      while(start+lengths[i]<at)start+=lengths[i++];
      const [x,y]=positions[i],dx=positions[i+1][0]-x,dy=positions[i+1][1]-y;
      const t=(at-start)/lengths[i];
      const group=document.createElementNS(SVG_NS,'g');
      group.setAttribute('transform',`translate(${x+t*dx} ${y+t*dy}) rotate(${Math.atan2(dy,dx)*180/Math.PI})`);
      const symbol=document.createElementNS(SVG_NS,'g');
      for(const reverse of paired?[false,true]:[direction==='reverse']){
        const arrow=document.createElementNS(SVG_NS,'path');
        arrow.setAttribute('class','at-arrow');
        arrow.setAttribute('d','M-10 -8 L11 0 L-10 8 L-5 0 Z');
        arrow.setAttribute('transform',`translate(0 ${paired?(reverse?-offset:offset):0}) rotate(${reverse?180:0})`);
        symbol.append(arrow);
      }
      arrows.push(symbol);group.append(symbol);svg.append(group);
    }
  }
  // Keep the screen transform out of the JSON preview and the write request.
  const approachViews=new WeakMap();
  function locateApproach(row,change){
    if(!approachViews.has(change))return;
    const button=document.createElement('button');
    button.type='button';button.className='text-button';button.setAttribute('data-icon','pin');
    button.textContent=change.old_coord?"Compare spur and main track":"Locate snap point";
    button.addEventListener('click',()=>{
      const [center,factor]=approachViews.get(change);
      zoomMap(factor/zoom,center);
      $('#at-map').scrollIntoView?.({block:'nearest'});
    });
    row.append(button);
  }
  function draw(result) {
    const svg = $('#at-map'); svg.replaceChildren();
    contacts=[];contactIndex=0;arrows=[];zoomMap(0);
    const legs=result.multi_station?result.legs.filter(l=>l.preview||l.conflict):[];
    const parts=result.multi_station?legs.map(l=>l.preview||l.conflict):[result];
    editableParts=parts;
    $('#at-clone-route').disabled=!parts.length;
    $('#at-leg-choice').replaceChildren(...parts.map((_,i)=>option(legs[i]?`${legs[i].index+1} · ${legs[i].from_name} ${result.track_direction==='reverse'?'←':result.track_count===2?'⇄':'→'} ${legs[i].to_name}`:"Current route",String(i))));
    const stations=result.multi_station?result.waypoints.filter(p=>Array.isArray(p.coord)&&p.coord.every(Number.isFinite)):[];
    const layerPoints=(result.legs||[]).filter(l=>l.layer_break).map(l=>l.layer_break.coord)
      .concat(parts.flatMap(p=>(p.grade_changes||[]).map(g=>g.coord)));
    const adjustments=parts.flatMap(p=>p.routing?.approach_adjustments||[]).filter(c=>c.old_coord&&c.coord);
    const isolated=(result.legs||[]).flatMap(leg=>leg.isolated_endpoints||[]);
    const coords=parts.flatMap(p=>p.coordinates).concat(stations.map(p=>p.coord),layerPoints,
      adjustments.flatMap(c=>[c.coord,c.old_coord]),isolated.flatMap(c=>[c.coord,...c.tips]));
    if(!coords.length)return;
    const lat = coords.reduce((sum,p) => sum+p[1],0)/coords.length;
    const project=p=>[p[0]*Math.cos(lat*Math.PI/180),-p[1]];
    const pts = coords.map(project);
    const xs=pts.map(p=>p[0]), ys=pts.map(p=>p[1]);
    const minX=Math.min(...xs), maxX=Math.max(...xs), minY=Math.min(...ys), maxY=Math.max(...ys);
    const scale=Math.min(820/Math.max(maxX-minX,1e-9),240/Math.max(maxY-minY,1e-9));
    const position=coord=>{const p=project(coord);return [450+(p[0]-(minX+maxX)/2)*scale,160+(p[1]-(minY+maxY)/2)*scale];};
    parts.forEach(part=>{
      const positions=part.coordinates.map(position);
      const repairs=new Map(), conflicts=new Set(part.conflicts), overlaps=new Set(part.overlap_segments);
      for(const s of [...(part.obstacle_avoidance?.segments||[]),...(part.player_obstacle_avoidance?.segments||[])]){
        repairs.set(s.segment,[...new Set([...(repairs.get(s.segment)||[]),...s.reasons])]);
      }
      positions.slice(1).forEach((p,i)=>{
      const a=positions[i],mid=[(a[0]+p[0])/2,(a[1]+p[1])/2];
      if(conflicts.has(i)||overlaps.has(i)||repairs.has(i)){
        contacts.push(part.track_contact?.segment===i?position(part.track_contact.coord):mid);
      }
      const halves=part.levels[i]===part.levels[i+1]?[[a,p,part.levels[i]]]:[[a,mid,part.levels[i]],[mid,p,part.levels[i+1]]];
      halves.forEach(([start,end,level])=>{
        const segment=document.createElementNS(SVG_NS,'line');
        for (const [key,value] of Object.entries({x1:start[0],y1:start[1],x2:end[0],y2:end[1],stroke:level===2?'#ffbc66':level===1?'#b59aff':'#53decc','stroke-width':4}))segment.setAttribute(key,value);
        segment.setAttribute('vector-effect','non-scaling-stroke');
        if(conflicts.has(i)||overlaps.has(i)){
          segment.setAttribute('stroke',conflicts.has(i)?'#ff685f':'#ffdf38');
          segment.setAttribute('stroke-dasharray','7 3');
          segment.setAttribute('stroke-width','6');
        }
        segment.addEventListener('click',()=>{focus=mid;copyPart(part,i);});
        if(repairs.has(i)){const title=document.createElementNS(SVG_NS,'title');title.textContent="Avoidance checks: "+repairs.get(i).map(r=>({water:"Water",road:"Roads",player_track:"Player tracks (including blueprints)",player_station:"Station-center protection zone"}[r]||r)).join('、')+"; Existing levels can be retained; verify in game";segment.append(title);}
        svg.append(segment);
      });
      });
      if(part.can_apply!==false)drawArrows(svg,positions,result.track_direction);
    });
    for(const section of result.speed_plan?.sections||[]){
      const line=document.createElementNS(SVG_NS,'polyline');
      for(const [k,v] of Object.entries({points:section.coordinates.map(position).join(' '),stroke:'#92baff',fill:'none','stroke-width':12,'stroke-opacity':.45,'stroke-dasharray':'3 5','vector-effect':'non-scaling-stroke','pointer-events':'none'}))line.setAttribute(k,v);
      svg.append(line);
    }
    for(const pair of result.connectors||[]){
      const [[x1,y1],[x2,y2]]=pair.map(position);
      const link=document.createElementNS(SVG_NS,'line');
      for(const [key,value] of Object.entries({x1,y1,x2,y2,stroke:'#7ff6a0','stroke-width':5,'vector-effect':'non-scaling-stroke'}))link.setAttribute(key,value);
      svg.append(link);
    }
    for(const point of layerPoints){
      const p=position(point), ring=document.createElementNS(SVG_NS,'circle');
      for(const [key,value] of Object.entries({cx:p[0],cy:p[1],r:6,fill:'none',stroke:'#ff866d','stroke-width':2,'vector-effect':'non-scaling-stroke'}))ring.setAttribute(key,value);
      contacts.push(p);svg.append(ring);
    }
    renderInfra(result,svg,position);
    const markers=result.multi_station?stations.map(s=>[s.coord,`${s.index+1} · ${s.label}`,s.status]):
      [[result.coordinates[0],"Origin",'ready'],[result.coordinates[result.coordinates.length-1],"Destination",'ready']];
    markers.forEach(([coord,name,status])=>{
      const p=position(coord),text=document.createElementNS(SVG_NS,'text'),circle=document.createElementNS(SVG_NS,'circle');
      const group=document.createElementNS(SVG_NS,'g'),symbol=document.createElementNS(SVG_NS,'g');
      group.setAttribute('transform','translate('+p.join(' ')+')');
      circle.setAttribute('r',5);circle.setAttribute('fill',status==='ready'?'#53decc':'#ff8d83');
      text.setAttribute('y',22);text.setAttribute('fill','#fff');
      text.setAttribute('text-anchor',p[0]>600?'end':'start');text.setAttribute('font-size','12');
      text.textContent=name;symbol.append(circle,text);arrows.push(symbol);group.append(symbol);svg.append(group);
    });
    const seen=new Set();
    function mark(coord,color,path,label){
      const key=color+coord.join(',');
      if(seen.has(key))return;
      seen.add(key);
      const group=document.createElementNS(SVG_NS,'g'),symbol=document.createElementNS(SVG_NS,'path');
      group.setAttribute('transform','translate('+position(coord).join(' ')+')');
      for(const [k,v] of Object.entries({d:path,stroke:color,'stroke-width':2,fill:'none'}))symbol.setAttribute(k,v);
      const title=document.createElementNS(SVG_NS,'title');title.textContent=label+' · '+coord.map(x=>x.toFixed(6)).join(', ');
      symbol.append(title);arrows.push(symbol);group.append(symbol);svg.append(group);
    }
    for(const c of [...adjustments,...isolated]){
      const center=position(c.coord), others=c.old_coord?[c.old_coord]:c.tips;
      const extent=Math.max(0,...others.map(p=>{const [x,y]=position(p);return Math.max(Math.abs(x-center[0])/370,Math.abs(y-center[1])/125);}));
      // Keep a metre-scale shift visible even when the full route spans kilometres.
      const distance=c.old_coord?Math.hypot(...position(c.old_coord).map((v,i)=>v-center[i])):0;
      approachViews.set(c,[center,distance?Math.min(1024,64/distance):Math.min(18,extent?1/extent:18)]);
      if(c.old_coord){
        mark(c.old_coord,'#ff966f','M-5 -5 L5 5 M5 -5 L-5 5',"Original spur snap point");
        mark(c.coord,'#ffdb54','M0 -8 L8 0 L0 8 L-8 0 Z',"Main track snap point");
      }else{
        mark(c.coord,'#ff9960','M0 -8 L8 0 L0 8 L-8 0 Z',"Check this snap point");
        contacts.push(center);
        for(const p of c.tips)mark(p,'#ff7777','M-5 -5 L5 5 M5 -5 L-5 5',"Map track end");
      }
    }
    $('#at-conflict').disabled=!contacts.length;
  }
  function renderInfra(result,svg,position){
    const root=$('#at-infra-result'), plan=result.signal_plan;
    root.replaceChildren();
    $('#at-signal-wrap').hidden=!result.requires_signal_confirmation;
    $('#at-signal-accept').checked=false;
    const add=(tag,text,parent=root)=>{
      const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
    };
    if(plan){
      const names={path:"Path signal",oneway:"One-way sign",beacon:"Balise"};
      const text=post=>[post.leg,post.lane?'←':'→',names[post.kind],post.along_m+' m',post.id].join(' · ');
      add('strong',Object.entries(names).map(([k,v])=>v+' × '+plan.counts[k]).join('　'));
      add('p',"Green dots mark forward path signals and white dots mark reverse signals. Expand a leg to locate each item. Distances start at the trimmed leg origin.");
      for(const post of plan.posts){
        if(post.kind!=='path')continue;
        const p=position(post.coord),group=document.createElementNS(SVG_NS,'g'),dot=document.createElementNS(SVG_NS,'circle');
        group.setAttribute('transform','translate('+p.join(' ')+')');
        for(const [k,v] of Object.entries({r:4,fill:post.lane?'#fff':'#70fa99',stroke:'#072637','stroke-width':1.4}))dot.setAttribute(k,v);
        const title=document.createElementNS(SVG_NS,'title');title.textContent=text(post);
        dot.append(title);dot.addEventListener('click',()=>zoomMap(12/zoom,p));
        arrows.push(dot);group.append(dot);svg.append(group);
      }
      for(const leg of plan.legs){
        const details=add('details','');
        add('summary',["Section "+leg.leg,leg.pairs+" signal pairs","Longest gap ≈ "+leg.longest_m+' m',"Skipped positions "+leg.excluded].join(' · '),details);
        const list=add('div','',details);list.className='at-posts';
        details.addEventListener('toggle',()=>{
          if(!details.open||list.children.length)return;
          for(const post of plan.posts.filter(p=>p.leg===leg.leg)){
            const button=add('button',text(post),list);button.type='button';
            button.addEventListener('click',()=>{zoomMap(24/zoom,position(post.coord));svg.scrollIntoView({block:'nearest'});});
          }
        });
      }
    }
    if(result.speed_plan){
      add('h4',"Blue dashes · speed preview only, excluded from the save");
      for(const s of result.speed_plan.sections)add('p',["Section "+s.leg,s.start_m+'–'+s.end_m+' m',s.kmh+' km/h'].join(' · '));
    }
  }
  function renderPorts(result){
    const root=$('#at-ports');
    root.replaceChildren();
    $('#at-grade-wrap').hidden=!result.requires_grade_confirmation;
    if(!result.interfaces?.length && !result.grade_changes?.length && !result.legs?.some(x=>x.preview?.grade_changes?.length))return;
    const esc=escapeHtml;
    const risks=(result.legs||[{preview:result,index:0}]).flatMap(x=>(x.preview?.grade_changes||[]).map(r=>
      `<li>Section ${x.index+1} · #${r.index+1} · ${esc(r.coord.join(', '))} · ${r.meters} m · ≈ ${r.slope}‰</li>`));
    if(risks.length)root.innerHTML=`<details open><summary>Bridge/tunnel transitions · ${risks.length}</summary><ul>${risks.join('')}</ul></details>`;
    if(!result.interfaces?.length)return;
    const box=document.createElement('details');box.open=true;
    const table=`<table><thead><tr><th>Section</th><th>Stations</th><th>Direction</th><th>Platform · endpoint · level · gap · angle</th><th>Check</th></tr></thead><tbody>`;
    box.innerHTML=`<summary>${result.connected?"Platform access verified":"Included in preview · not connected"} · ${result.interfaces.length} track</summary>
      <div style="overflow:auto">${table}${result.interfaces.map(x=>`<tr><td>${x.leg+1}</td><td>${esc(x.station)}</td>
      <td>${x.outbound?"Outbound":"inbound"}</td><td><select data-pin="${x.key}"><option value="">Auto-match</option>${x.options.map(p=>
      `<option value="${p.id}" ${!p.ok?'disabled':''} ${p.id===pins[x.key]?'selected':''}>#${p.number} · ${p.tip} · L${p.level} · ${p.gap} m · ${p.angle}°</option>`).join('')}</select></td>
      <td>${x.selected?`#${x.selected.number} · ${x.selected.gap} m`:"Check the track or leave a gap"}</td></tr>`).join('')}</tbody></table></div>`;
    box.querySelectorAll('select').forEach(s=>s.onchange=()=>{
      pins[s.dataset.pin]=s.value;
      box.querySelector('summary').textContent="Parameters changed; preview again";
      preview=null;revision++;syncApply();$('#at-download').disabled=true;
      $('#at-state').textContent="Parameters changed; preview again";
    });
    root.append(box);
  }
  function renderLegs(result){
    const root=$('#at-leg-results');root.replaceChildren();if(!result.multi_station)return;
    if(result.failed_legs){
      const intro=document.createElement('p');
      intro.textContent="Generating only valid sections leaves a gap at each failed section. Removing a stop reconnects its neighbors and requires a new preview.";
      root.append(intro);
    }
    for(const leg of result.legs){
      const row=document.createElement('div');row.className=`at-leg ${leg.status==='ok'?'':'at-leg-error'}`;
      const arrow=result.track_direction==='reverse'?'←':result.track_count===2?'⇄':'→';
      const title=document.createElement('strong');title.textContent=`${leg.status==='ok'?"✓ Passed":"✕ Failed"} · ${leg.index+1} · ${leg.from_name} ${arrow} ${leg.to_name}`;
      const detail=document.createElement('p');
      detail.textContent=leg.status==='ok'?`${(leg.preview.length_m/1000).toFixed(2)} km · ${leg.preview.nodes} nodes · Snapping distance ${leg.preview.routing.snap_m?.join(' / ')||'—'} m`:leg.error;
      row.append(title,detail);
      if(leg.layer_break){
        const button=document.createElement('button');
        button.textContent="Confirm break and preview joined sections";
        button.onclick=()=>{breaks[leg.index]=leg.layer_break;$('#at-preview').click();};
        row.append(button);
      }
      if(leg.preview?.routing?.layer_break){
        const button=document.createElement('button');
        button.textContent="Undo layer join";
        button.onclick=()=>{delete breaks[leg.index];invalidate();};
        row.append(button);
      }
      for(const change of leg.preview?.routing?.approach_adjustments||[]){
        const note=document.createElement('p');note.className='at-approach';
        const name=change.endpoint===0?leg.from_name:leg.to_name;
        note.textContent=change.reason==='isolated_spur'
          ?name+' · '+"The nearest spur is disconnected. Suggested main track snap distance "+change.old_snap_m+' → '+change.snap_m+" m. The orange cross marks the original point and the yellow diamond marks the new point."
          :change.reason==='parallel'
          ?`${name} · Using a parallel track to avoid a dead end or a reversal. Map snap distance ${change.old_snap_m} → ${change.snap_m} m.`
          :`${name} · Connected track selected to avoid a reversal. Map snap distance ${change.old_snap_m} → ${change.snap_m} m.`;
        if(Number.isFinite(change.blueprint_gap_m))note.textContent+=` Approximate distance from station to blueprint endpoint ${change.blueprint_gap_m} m. Check the connection point in game.`;
        row.append(note);
        locateApproach(row,change);
      }
      for(const issue of leg.isolated_endpoints||[]){
        const note=document.createElement('p');note.className='at-approach';
        const name=issue.endpoint===0?leg.from_name:leg.to_name;
        note.textContent=name+' · '+(issue.service==='spur'?"Spur snap point":"Map snap point")+' '+issue.coord.map(x=>x.toFixed(6)).join(', ')+
          ' · '+issue.snap_m+' m'+(issue.tips.length?" · Red crosses mark nearby track ends.":'');
        row.append(note);locateApproach(row,issue);
      }
      if(leg.status!=='ok'&&leg.conflict?.track_contact){
        const location=document.createElement('small');
        const [lon,lat]=leg.conflict.track_contact.coord;
        location.textContent=`Longitude ${lon.toFixed(6)} · Latitude ${lat.toFixed(6)}`;
        row.append(location);
      }
      if(leg.status==='ok') {root.append(row);continue;}
      const ends=[leg.from_index,leg.to_index];
      const invalid=ends.filter(i=>result.waypoints[i].status==='invalid');
      for(const index of invalid.length?invalid:ends){
        if(result.waypoints[index].status==='invalid'||leg.isolated_endpoints?.some(e=>ends[e.endpoint]===index)){
          const edit=document.createElement('button');edit.type='button';edit.className='text-button';
          edit.setAttribute('data-icon','search');edit.textContent=`Edit stop ${index+1}`;
          edit.addEventListener('click',()=>{
            const input=$(index===0?'#at-from':index===result.waypoints.length-1?'#at-to':'#at-via-'+(index-1));
            input.focus();input.select();
          });
          row.append(edit);
        }
        const button=document.createElement('button');button.type='button';button.className='text-button';
        button.setAttribute('data-icon','cleanup');
        const label=result.waypoints[index].label;
        button.textContent=`Remove stop ${index+1}`+(label===`No. ${index+1} stops`?'':`：${label}`);button.disabled=result.waypoints.length<=2;
        button.addEventListener('click',()=>removeStation(index));row.append(button);
      }
      root.append(row);
    }
  }
  window.autotrackResult = async (result, context) => {
    if(result.operation==='catalog'){
      if(context?.catalogSave!==$('#save-select').value||context?.sourceRevision!==state.saveRevision)return;
      const changed=catalog?.source_sha256!==result.source_sha256;
      catalog={...result,...indexStations(result.stations),save:$('#save-select').value};
      $('#at-existing-speeds').textContent=result.speed_limits?.length
        ? "Existing track limits (node counts) "+result.speed_limits.map(s=>s.kmh+' km/h × '+s.nodes).join(' · ')
        : "No explicit track speed limits found.";
      refreshStationHints();
      const mods=showMaterials(changed);
      $('#at-stations').replaceChildren(...result.stations.map(s=>option(s.name,stationLabel(s))));
      $('#at-route-path').replaceChildren(...(result.routes.length?result.routes.map(r=>option(r.name,r.path)):[option("No route files found",'')]));
      if(!$('#at-map-path').value&&result.maps.length===1)$('#at-map-path').value=result.maps[0];
      $('#at-catalog-state').textContent=`Loaded ${result.stations.length} stops · ${mods} mod track types · ${result.routes.length} local routes · ${result.maps.length} game map files.${result.node_ready?"Routing runtime found.":"Node.js is missing. Extract the complete portable release again, or provide Node.js 22+ for source installations. GeoJSON routes remain available."}`;
      $('#at-state').textContent="Data ready; select a route and preview";updateMode();return;
    }
    if(result.operation==='discover'){
      let current;try{current=JSON.stringify(request());}catch{current=null;}
      if(context?.revision!==revision||context?.signature!==current){invalidate();toast("Parameters changed during discovery; run it again.",true);return;}
      discovery={result,signature:current,rows:[]};
      $('#at-discovery-list').replaceChildren(...result.candidates.map(station=>{
        const row=document.createElement('label');row.className='at-candidate';
        const box=document.createElement('input');box.type='checkbox';box.checked=false;
        const label=document.createElement('span');
        label.textContent=`${stationLabel(station)} · Along route ${(station.along_m/1000).toFixed(2)} km · Distance from route ${station.distance_m} m ${station.ambiguous?" · Several nearby matches; verify the stop order":''}`;
        box.addEventListener('change',syncDiscovery);row.append(box,label);discovery.rows.push({station,box});return row;
      }));
      $('#at-discovery').hidden=false;$('#at-discovery-replace').checked=false;
      $('#at-state').textContent="Intermediate-station search complete · Confirm selections before previewing";syncDiscovery();return;
    }
    if (result.output_save) {
      preview = null; $('#at-apply').disabled = $('#at-download').disabled = true;
      $('#at-partial-accept').checked=false;$('#at-partial-wrap').hidden=true;
      $('#at-state').textContent = result.partial_output?"Partial blueprint generated · Gaps remain; verify in game":"New copy created · Verify in game";
      const skipped=result.partial_output?` Generated ${result.successful_legs} sections; skipped ${result.failed_legs} sections: ${result.skipped_legs.map(l=>`${l.index+1}：${l.from_name} → ${l.to_name}`).join('；')}. Gaps were not connected. Detailed reasons are in the matching manifest.`:'';
      $('#at-output').textContent = layoutLabel(result)+'　'+`Load this file in the game: ${result.output_save}. The original save was not modified.${skipped}`;
      toast(result.partial_output?"Blueprints for passed sections generated. Inspect the disconnected gaps in game.":"Track-laying copy created. Load it paused and inspect it in game first.");
      return;
    }
    if (context?.revision !== revision || context?.signature !== JSON.stringify(request())) {
      invalidate(); toast("Parameters or save selection changed during preview; preview again.",true); return;
    }
    preview = {result, request:request()}; draw(result);renderLegs(result);renderPorts(result);
    $('#at-snap-wrap').hidden=!result.requires_snap_confirmation;$('#at-snap-accept').checked=false;
    $('#at-overlap-wrap').hidden=!result.requires_overlap_confirmation;
    $('#at-overlap-accept').checked=false;
    $('#at-partial-accept').checked=false;
    $('#at-partial-wrap').hidden=!result.requires_partial_confirmation;
    $('#at-apply').textContent=result.requires_partial_confirmation?`Generate only ${result.successful_legs} passed sections in a new test save`:"Generate new test save";
    $('#at-state').textContent = result.can_apply===false?"No eligible sections · Writing blocked":result.requires_partial_confirmation?"Some sections failed · You may confirm generation of passed sections only":"Preview ready · Not written yet";
    $('#at-summary').textContent = result.multi_station?
      `${result.waypoints.length} stops / ${result.legs.length} sections · Passed ${result.successful_legs} / Failed ${result.failed_legs} · Available sections ${(result.length_m/1000).toFixed(2)} km · ${result.nodes} track nodes`:
      `${(result.length_m/1000).toFixed(2)} km · ${result.nodes} track nodes · Bridge ${result.bridge_nodes} / Tunnels ${result.tunnel_nodes||0} nodes · Sections ${result.start_m}–${result.end_m} m · Avoidance records ${result.avoided_intervals}`+(result.routing?.snap_m?` · Endpoint snapping distances ${result.routing.snap_m.join(' / ')} m · Read ${result.routing.tiles} tiles · Base-map types ${result.routing.rail_types.join(' / ')}`:'');
    if(result.can_apply===false&&!result.multi_station)$('#at-summary').textContent=result.warnings[0];
    if(layoutLabel(result))$('#at-summary').textContent=layoutLabel(result)+'　'+$('#at-summary').textContent;
    if(result.can_apply!==false&&Number.isFinite(result.bridge_m)&&Number.isFinite(result.tunnel_m)){
      $('#at-summary').textContent+=` · Elevated approx. ${(result.bridge_m/1000).toFixed(2)} km · Tunnel approx. ${(result.tunnel_m/1000).toFixed(2)} km`;
    }
    const used=new Set((result.multi_station?result.legs.map(x=>x.preview):[result])
      .flatMap(part=>(part?.mod_tracks||[]).map(t=>t.title+' #'+t.variant)));
    if(used.size)$('#at-summary').textContent+=" · Mod tracks "+Array.from(used).join(' / ');
    $('#at-warnings').replaceChildren(...result.warnings.map(message=>{const li=document.createElement('li');li.textContent=message;return li;}));
    const reports=(result.multi_station?result.legs.filter(l=>l.status==='ok').map(l=>l.preview):[result]).map(p=>p.obstacle_avoidance).filter(Boolean);
    if(reports.length)$('#at-summary').textContent+=` · Potential water conflicts ${reports.reduce((s,r)=>s+r.water_segments,0)} sections / road candidates ${reports.reduce((s,r)=>s+r.road_segments,0)} sections · Level changes ${reports.reduce((s,r)=>s+r.changed_nodes,0)} nodes (not an in-game acceptance test)`;
    syncApply(); $('#at-download').disabled = false;
  };
  window.autotrackFailure = message => {
    preview=null; $('#at-apply').disabled=$('#at-download').disabled=true;
    discovery=null;$('#at-discovery').hidden=true;$('#at-use-discovery').disabled=true;
    $('#at-partial-accept').checked=false;$('#at-partial-wrap').hidden=true;
    $('#at-state').textContent="Stopped · Generation incomplete";
    $('#at-output').textContent=message;
    if(!catalog)$('#at-catalog-state').textContent=`Automatic reading not ready: ${message}`;
  };
  function syncDiscovery(){
    if(!discovery)return;
    const count=discovery.rows.filter(r=>r.box.checked).length;
    $('#at-discovery-summary').textContent=`Found ${discovery.rows.length} candidate stations; selected ${count}/38。${discovery.result.warnings.join(' ')}`;
    $('#at-use-discovery').disabled=!!state.taskActive||count===0||count>38||!$('#at-discovery-replace').checked;
  }
  $('#at-discover').addEventListener('click',async()=>{
    try{
      if(state.taskActive)throw new Error("Wait for the background task to finish");
      invalidate();const payload=request(true);
      if(payload.from_name!==undefined||payload.to_name!==undefined)throw new Error("Check the station hints below the start and end fields first");
      if(payload.preset!=='auto'||!payload.from_station||!payload.to_station)throw new Error("Select complete origin and destination stations from the save; coordinates alone are not sufficient");
      const started=await startTask('autotrack',{...payload,operation:'discover'},{revision,signature:JSON.stringify(payload)});
      if(started)$('#at-state').textContent="Finding the route and intermediate stations…";
    }catch(e){toast(e.message,true);}
  });
  $('#at-discovery-replace').addEventListener('change',syncDiscovery);
  $('#at-use-discovery').addEventListener('click',()=>{
    try{
      if(state.taskActive)throw new Error("Wait for the background task to finish");
      if(!discovery||discovery.signature!==JSON.stringify(request()))throw new Error("Parameters changed; find intermediate stations again");
      const chosen=discovery.rows.filter(r=>r.box.checked);
      if(!chosen.length||chosen.length>38||!$('#at-discovery-replace').checked)throw new Error("Select 1–38 candidate stations and confirm replacing intermediate stops");
      viaValues=chosen.map(r=>stationLabel(r.station));discoveredSource=discovery.result.source_sha256;
      invalidate();renderVia();updateMode();toast(`Filled ${viaValues.length} intermediate stops; check the order and preview again.`);
    }catch(e){toast(e.message,true);}
  });
  $('#at-preview').addEventListener('click',async()=>{
    try { invalidate(); const payload=request(true); const started=await startTask('autotrack',payload,{revision,signature:JSON.stringify(payload)}); if(started)$('#at-state').textContent="Checking in background…"; }
    catch(e){toast(e.message,true);}
  });
  $('#at-apply').addEventListener('click',async()=>{
    try {
      if(!preview||!$('#at-accept').checked)throw new Error("Preview and acknowledge the verification notice first");
      if(preview.result.requires_signal_confirmation&&!$('#at-signal-accept').checked)throw new Error("Confirm signal locations, directions and clearances first.");
      if(preview.result.can_apply===false)throw new Error("No eligible sections. Adjust the stops and preview again");
      if(preview.result.requires_snap_confirmation&&!$('#at-snap-accept').checked)throw new Error("Confirm the adjusted endpoints first");
      if(preview.result.requires_overlap_confirmation&&!$('#at-overlap-accept').checked)throw new Error("Confirm long overlapping sections first");
      if(preview.result.requires_partial_confirmation&&!$('#at-partial-accept').checked)throw new Error("Confirm generation of passed sections only; failed sections will remain empty");
      if(JSON.stringify(request())!==JSON.stringify(preview.request)){invalidate();throw new Error("Parameters changed; preview again");}
      // The explicit acknowledgement checkbox above is the confirmation; avoid
      // a second blocking browser dialog in the native desktop webview.
      const started=await startTask('autotrack',{...preview.request,apply:true,allow_signals:$('#at-signal-accept').checked,allow_grade:$('#at-grade-accept').checked,allow_snap:!!preview.result.requires_snap_confirmation&&$('#at-snap-accept').checked,allow_overlap:!!preview.result.requires_overlap_confirmation&&$('#at-overlap-accept').checked,allow_partial:!!preview.result.requires_partial_confirmation&&$('#at-partial-accept').checked,fingerprint:preview.result.fingerprint,output:outputPath('Autotrack')});
      if(started)$('#at-apply').disabled=true;
    }catch(e){toast(e.message,true);}
  });
  $('#at-download').addEventListener('click',()=>{
    if(!preview)return;
    const url=URL.createObjectURL(new Blob([JSON.stringify(preview.result,null,2)],{type:'application/json'}));
    const link=document.createElement('a');link.href=url;link.download='autotrack-preview.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  $('#at-snap-accept').addEventListener('change',syncApply);
  $('#at-overlap-accept').addEventListener('change',syncApply);
  $('#at-accept').addEventListener('change',syncApply);
  $('#at-partial-accept').addEventListener('change',syncApply);
  ['#at-variant','#at-bridge-variant','#at-tunnel-variant','#at-structure','#at-from','#at-to','#at-map-path','#at-route-path','#at-rail-type','#at-start','#at-end','#at-gap','#save-select'].forEach(id=>$(id).addEventListener('change',invalidate));
  $('#at-map-path').addEventListener('input',invalidate);
  $('#at-preset').addEventListener('change',()=>{invalidate();updateMode();});
  window.autotrackWaypoints=points=>{
    if(!Array.isArray(points)||points.length<2||points.length>40||points.some(p=>!Array.isArray(p)||p.length<2||
      !Number.isFinite(p[0])||Math.abs(p[0])>180||!Number.isFinite(p[1])||Math.abs(p[1])>90)){
      toast("Provide 2–40 valid longitude and latitude pairs in order.",true);return false;
    }
    const labels=points.map(([lon,lat])=>lon.toFixed(7)+', '+lat.toFixed(7));
    if(labels.some((s,i)=>i&&s===labels[i-1])){toast("Remove consecutive duplicate points first.",true);return false;}
    if(($('#at-from').value||$('#at-to').value||viaValues.length||preview)&&!confirm("Replace endpoints and waypoints with map pins and reset the distance range?"))return false;
    $('#at-preset').value='auto';$('#at-from').value=labels[0];$('#at-to').value=labels.at(-1);
    $('#at-start').value='0';$('#at-end').value='';
    viaValues=labels.slice(1,-1);discoveredSource=null;imported=null;$('#at-file').value='';
    invalidate();renderVia();updateMode();toast("Points added in order. Preview to route along the base map and check the result.");return true;
  };
  $('#at-file').addEventListener('change',async()=>{
    invalidate(); imported=null;
    const fileRevision=revision;
    try {const file=$('#at-file').files[0];if(!file)return;if(file.size>500000)throw new Error("Route file must be smaller than 500 KB");const data=JSON.parse(await file.text());if(fileRevision!==revision)return;
      const features=data?.type==='FeatureCollection'?data.features:[data];
      if(Array.isArray(features)&&features.every(f=>f?.geometry?.type==='Point')){
        window.autotrackWaypoints(features.map(f=>f.geometry.coordinates));return;
      }
      imported=data;
      const coords=features?.map(f=>f?.properties?.kind==='structure'?null:(f?.geometry||f)).find(g=>g?.type==='LineString')?.coordinates;
      if(Array.isArray(coords)&&coords.every(Array.isArray))updatePoints(coords.map(p=>p.join(', ')).join('\n'));
      toast(`Imported: ${file.name}, Select Preview.`);}catch(e){toast(e.message,true);}
  });
  $('#at-choose-save').addEventListener('click',()=>document.querySelector('[data-view="dashboard"]').click());
  $('#at-refresh').addEventListener('click',readCatalog);
  $('#at-grade-accept').addEventListener('change',syncApply);
  $('#at-signal-accept').addEventListener('change',syncApply);
  $('#at-height').addEventListener('input',invalidate);
  $('#at-connect').addEventListener('change',invalidate);
  $('#at-via-list')?.addEventListener('input',()=>{pins={};breaks={};});
  for(const id of ['#save-select','#at-map-path','#at-from','#at-to','#at-preset','#at-rail-type']){
    $(id).addEventListener('change',()=>{pins={};breaks={};});
  }
  $('#at-obstacles')?.addEventListener('change',invalidate);
  function syncAvoidance(){
    const forced=($('#at-structure').value||'auto')!=='auto';
    $('#at-obstacles').disabled=forced;$('#at-player-obstacles').disabled=forced;
    $('#at-player-radius').disabled=forced||($('#at-player-obstacles').value||'off')==='off';
  }
  $('#at-player-obstacles').addEventListener('change',()=>{invalidate();syncAvoidance();});
  $('#at-player-radius').addEventListener('input',invalidate);
  $('#at-player-radius').addEventListener('change',invalidate);
  $('#at-structure').addEventListener('change',()=>{invalidate();syncAvoidance();});
  syncAvoidance();
  let waiting;
  $('#save-select').addEventListener('change',()=>{
    catalog=null;$('#at-track-search').value='';showMaterials(true);
    $('#at-existing-speeds').textContent='';$('#at-speed-rows').replaceChildren();speedRows.length=0;
    $('#at-add-speed').disabled=false;signalMode.value='off';syncSignals();
    discoveredSource=null;viaValues=[];renderVia();
    for(const id of ['#at-from','#at-to','#at-map-path'])$(id).value='';
    $('#at-stations').replaceChildren();$('#at-route-path').replaceChildren();
    $('#at-catalog-state').textContent="Save changed. Reload the data.";
    if($('#view-autotrack')?.classList?.contains?.('active'))window.openAutotrack();
  });
  window.openAutotrack=async()=>{
    if(waiting)clearTimeout(waiting);
    $('#at-save-name').textContent=$('#save-select').value.split(/[\\/]/).pop()||"Not selected";
    if(!catalog||catalog.save!==$('#save-select').value){
      if(state.taskActive&&!state.readAttempts?.has('autotrack/catalog')){
        $('#at-catalog-state').textContent="Will load after the current task finishes…";
        waiting=setTimeout(()=>{if($('#view-autotrack').classList.contains('active'))window.openAutotrack();},400);return;
      }
      if(window.canAutoRead?.('autotrack/catalog')??true)readCatalog();
    }
    updateMode();
    await tutorialReady;if(!tutorialSeen){lesson=0;showLesson();}
  };
  if(typeof switchView!=='function')document.querySelector('[data-view="autotrack"]').addEventListener('click',window.openAutotrack);
})();
