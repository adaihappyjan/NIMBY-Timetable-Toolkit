/* Read-only export statistics and reversible, preview-first extensions. */
(() => {
  'use strict';
  const esc=escapeHtml;
  const dep=$('[data-ws-panel="departures"]'), ext=$('[data-ws-panel="extendLine"]');
  dep.innerHTML=`<h3>Weekly passenger departures</h3>
    <p>Uses the timetable JSON selected on Overview. Directions follow the next stop. Only assigned passenger runs count. Single-stop depot trips and fragments are excluded.</p>
    <button id="dp-load" data-icon="read">Read timetable export</button>
    <span id="dp-file"></span>
    <div hidden id="dp-controls">
      <div class="ws-fields"><label>Stations<select id="dp-station"></select></label>
      <label>Schedule<select id="dp-schedule"></select></label>
      <label>Direction · next stop<select id="dp-direction"></select></label>
      <label>Time zone<select id="dp-zone"><option value="local">Schedule local time</option><option>UTC</option></select></label>
      <label>Service day start hour<input id="dp-start" type="number" min="0" max="23" value="4"></label></div>
      <button class="primary-button" data-icon="preview" id="dp-go">Count departures</button>
    </div><div id="dp-output"></div>`;
  ext.innerHTML=`<h3>Extend a round trip</h3>
    <p>For standalone mirrored lines repeating by cycle. Only verified templates and built platforms are listed. Platforms use save indices followed by track ID.</p>
    <button id="ex-load" data-icon="read">Read eligible lines</button>
    <div hidden id="ex-controls">
      <div class="ws-fields"><label>Original line<select id="ex-line"></select></label>
      <label>Former terminus · return platform<select id="ex-back"></select></label>
      <label>New intermediate dwell (s)<input type="number" id="ex-dwell" min="1" max="86400" value="120"></label>
      <label>New terminus dwell (s)<input type="number" id="ex-turn" min="1" max="86400" value="600"></label></div>
      <p>Add stations in outbound order. The last station reverses on the same track. Intermediate stations are mirrored on return. The original outbound platform is retained.</p>
      <div id="ex-stops"></div>
      <div class="ws-tools"><button id="ex-add" data-icon="add">Add a stop</button>
      <button id="ex-preview" class="primary-button" data-icon="preview">Preview extension</button></div>
    </div><div id="ex-output"></div>`;
  const fill=(id,items,prior='')=>{
    const el=$(id);
    el.replaceChildren(...items.map(([key,name])=>new Option(name,key)));
    if(items.some(([k])=>k===prior))el.value=prior;
  };
  const table=(titles,rows)=>`<div class="ws-scroll"><table><thead><tr>${titles.map(t=>`<th>${esc(t)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row=>`<tr>${row.map(x=>`<td>${esc(String(x))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const clock=(n,day=false)=>n==null?'—':(day&&n>=86400?'+1 ':'')+
    [(day?Math.floor(n/3600)%24:Math.floor(n/3600)),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':');
  const all=[['',"All"]];
  let mark='',catalog=null,revision=0,dpRev=0;
  function clearDep(){
    dpRev++;mark='';$('#dp-controls').hidden=true;$('#dp-file').textContent='';$('#dp-output').replaceChildren();
  }
  $('#export-select').addEventListener('change',clearDep);
  $('#dp-load').onclick=()=>{
    const file=$('#export-select').value;
    if(!file)return toast("Choose a timetable export first.",true);
    clearDep();
    window.runNetworkTool('departures',{export:file,version:dpRev});
  };
  $('#dp-controls').onchange=e=>{
    dpRev++;$('#dp-output').replaceChildren();
    if(e.target.id==='dp-station')fill('#dp-schedule',all);
    if(['dp-station','dp-schedule'].includes(e.target.id))fill('#dp-direction',all);
    if(e.target.id!=='dp-start')$('#dp-go').click();
  };
  $('#dp-go').onclick=()=>window.runNetworkTool('departures',{
    version:dpRev,export:$('#export-select').value,export_fingerprint:mark,station:$('#dp-station').value,
    schedule:$('#dp-schedule').value,direction:$('#dp-direction').value,utc:$('#dp-zone').value==='UTC',
    day_start:Number($('#dp-start').value)});
  function counts(r,p){
    if(p.version!==dpRev||p.export!==$('#export-select').value)return;
    if(r.stations){
      mark=r.export_fingerprint;
      $('#dp-file').textContent=p.export.split(/[\\/]/).pop();
      $('#dp-controls').hidden=false;
      fill('#dp-station',r.stations.map(([k,v])=>[k,`${v} · ${k}`]));
      fill('#dp-schedule',all);fill('#dp-direction',all);return;
    }
    fill('#dp-schedule',[...all,...Object.entries(r.schedules).map(([k,v])=>[k,`${v.name} (UTC${v.offset>=0?'+':''}${v.offset/3600})`])],p.schedule);
    fill('#dp-direction',[...all,...Object.entries(r.directions).map(([k,v])=>[k,`${v.name} · ${v.count}`])],p.direction);
    const days=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
    $('#dp-output').innerHTML=`<h3>${r.total} departures / 7 days</h3>
      <p>${p.utc?'UTC':r.offsets.map(s=>'UTC'+(s>=0?'+':'')+(s/3600)).join(' / ')} · +1 means next day. Headways belong to the later departure’s hour. The first departure has no headway.</p>
      ${r.excluded.invalid?`<p>Incomplete run fragments excluded · ${r.excluded.invalid}</p>`:''}
      ${table(["Operating days","Shifts","First departure","Last departure"],r.days.map((d,i)=>[days[i],d.count,clock(d.first,true),clock(d.last,true)]))}
      ${r.days.map((d,i)=>d.count?`<details ${i===0?'open':''}><summary>${days[i]} · Hourly headways</summary>
      ${table(["Hour","Shifts","Minimum","Mean","Maximum"],d.hours.map(h=>[clock(h.hour*3600,true),h.count,clock(h.minimum),clock(h.average),clock(h.maximum)]))}</details>`:'').join('')}`;
  }
  const line=()=>catalog.lines.find(l=>l.id===$('#ex-line').value);
  const tracks=(sid,exclude)=>catalog.stations[sid]?.tracks.filter(x=>x.id!==exclude).map(t=>
    [t.id,`#${t.number} · ${t.length} m (${t.id})`])||[];
  const stale=()=>{revision++;$('#ex-output').replaceChildren();};
  const rows=()=>Array.from($('#ex-stops').children);
  function mirror(){
    const stops=rows();
    stops.forEach((row,i)=>{
      const [station,out,back]=row.querySelectorAll('select');
      const options=tracks(station.value);
      const reset=(el,list)=>{const prior=el.value;el.replaceChildren(...list.map(([k,v])=>new Option(v,k)));if(list.some(([k])=>k===prior))el.value=prior;};
      reset(out,options);reset(back,tracks(station.value,out.value));
      back.disabled=i===stops.length-1;
      if(back.disabled)back.replaceChildren(new Option("Reverse on the same track",out.value));
      row.querySelector('strong').textContent=String(i+1);
    });
    stale();
  }
  function add(){
    if(rows().length>=40)return;
    const row=document.createElement('div');row.className='ws-fields';
    row.innerHTML=`<label><span>Added stop <strong></strong></span><select></select></label><label>Outbound track<select></select></label>
      <label>Return track<select></select></label><button data-icon="delete">Remove</button>`;
    const station=row.querySelector('select');
    station.add(new Option("Select station",''));
    Object.entries(catalog.stations).filter(([id])=>!line().stations.includes(id))
      .sort((a,b)=>a[1].name.localeCompare(b[1].name)).forEach(([k,v])=>station.add(new Option(v.name+' · '+k,k)));
    row.querySelector('button').onclick=()=>{row.remove();mirror();};
    row.onchange=mirror;$('#ex-stops').append(row);mirror();
  }
  function reset(){
    catalog=null;stale();$('#ex-controls').hidden=true;$('#ex-stops').replaceChildren();
  }
  window.resetOperations=()=>{reset();clearDep();};
  $('#save-select').addEventListener('change',reset);
  $('#ex-load').onclick=()=>{
    if(!$('#save-select').value)return toast("Select a save first.",true);
    reset();window.runNetworkTool('extendLine',{version:revision});
  };
  $('#ex-add').onclick=add;
  $('#ex-line').onchange=()=>{
    const l=line();
    fill('#ex-back',tracks(l.terminal,l.front));
    $('#ex-stops').replaceChildren();add();
  };
  $('#ex-controls').addEventListener('input',stale);
  $('#ex-preview').onclick=()=>{
    const stops=rows().map(row=>{
      const [station,out,back]=Array.from(row.querySelectorAll('select'),e=>e.value);
      return {station,out,back};
    });
    if(!$('#ex-back').value||!stops.length||stops.some(s=>!s.station||!s.out||!s.back))return toast("Choose outbound and return platforms.",true);
    stale();
    window.runNetworkTool('extendLine',{version:revision,source_fingerprint:catalog.source_fingerprint,
      line:line().id,extension_stops:stops,old_return:$('#ex-back').value,dwell:Number($('#ex-dwell').value),turn:Number($('#ex-turn').value)});
  };
  window.networkResult=(r,p)=>{
    if(r.operation==='departures')return counts(r,p);
    if(p.version!==revision)return;
    const root=$('#ex-output');
    if(r.lines){
      catalog=r;
      if(!r.lines.length){root.textContent="No eligible standalone round trips in this save.";return;}
      $('#ex-controls').hidden=false;
      fill('#ex-line',r.lines.map(l=>[l.id,l.name+' → '+r.stations[l.terminal].name]));
      $('#ex-line').onchange();return;
    }
    if(r.output_save){root.textContent=r.output_save;return;}
    root.innerHTML=`<h3>${esc(r.line)} · ${r.before} → ${r.after} stop records</h3>
      <p>Full cycle ${clock(r.old_cycle)} → ${clock(r.cycle)} · Fleet ${r.fleet} · Estimated weekly departures ${r.old_trips} → ${r.trips}</p>
      <p>Estimated minimum cycle ${clock(r.minimum)} · Margin ${clock(r.cycle-r.minimum)} · Per train per week ${r.loops} cycles · average extra dwell per stop ${r.padding} s</p>
      <p>Last departure ${clock(r.last_departure)} · Return to origin ${clock(r.closing)} · Verified ${r.selectors} stop selectors</p>
      ${r.reversals.length?`<p>Reversal still required at former terminus · ${r.reversals.join(' / ')}</p>`:''}
      <p class="ws-notice">Estimates use distance and line speed. The game may recalculate across a weekly threshold. Check frequency and dwell in the copy.</p>
      ${r.risk?"<strong>Low margin or just one weekly cycle. Check in the game.</strong>":''}
      ${table(["Arrival station","Platform index","Length","Section","Est. travel time","Turnout links"],r.legs.map(x=>[x.name,'#'+x.platform.number,x.platform.length+' m',(x.distance/1000).toFixed(2)+' km',clock(x.seconds),x.switches]))}
      ${r.short.length?`<p>Stop length ${r.train_length} m, longer than these platforms</p><p>${r.short.map(esc).join(' · ')}</p>
        <label><input type="checkbox" id="ex-short">The rear may extend beyond the platform. I will check in the game.</label>`:''}
      <button class="primary-button" id="ex-write" data-icon="save">Generate new test save</button>`;
    $('#ex-write').onclick=()=>{
      if(r.short.length&&!$('#ex-short').checked)return toast("Check the stop lengths first.",true);
      if(p.version===revision)window.runNetworkTool('extendLine',{...p,apply:true,allow_short:!!$('#ex-short')?.checked,preview_hash:r.preview_hash,output:outputPath('Extension')});
    };
  };
})();
