/* Line-centric workspace. All heavy work remains in the background process. */
(() => {
  'use strict';
  const esc = escapeHtml;
  const W = {catalog:null, selected:new Set(), preview:null, revision:0, results:{}, draft:null, undo:[], redo:[], restoring:false};
  const send = (path, value) => api(path, {method:'POST', body:JSON.stringify(value)});
  const clone = value => JSON.parse(JSON.stringify(value));
  const clock = value => {
    if(value == null) return "Unknown";
    const n=Math.floor(value), day=Math.floor(n/86400), sec=((n%86400)+86400)%86400;
    return `${day?`No. ${day+1} days `:''}${String(Math.floor(sec/3600)).padStart(2,'0')}:${String(Math.floor(sec%3600/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}${value%1===.5?'.5':''}`;
  };
  const parseTime = id => {
    const text=$(id).value.trim(); if(!text)return null;
    if(!/^\d{1,2}:\d{2}(:\d{2})?$/.test(text))throw new Error("Enter time as HH:MM or HH:MM:SS");
    const [h,m,s=0]=text.split(':').map(Number); if(h*3600+m*60+s>172800||m>59||s>59)throw new Error("Invalid time range"); return h*3600+m*60+s;
  };
  const table = (headers,rows) => `<div class="ws-scroll"><table><thead><tr>${headers.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(x=>`<td>${esc(x??"Unknown")}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const section=document.createElement('section'); section.id='view-workspace'; section.className='view';
  section.innerHTML=`
    <div class="ws-intro"><div><h2>Select a line, then address its issues</h2><p>Reads saved files without controlling the game. Never overwrites the original save.</p></div><button class="primary-button" id="ws-load" data-icon="read">Read selected save</button></div>
    <p id="ws-source">Select a save in Overview & health, then Read selected save. No game timetable export is needed for this step.</p>
    <div id="ws-status" class="ws-notice" role="status" aria-live="polite">Waiting to load</div>
    <div class="ws-tools"><input id="ws-search" type="search" placeholder="Search line, timetable or train names, or ID…" aria-label="Search operating objects"><label><input type="checkbox" id="ws-templates">Show line templates</label><button id="ws-select-visible" data-icon="select">Select filtered results</button><button id="ws-select-none" data-icon="none">Deselect all</button><span id="ws-count">0 timetables selected</span></div>
    <div id="ws-catalog" class="ws-catalog"><p>Not read yet.</p></div>
    <div class="ws-tabs" role="tablist">${[['batch',"Batch configuration"],['audit',"Connections & depots"],['corridor',"Shared-track coordination"],['demand',"Passengers & demand"],['accounting',"Operating rankings"],['departures',"Station departures"],['extendLine',"Extend line"],['deadlock',"Deadlock check"],['serviceCheck',"Service checks"],['stationOwners',"Station ownership"],['fleetNames',"Fleet naming"],['diagnostic',"Diagnostic assistant"],['tasks',"Tasks and verification"]].map(([id,name],i)=>`<button role="tab" aria-selected="${i===0}" data-ws-tab="${id}">${name}</button>`).join('')}</div>
    <article class="ws-panel" data-ws-panel="batch">
      <h3>Batch presets · Preview before writing</h3><p>Change only specified fields in selected timetables. Blank fields retain their values; depot loops can be limited to one run.</p>
      <div class="ws-fields"><label>Operating days<select id="ws-days"><option value="">Leave unchanged</option><option value="127">Every day</option><option value="31">Monday–Friday</option><option value="15">Monday–Thursday</option><option value="96">Saturday and Sunday</option><option value="custom">Enable manually</option></select></label>
      <label>First passenger-service order time<input id="ws-start" placeholder="05:30"></label><label>Depot-return order time<input id="ws-depot-time" placeholder="00:30"></label><label>Passenger-service offsets per train (s)<input id="ws-interval" type="number" min="0.5" step="0.5" placeholder="Keep original value"></label></div>
      <div id="ws-weekdays" hidden>${["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((d,i)=>`<label><input type="checkbox" data-ws-day="${1<<i}">week ${d}</label>`).join('')}</div>
      <p class="ws-notice">Operating days determine when an order starts, not when an existing infinite loop ends. To stop on weekends, arrange depot return or an ending connection after the final operating day and check the game's weekly graph.</p>
      <details id="ws-depot-list"><summary>Confirm depot lines <span id="ws-depot-count"></span></summary>
        <input type="search" id="ws-depot-filter" placeholder="Search single-stop lines or ID" aria-label="Filter depot candidates">
        <div id="ws-depots" class="ws-depots"></div></details>
      <p class="ws-muted">Per-train offsets are not the final line headway. These options apply to this save and this preview only.</p>
      <details><summary>Peak / off-peak presets (optional)</summary><p>Create one Max passenger order at each boundary, with its own offset group, retaining existing depot-return orders. Supports only timetables with exactly one passenger order. Does not verify that trains can sustain the target headway.</p><label><input id="ws-periods-enabled" type="checkbox">Use time windows instead of the first-departure and per-train offset inputs above</label><div class="ws-fields">${[['05:30','900'],['07:00','420'],['09:30','900'],['15:30','420'],['18:00','900']].map(([t,n],i)=>`<label>No. ${i+1} section starts<input id="ws-period-time-${i}" value="${t}" aria-label="No. ${i+1} section starts"><input id="ws-period-offset-${i}" type="number" min="0.5" step="0.5" value="${n}" aria-label="No. ${i+1} section offsets per train (s)"><small>The second field is the per-train offset in seconds. Leave the start time blank to skip</small></label>`).join('')}</div></details>
      <div class="ws-tools">
        <label><input id="ws-once" type="checkbox">Run selected depot orders once</label>
        <label><input id="ws-stacked" type="checkbox">Sync service days for child orders</label>
        <label><input id="ws-whole" type="checkbox">Adjust shared offsets for the whole timetable</label>
        <label><input id="ws-split" type="checkbox">Move passenger orders to a free group when shared with a depot</label>
        <label><input id="ws-skip" type="checkbox">Skip ineligible lists and show why</label>
      </div>
      <p class="ws-muted">Select all nonempty lists in each timetable. Offsets on single-stop and unknown lines are always preserved.</p>
      <div id="ws-eligible" role="status"></div>
      <div class="ws-tools"><button id="ws-autoselect" data-icon="check">Select eligible only</button><button id="ws-family" data-icon="select">Select remaining lists in timetable</button><button id="ws-preview" data-icon="preview" class="primary-button">Preview selected changes</button><button id="ws-apply" data-icon="write" disabled>Write a new save</button><button id="ws-open-editor" data-icon="orders">Open selected timetable in full editor</button></div><div id="ws-batch-result"></div>
    </article>
    <article class="ws-panel" data-ws-panel="audit" hidden><h3>Weekly connections and depot plan</h3><p>Check the selected export for the full week, including Sunday to Monday. Select single-stop depots and enter their capacities, or leave them unchecked for connections only.</p>
      <div id="ws-capacities" class="ws-fields"></div><div class="ws-tools"><button id="ws-pair" data-icon="search">Find compatible exports</button><button id="ws-audit" data-icon="audit" class="primary-button">Check the full fleet's weekly plan</button></div><div id="ws-pairs"></div>
      <section id="ws-week" hidden><div class="ws-tools"><label>Trains<select id="ws-train"></select></label>
      <button id="ws-load-week" data-icon="history">View seven-day timeline</button></div>
      <div id="ws-week-body"></div></section>
      <div id="ws-audit-result"></div></article>
    <article class="ws-panel" data-ws-panel="corridor" hidden><h3>Shared-track entry coordination</h3><p>Choose two lines and confirm adjacent stops in the same direction. Phase is measured at the shared-track entry. Enter branch running times in seconds.</p>
      <div class="ws-fields"><label>Branch A<select id="ws-line-a"></select></label><label>Branch B<select id="ws-line-b"></select></label><label>Shared entry section<select id="ws-segment"></select></label><label>A Time from origin to entry (s)<input id="ws-travel-a" type="number" value="0" min="0"></label><label>B Time from origin to entry (s)<input id="ws-travel-b" type="number" value="0" min="0"></label></div>
      <div class="ws-fields"><label>Window start<input id="ws-window-start" value="07:00"></label><label>Window end<input id="ws-window-end" value="09:30"></label><label>A Headway (s)<input id="ws-headway-a" type="number" value="420" min="10"></label><label>B Headway (s)<input id="ws-headway-b" type="number" value="840" min="10"></label><label>B Offset (s)<input id="ws-phase-b" type="number" value="210" min="0"></label></div>
      <div class="ws-tools"><button id="ws-add-window" data-icon="add">Add time window</button><button id="ws-clear-windows" data-icon="cleanup">Clear time windows</button><button id="ws-corridor" data-icon="corridor" class="primary-button">Calculate merged departures</button><button id="ws-download-corridor" data-icon="import" disabled>Export sequence CSV</button></div><div id="ws-windows"></div><div id="ws-corridor-result"></div></article>
    <article class="ws-panel" data-ws-panel="demand" hidden>
      <h3>Passengers & demand</h3>
      <p>Load a save to adjust passenger categories, routing preferences and demand curves. Review changes before saving a copy. You can also edit a standalone curve TSV.</p>
      <div class="ws-tools"><button class="secondary-button" id="dc-save" data-icon="read">Read passengers & demand</button><button class="secondary-button" id="dc-load" data-icon="read">Load demand curve TSV</button><input id="dc-file" type="file" accept=".tsv" hidden><span id="dc-name"></span></div>
      <div id="dc-source" class="ws-fields" hidden><label>Demand curves in this save<select id="dc-curve"></select></label></div>
      <div id="dc-controls" hidden>
        <div id="dc-pax" hidden></div>
        <h3>Demand curves</h3>
        <div id="dc-examples" class="ws-tools"><button id="dc-morning" data-icon="up">Preview weekdays 07–09 plus 20%</button><button id="dc-midday" data-icon="down">Preview weekdays 10–16 minus 20%</button><small>Preview origin weights only, capped at 100%. This does not directly set passenger counts.</small></div>
        <div class="ws-fields">
          <label>Adjust<select id="dc-field"><option value="origin">Origin demand</option><option value="destination">Destination attraction</option><option value="distance">Distance weight</option></select></label>
          <label id="dc-days">Days<select id="dc-day"><option value="all">Every day</option><option value="work">Monday–Friday</option><option value="weekend">Weekend</option></select></label>
          <label><span id="dc-from-label"></span><select id="dc-from"></select></label>
          <label><span id="dc-to-label"></span><select id="dc-to"></select></label>
          <label>Adjustment<select id="dc-mode"><option value="scale">Multiply by</option><option value="set">Set a fixed value</option></select></label>
          <label><span id="dc-label"></span><input id="dc-value" type="number" min="0" max="10" step="any" value="1.2"></label>
        </div>
        <p>The end time is exclusive. Commuter share controls how many passengers return. Set the return interval in minutes. Ridership also depends on fares, routes and capacity.</p>
        <div class="ws-tools"><button id="dc-apply" data-icon="add" class="secondary-button">Apply adjustment</button><button id="dc-undo" data-icon="undo">Undo</button><button id="dc-reset" data-icon="restore">Reset curve</button><button id="dc-export" data-icon="export" class="primary-button">Export applied curve as TSV</button></div>
        <p id="dc-state" role="status"></p><div id="dc-chart"></div>
        <details><summary>Compare values</summary><div class="ws-scroll" id="dc-table"></div></details>
        <p id="dc-guide"></p>
        <div class="ws-tools" id="dc-copy" hidden><button id="dc-preview" data-icon="preview">Review save changes</button><button class="primary-button" id="dc-write" data-icon="write" disabled>Write a new copy</button></div>
        <div class="ws-scroll" id="dc-changes" hidden></div>
      </div>
      <p id="dc-status" role="alert"></p>
    </article>
    <article class="ws-panel" data-ws-panel="departures" hidden></article>
    <article class="ws-panel mg" data-ws-panel="stationOwners" hidden></article>
    <article class="ws-panel mg" data-ws-panel="fleetNames" hidden></article>
    <article class="ws-panel mg" data-ws-panel="serviceCheck" hidden></article>
    <article class="ws-panel" data-ws-panel="extendLine" hidden></article>
    <article class="ws-panel" data-ws-panel="deadlock" hidden>
      <div class="dl-toolbar">
        <button id="dl-read" data-icon="read" class="primary-button">Check selected save</button>
        <button id="dl-demo">View four-train example</button>
        <span id="dl-source"></span>
      </div>
      <div id="dl-content"></div>
    </article>
    <article class="ws-panel" data-ws-panel="accounting" hidden><h3>Operating issues ranked</h3><p>View new passengers by company or station. Transfers count as additional boardings. The latest period may be incomplete.</p><p>Uses the game's Accounting TSV export, not timetable JSON. Export statistics from the game's accounting/statistics interface, place the TSV in the save directory and refresh. If unavailable, skip this without affecting other tools. These are historical statistics, not live monitoring.</p>
      <div class="ws-fields"><label>Accounting export<select id="ws-account-file"></select></label><label>Objects<select id="ws-kind"><option value="line">Lines</option><option value="company">Whole company</option><option value="station">Stations</option><option value="train">Trains</option></select></label><label>Cycle<select id="ws-period"><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label><label>Date / timestamp<select id="ws-account-stamp"><option value="">Latest cycle</option></select></label><label>Metrics<select id="ws-metric"><option value="trains_signal_stop_time">Total signal waiting time</option><option value="trains_late_arrival_time">Total arrival delay</option><option value="pax_new">New passengers</option><option value="pax_spawned">Spawned passengers</option><option value="pax_boarded">Boardings</option><option value="pax_reached_transfer">Transfer arrivals</option><option value="pax_reached_destination">Destination arrivals</option><option value="pax_waited_too_long">Passengers exceeding wait limit</option><option value="pax_lost">Lost passengers</option><option value="train_departed_full">Full-capacity departures</option><option value="full_departure_ratio">Share of full-capacity departures</option></select></label></div>
      <button id="ws-account-refresh" data-icon="refresh">Refresh statistics files</button><button id="ws-accounting" data-icon="accounting" class="primary-button">Load and rank</button><div id="ws-accounting-result"></div></article>
    <article class="ws-panel" data-ws-panel="diagnostic" hidden><h3>Read-only diagnostic mod · Preview</h3><p>Does not change dispatching, occupancy checks or train positions. Only trains with the extension enabled in game are sampled: at most once per 60 simulated seconds, or every 5 minutes when stable. Compilation and some runtime states were checked on 1.19.10; verify your own network separately.</p>
      <ol><li>Install places the mod in the current save directory's mods subfolder.</li><li>Enable the private mod in game, then enable the extension on the trains to inspect Toolkit read-only diagnostic.</li><li>Enable script logging manually for this session. Run briefly, disable logging, then paste the text below.</li></ol>
      <div class="ws-tools"><button id="ws-diag-status" data-icon="diagnostic">Check installed files</button><button id="ws-diag-install" data-icon="import">Install read-only diagnostic mod</button></div><p id="ws-diag-state">Installation status not checked. File presence alone cannot determine whether the mod is enabled in game.</p>
      <details><summary>Install generated rule / vehicle packages</summary><p>Generate a package in Script rules or Vehicle workshop, then refresh. Only unmodified packages with toolkit creation records can be installed. Existing mods with the same name are not overwritten.</p><select id="ws-mod-package" aria-label="Generated mod packages"></select><button id="ws-mod-refresh" data-icon="refresh">Refresh generated packages</button><button id="ws-mod-install" data-icon="import">Install selected package</button></details>
      <label>Log contents<textarea id="ws-log" rows="6" placeholder="Paste data containing NIMBY_DIAG| log; maximum 500 KB"></textarea></label><button id="ws-log-parse" data-icon="diagnostic">Analyze log</button><div id="ws-log-result"></div></article>
    <article class="ws-panel" data-ws-panel="tasks" hidden><h3>Task center and verification checklist</h3>
      ${feedbackControls()}
      <p>Save writes are serialized for safety. Compatible-export checks use at most two workers, with lower concurrency for large saves. A write cannot be forcibly cancelled.</p><button id="ws-tasks-refresh" data-icon="refresh">Refresh task history</button><div id="ws-tasks"></div><div id="ws-acceptance"></div></article>`;
  $('main').append(section);
  const filters=$('#ws-search').parentElement;
  const stage=document.createElement('article');stage.id='ws-stage';stage.className='ws-notice';stage.hidden=true;filters.before(stage);
  section.querySelector('.ws-intro').before(section.querySelector('.ws-tabs'));
  Object.assign(W,{accountingRevision:0,corridorRevision:0,auditRevision:0});
  function resetRanking(){W.accountingRevision++;delete W.results.accounting;$('#ws-accounting-result').textContent=$('#ws-account-file').value?"Recalculate for the current filters.":"Export an accounting TSV and refresh the list.";}
  function resetCorridor(){W.corridorRevision++;delete W.results.corridor;$('#ws-download-corridor').disabled=true;$('#ws-corridor-result').replaceChildren();}
  const exportHelp="<p>Requires the matching in-game timetable export JSON.<button data-jump=\"exports\">Show export instructions</button></p>";
  const status = (message,error=false) => {$('#ws-status').textContent=message; $('#ws-status').classList.toggle('error',error);};
  let readinessTimer, checkRevision=0;
  window.queueReadiness=()=>{
    const panel=$('#ready-panel'), save=$('#save-select').value, version=++checkRevision;
    clearTimeout(readinessTimer);
    state.readiness=null;
    panel.hidden=!save;
    if(!save)return;
    panel.textContent="Checking save format, tracks and timetables in read-only mode…";
    readinessTimer=setTimeout(async()=>{
      try{
        const r=await api('/api/readiness',{method:'POST',body:JSON.stringify({save}),timeoutMs:120000});
        if(version!==checkRevision||state.sourceChanged||save!==$('#save-select').value)return;
        state.readiness=r;
        $('#ls-version').textContent=r.game_version.save_release||'—';
        const t=r.timetable, v=r.game_version;
        const ok=v.safe_to_write;
        panel.innerHTML=`<strong>${esc(v.save_release||"Unknown")} · ${ok?"Format allows writing a copy":"Read only"}</strong>
          <div class="ws-tools">
          <button data-go="workspace" ${!t.count?'disabled':''}>Line workspace · ${t.count||0} lists</button>
          <button data-go="autotrack" ${!ok||r.track.error?'disabled':''}>Automatic track laying · ${r.track.count||0} Nodes</button>
          <button data-go="linestyle">${v.save_release==='1.19.10'?"Game tags":"Change line icons"}</button>
          <button data-go="refresh">Check again</button></div>
          <p>Icons · ${r.icons?`${r.icons.paired} / ${r.icons.count} paired`:esc(r.icon_check?.error || "Unconfirmed")}　Tag library · ${r.tags?`${r.tags.count} items · ${r.tags.writable?"Can add":"Read-only"}`:"Unconfirmed"}</p>
          <p>Timetable · ${t.error?"Unavailable":ok&&!t.issues.length?"Changes can be previewed":"Check individually"}　Tracks · ${r.track.error?"Unavailable":ok?"Blueprint preview available":"Read-only"}　Selected objects are checked again before writing.</p>
          <small>${t.error?esc(t.error):`Stacking ${t.stacked} · Shared ${t.shared} · Issue ${t.issues.length} ${esc(t.issues.slice(0,8).join(' / '))}`}
            ${r.track.error?esc(r.track.error):` · Blueprint nodes ${r.track.planned}${r.track.mod_types?` · ${r.track.mod_types} mod track types`:''}${r.track.free_slots?` · Preserved empty track slots ${r.track.free_slots}`:''}`}</small>
          <p>${esc(v.note)}</p>`;
      }catch(e){if(version===checkRevision)panel.textContent=e.message;}
    },450);
  };
  $('#ready-panel').onclick=e=>{
    const view=e.target.closest('[data-go]')?.dataset.go;if(!view)return;
    if(view==='refresh')return window.queueReadiness();
    document.querySelector(`[data-view="${view}"]`)?.click();
  };
  $('#save-select').addEventListener('change',window.queueReadiness);
  if(state.bootstrapReady)window.queueReadiness();
  function run(operation,payload={}) {
    if(state.taskActive) {toast("A task is running; wait for it to finish.",true);return;}
    status("Processing in background; you can continue browsing…");
    const save = $('#save-select').value;
    return startTask('workspace',{operation,save,...payload},{revision:W.revision,save,payload:clone(payload),accountingRevision:W.accountingRevision,corridorRevision:W.corridorRevision,auditRevision:W.auditRevision});
  }
  function requireCatalog(){if(!W.catalog||W.catalog.save!==$('#save-select').value)throw new Error("The save changed or has not been loaded. Read the selected save first.");}
  const guard = fn => async () => {try{await fn();}catch(e){status(e.message,true);toast(e.message,true);}};
  function orderRows(group){
    return group.entries.flatMap((entry,i)=>[{entry,location:String(i+1)},...(entry.stacked_entries||[]).map((child,j)=>({entry:child,location:`${i+1} ↳ ${j+1}`}))]);
  }
  const describeOrder=({entry:e,location})=>`${location} · ${clock(e.time_seconds)} ${e.line_name||e.line_id}`;
  function filtered(){const term=$('#ws-search').value.trim().toLowerCase();return (W.catalog?.groups||[]).filter(g=>($('#ws-templates').checked||g.kind==='timetable')&&JSON.stringify([g.schedule_name,g.group_name,opruleKey(g),orderRows(g).map(({entry:e})=>[e.line_name,e.line_id,e.order_id]),g.trains]).toLowerCase().includes(term));}
  function renderCatalog(){
    eligibility();
    $('#ws-count').textContent=`Selected ${W.selected.size} / 100 order lists`;
    $('#ws-catalog').innerHTML=filtered().map(g=>`<label class="ws-card"><input type="checkbox" data-ws-group="${esc(opruleKey(g))}" ${W.selected.has(opruleKey(g))?'checked':''} ${g.kind==='template'||!g.editable?'disabled':''}><div><strong>${esc(g.schedule_name+(g.order_list_count>1?' · '+g.group_name+' #'+g.order_list_id_raw:''))}</strong><small>${g.kind==='template'?"Line templates":!g.editable?esc(g.readonly_reason||"Empty list (read only)"):g.order_list_count>1?"Timetable · Shared fleet":"Independent operating timetable"} · ${g.trains.length} Trains · ${orderRows(g).length} orders</small><span>${esc(orderRows(g).map(describeOrder).join(' → '))}</span><details><summary>Trains & objects ID</summary>${esc(g.schedule_id)}<p>${esc(g.trains.map(t=>t.name).join('、')||"No trains assigned")}</p></details></div></label>`).join('')||"<p>No matches. Try part of a line name or enable line templates.</p>";
  }
  let projectTimer;
  function saveProject(){clearTimeout(projectTimer); const key=W.catalog?.save;if(!key)return;projectTimer=setTimeout(()=>{
    if(W.catalog?.save!==key)return;
    const fields={};$$('#view-workspace input[id],#view-workspace select[id]').forEach(e=>{if(e.closest('[data-ws-panel="batch"],[data-ws-panel="corridor"]')||e=== $('#ws-search')||e=== $('#ws-templates'))fields[e.id]=e.type==='checkbox'?e.checked:e.value;});
    send('/api/workspace/state',{key:`workspace:${key}`,patch:{fields,selected:[...W.selected],windows:W.windows||[],depots:depotValues(),weekdays:$$('[data-ws-day]:checked').map(e=>e.dataset.wsDay)}}).catch(e=>status(`Could not save draft: ${e.message}`,true));
  },400);}
  async function restoreProject(){const source=W.catalog,key=source.save;const {value}=await send('/api/workspace/state',{key:`workspace:${key}`});if(source!==W.catalog)return;
    W.selected=new Set((value.selected||[]).slice(0,100).filter(id=>W.catalog.groups.some(g=>opruleKey(g)===id&&g.editable&&g.kind==='timetable')));W.windows=value.windows||[];
    for(const [id,val] of Object.entries(value.fields||{})){const e=document.getElementById(id);if(['ws-once','ws-whole','ws-split','ws-stacked','ws-skip'].includes(id))continue;if(e&&(e.closest('[data-ws-panel="batch"],[data-ws-panel="corridor"]')||e=== $('#ws-search')||e=== $('#ws-templates'))){if(e.type==='checkbox')e.checked=!!val;else e.value=val;}}
    for(const [id,cap] of Object.entries(value.depots||{})){const check=$$('[data-ws-depot]').find(e=>e.dataset.wsDepot===id);if(check)check.checked=true;const field=$$('[data-ws-capacity]').find(e=>e.dataset.wsCapacity===id);if(field)field.value=cap;}
    $$('[data-ws-day]').forEach(e=>e.checked=(value.weekdays||[]).includes(e.dataset.wsDay));
    showCapacities();updateSegments();renderWindows();renderCatalog();$('#ws-weekdays').hidden=$('#ws-days').value!=='custom';if(value.last_output)acceptance(value.last_output);
  }
  window.discardServicePlan=()=>{W.pending=null;stage.hidden=true;stage.replaceChildren();};
  function offerPlan(){
    const p=W.pending;
    if(!p||p!==TTD.plan||!W.catalog)return;
    const catalog=W.catalog;
    if(catalog.fingerprint!==state.lineTimetable?.fingerprint){
      window.discardServicePlan();return status("Save changed. Read the lines and calculate again.",true);
    }
    const owners=new Set(catalog.groups.filter(g=>g.kind==='template'&&g.schedule_id===p.template).map(g=>g.owner_line_id).filter(Boolean));
    const line=[...owners][0];
    const stops=new Map(catalog.lines.map(l=>[l.id,l.stop_count]));
    const matches=catalog.groups.filter(g=>owners.size===1&&g.kind==='timetable'&&g.editable&&g.order_list_count<=1&&
      g.entries.filter(e=>e.line_id===line).length===1&&stops.get(line)>1&&
      g.entries.some(e=>stops.get(e.line_id)===1)&&
      g.entries.every(e=>!e.stacked_entries?.length&&(e.line_id===line||stops.get(e.line_id)===1)));
    const periods=[];
    for(const d of p.deps){
      const interval=d.peak?p.peakH:p.offH;
      if(interval!==periods.at(-1)?.interval)periods.push({start:d.t,interval});
    }
    let reason='';
    if(!matches.length)reason="No corresponding independent schedule. One service order, an existing single-stop depot candidate and no stacked orders are required. Use the order editor for manual setup.";
    else if(periods.length>5||periods.some(v=>v.start>172800||!Number.isInteger(v.start)||!Number.isInteger(v.interval*2)))reason="Use up to five bands. Start times must be whole seconds within 48 hours and offsets must be multiples of half a second. Adjust the calculation.";
    stage.hidden=$('[data-ws-panel="batch"]').hidden;
    stage.innerHTML='<strong>'+esc(p.line)+' · '+periods.length+" bands · estimated vehicles "+p.fleet+'</strong>'+
      (reason?'<p>'+esc(reason)+"</p><button data-jump=\"orders\">Edit operating orders</button>":
      "<p>Each band begins at its first calculated departure and uses the target interval as a vehicle offset. Operating days, depot times and vehicles are unchanged. Last departure, dwell and return trips are excluded. Check actual intervals in the game.</p>"+
      "<select id=\"ws-stage-target\"><option value=\"\">Select matching schedule</option>"+matches.map((g,i)=>`<option value="${i}">${esc(g.schedule_name)} · ${g.trains.length} vehicles · short by ${Math.max(0,p.fleet-g.trains.length)} trains</option>`).join('')+"</select> <button id=\"ws-stage-use\" data-icon=\"check\">Fill preset for review</button>")+
      " <button id=\"ws-stage-cancel\" data-icon=\"close\">Cancel transfer</button>";
    $('#ws-stage-cancel').onclick=window.discardServicePlan;
    if(reason)return;
    $('#ws-stage-use').onclick=guard(()=>{
      requireCatalog();
      if(W.catalog!==catalog||W.pending!==TTD.plan||TTD.plan!==p)throw Error("Read again and recalculate.");
      const g=matches[$('#ws-stage-target').value];
      if(!g)throw Error("Choose a target schedule.");
      if(!confirm("Replace the current batch draft? You will still need to confirm the depot and preview."))return;
      W.selected=new Set([opruleKey(g)]);
      for(const id of ['days','start','interval','depot-time','search'])$('#ws-'+id).value='';
      for(const id of ['once','whole','split','stacked','skip'])$('#ws-'+id).checked=false;
      $('#ws-weekdays').hidden=true;
      $('#ws-periods-enabled').checked=true;$('#ws-periods-enabled').closest('details').open=true;
      for(let i=0;i<5;i++){
        const item=periods[i];$('#ws-period-time-'+i).value=item?opruleFormatTime(item.start):'';
        $('#ws-period-offset-'+i).value=item?.interval||'';
      }
      const candidates=g.entries.filter(e=>stops.get(e.line_id)===1);
      $$('[data-ws-depot]').forEach(e=>e.checked=false);
      $('#ws-depot-filter').value=candidates.length===1?candidates[0].line_id:'';
      $('#ws-depot-list').open=true;
      resetWeek();invalidate();showCapacities();renderCatalog();saveProject();
      window.discardServicePlan();
      status("Transferred "+g.schedule_name+" · Confirm the depot candidate "+candidates.map(e=>e.line_name||e.line_id).join('、')+", then preview the changes.");
      $('#ws-depot-list').scrollIntoView({block:'center'});
    });
  }
  $('#ttd-transfer').onclick=()=>{
    if(!TTD.plan||state.taskActive)return toast("Recalculate after the current task finishes.",true);
    W.pending=TTD.plan;switchView('workspace','batch');
    if(W.catalog)offerPlan();
    window.scrollTo(0,0);
  };
  function depotValues(){
    const fields=new Map($$('[data-ws-capacity]').map(f=>[f.dataset.wsCapacity,Number(f.value||0)]));
    return Object.fromEntries($$('[data-ws-depot]:checked').map(e=>[e.dataset.wsDepot,fields.get(e.dataset.wsDepot)||0]));
  }
  function filterDepots(){
    const search=$('#ws-depot-filter').value.trim().toLowerCase();
    for(const el of $$('[data-ws-depot]')){
      el.parentNode.hidden=!`${el.parentNode.textContent} ${el.dataset.wsDepot}`.toLowerCase().includes(search);
    }
  }
  function showCapacities(){
    const selected=new Set(Object.keys(depotValues()));
    for(const field of $$('[data-ws-capacity]'))field.parentNode.hidden=!selected.has(field.dataset.wsCapacity);
    for(const check of $$('[data-confirm-depot]'))check.checked=selected.has(check.dataset.confirmDepot);
    $('#ws-capacities').hidden=!$$('[data-ws-depot]').length;
    $('#ws-depot-count').textContent=`(${selected.size} / ${$$('[data-ws-depot]').length})`;
    filterDepots();
  }
  function batchRequest(){
    requireCatalog();
    const day=$('#ws-days').value;
    const periods=$('#ws-periods-enabled').checked?[0,1,2,3,4]
      .filter(i=>$(`#ws-period-time-${i}`).value.trim())
      .map(i=>({start:parseTime(`#ws-period-time-${i}`),interval:+$(`#ws-period-offset-${i}`).value})):null;
    if(periods){
      if(!periods.length)throw new Error("Enter a start time for at least one period");
      if(periods.some((p,i)=>i&&p.start<=periods[i-1].start))throw new Error("Time-window boundaries must increase without duplicates (use next-day times as 24:00–48:00)");
    }
    const interval=periods||!$('#ws-interval').value?null:+$('#ws-interval').value;
    if([interval,...(periods||[]).map(p=>p.interval)].some(v=>v!=null&&!(v>=.5&&v<=86400&&Number.isInteger(v*2))))
      throw new Error("Use a per-train offset of 0.5–86400 seconds in steps of 0.5 seconds");
    return {fingerprint:W.catalog.fingerprint,selected:[...W.selected],skip_ineligible:$('#ws-skip').checked,preset:{
      depot_once:$('#ws-once').checked,include_stacked:$('#ws-stacked').checked,
      whole_schedule:$('#ws-whole').checked,split_offsets:$('#ws-split').checked,
      days_mask:day==='custom'?$$('[data-ws-day]:checked').reduce((n,e)=>n+Number(e.dataset.wsDay),0):day?+day:null,
      service_start:periods?null:parseTime('#ws-start'),depot_time:parseTime('#ws-depot-time'),
      interval,depot_ids:Object.keys(depotValues()),periods}};
  }
  function eligibility(){
    const box=$('#ws-eligible');
    if(!W.catalog){box.textContent='';return [];}
    try{
      const opt=batchRequest().preset, depots=new Set(opt.depot_ids);
      const stops=new Map(W.catalog.lines.map(l=>[l.id,l.stop_count]));
      const families=new Map(), reasons=new Map();
      const eligible=W.catalog.groups.filter(g=>g.editable&&g.kind==='timetable');
      for(const g of eligible){
        if(!families.has(g.schedule_id))families.set(g.schedule_id,[]);
        families.get(g.schedule_id).push(g);
      }
      const service=e=>!depots.has(e.line_id)&&stops.get(e.line_id)>1;
      const allowed=[];
      for(const family of families.values()){
        const rows=family.flatMap(g=>orderRows(g).map(r=>r.entry));
        const used=new Set(rows.map(e=>e.offset_group_index));
        const protectedGroups=new Set(rows.filter(e=>!service(e)).map(e=>e.offset_group_index));
        const conflicts=new Set(rows.filter(e=>service(e)&&protectedGroups.has(e.offset_group_index)).map(e=>e.offset_group_index));
        const familyReasons=new Map();
        for(const g of family){
          const entries=orderRows(g).map(r=>r.entry);
          const n=entries.filter(service).length, d=entries.filter(e=>depots.has(e.line_id)).length;
          const stacked=entries.length>g.entries.length;
          let reason='';
          if(opt.periods&&(g.order_list_count>1||stacked||n!==1||!d||opt.periods.length>10-protectedGroups.size||entries.length+opt.periods.length-1>128))reason="Not eligible for time bands";
          else if(opt.days_mask===0)reason="Select at least one operating day";
          else if(opt.days_mask&&stacked&&!opt.include_stacked)reason="Child orders not confirmed";
          else if(!opt.periods&&opt.service_start!=null&&n!==1)reason="Multiple passenger orders";
          else if(opt.depot_time!=null&&d!==1)reason="Multiple depot orders";
          else if(!opt.periods&&opt.interval!=null){
            if(!n)reason="No recognizable passenger orders";
            else if(g.order_list_count>1&&!opt.whole_schedule)reason="Whole timetable not confirmed";
            else if(conflicts.size&&!opt.split_offsets)reason="Shared passenger and depot group";
            else if(conflicts.size>10-used.size)reason="Not enough free offset groups";
          }else if(!opt.periods&&!(d&&opt.depot_once)&&!opt.days_mask&&opt.service_start==null&&opt.depot_time==null)reason="No changes specified";
          if(reason)familyReasons.set(g,reason);
        }
        for(const g of family){
          const reason=familyReasons.get(g)||(opt.interval!=null&&familyReasons.size?"Another list in this timetable is restricted":'');
          if(reason)reasons.set(g,reason);else allowed.push(g);
        }
      }
      const visible=new Set(filtered()), list=allowed.filter(g=>visible.has(g));
      const blocked=[...reasons].filter(([g])=>visible.has(g)||W.selected.has(opruleKey(g)));
      const incomplete=opt.interval!=null&&[...families.values()].filter(f=>f.some(g=>W.selected.has(opruleKey(g)))&&f.some(g=>!W.selected.has(opruleKey(g)))).length;
      box.innerHTML=`<details><summary>Selected ${W.selected.size} / 100 · Eligible in filter ${list.length} · Restricted ${blocked.length}${incomplete?` · Additional lists needed ${incomplete} timetables`:''}</summary>${blocked.length?table(["List","Reason"],blocked.map(([g,r])=>[opruleLabel(g),r])):''}</details>`;
      return list;
    }catch(e){box.textContent=e.message;return [];}
  }
  function selectGroups(groups,replace=false){
    const next=new Set(replace?[]:W.selected);
    let overflow=0;
    for(const g of groups){
      if(!g.editable||g.kind!=='timetable'||next.has(opruleKey(g)))continue;
      if(next.size>=100){overflow++;continue;}
      next.add(opruleKey(g));
    }
    W.selected=next;
    invalidate();renderCatalog();saveProject();
    if(overflow)status(`Batch limit is 100 items. Remaining ${overflow} unselected. Process in batches`,true);
  }
  $('#ws-family').onclick=guard(()=>{
    requireCatalog();
    const ids=new Set(W.catalog.groups.filter(g=>W.selected.has(opruleKey(g))).map(g=>g.schedule_id));
    selectGroups(W.catalog.groups.filter(g=>ids.has(g.schedule_id)));
  });
  $('#ws-autoselect').onclick=guard(()=>{
    requireCatalog();
    const list=eligibility(), opt=batchRequest().preset;
    if(opt.interval==null||opt.periods)return selectGroups(list,true);
    const ids=new Set(list.map(g=>g.schedule_id)), selected=[];
    for(const id of ids){
      const family=W.catalog.groups.filter(g=>g.schedule_id===id&&g.kind==='timetable'&&g.editable);
      if(selected.length+family.length<=100)selected.push(...family);
    }
    if(selected.some(g=>!list.includes(g))&&!confirm("Shared offsets require lists outside the filter. Select them too?"))return;
    selectGroups(selected,true);
    if(selected.length<list.length)status("Only complete timetables that fit are selected. Process the rest in batches",true);
  });
  function invalidate(){W.revision++;W.preview=null;W.batchPayload=null;$('#ws-apply').disabled=true;}
  function previewIsCurrent(context) {
    return !!context && context.revision===W.revision && context.save===$('#save-select').value;
  }
  section.addEventListener('change',e=>{
    if(e.target.id==='ws-depot-filter'||e.target.id.startsWith('dc-'))return;
    if(e.target.matches('[data-confirm-depot]')){
      $$('[data-ws-depot]').find(d=>d.dataset.wsDepot===e.target.dataset.confirmDepot).checked=e.target.checked;
      resetWeek();showCapacities();
    }
    if(e.target.matches('[data-ws-depot]')){resetWeek();showCapacities();}
    if(e.target.matches('[data-ws-capacity]'))resetWeek();
    if(e.target.matches('[data-ws-group]')){
      if(e.target.checked&&W.selected.size>=100){e.target.checked=false;return status("Select up to 100 items per batch",true);}
      e.target.checked?W.selected.add(e.target.dataset.wsGroup):W.selected.delete(e.target.dataset.wsGroup);
      $('#ws-count').textContent=`Selected ${W.selected.size} / 100 order lists`;
    }
    eligibility();invalidate();saveProject();
  });
  section.addEventListener('input',e=>{if(e.target.id.startsWith('dc-'))return;
    if(e.target.closest('[data-ws-panel="corridor"]'))resetCorridor();
    if(e.target.matches('[data-ws-capacity]'))resetWeek();
    if(e.target.id==='ws-depot-filter')return filterDepots();if(e.target.id==='ws-search')renderCatalog();else if(e.target.closest('[data-ws-panel="batch"]'))eligibility(); if(e.target.id!=='ws-log'){invalidate();saveProject();}});
  $('#ws-load').onclick=()=>run('catalog');$('#ws-templates').onchange=renderCatalog;
  $('#ws-select-visible').onclick=()=>selectGroups(filtered());
  $('#ws-select-none').onclick=()=>{W.selected.clear();invalidate();renderCatalog();saveProject();};
  $('#ws-days').onchange=()=>{$('#ws-weekdays').hidden=$('#ws-days').value!=='custom';};
  window.openWorkspaceTool=(tab='batch')=>{
    window.ToolkitIcons?.mark('workspace',tab);
    $$('[data-ws-panel]').forEach(p=>p.hidden=p.dataset.wsPanel!==tab);
    $$('[data-ws-tab]').forEach(t=>t.setAttribute('aria-selected',t.dataset.wsTab===tab));
    filters.hidden=$('#ws-catalog').hidden=tab!=='batch';stage.hidden=tab!=='batch'||!W.pending;
    const needs=['batch','audit','corridor'].includes(tab);
    $('#ws-source').hidden=$('#ws-load').hidden=!needs;
    $('.ws-intro h2').textContent=$$('[data-ws-tab]').find(b=>b.dataset.wsTab===tab).textContent;
    if(['tasks','accounting','diagnostic'].includes(tab))files();
    if(tab==='deadlock')window.deadlockOpen?.();
    if(tab==='serviceCheck')window.serviceOpen?.();
    if(needs&&!W.catalog&&window.canAutoRead('workspace/catalog'))$('#ws-load').click();
    if(tab==='demand'&&$('#dc-controls').hidden&&window.canAutoRead('workspace/demand'))$('#dc-save').click();
    if(tab==='audit'&&!$('#export-select').value)$('#ws-pairs').innerHTML=exportHelp;
  };
  $$('[data-ws-tab]').forEach(b=>b.onclick=()=>window.openWorkspaceTool(b.dataset.wsTab));
  $('#ws-preview').onclick=guard(()=>{if(state.taskActive){toast("A task is running; wait for it to finish.",true);return;}const payload=batchRequest();invalidate();run('batch',payload);});
  $('#ws-apply').onclick=guard(()=>{if(!W.preview||!previewIsCurrent(W.previewContext)||JSON.stringify(batchRequest())!==JSON.stringify(W.batchPayload)){invalidate();throw new Error("Parameters or save changed; preview again.");}if(confirm(`Will modify ${W.preview.changes.length} order lists and create a new save. Continue?`))run('batch',{...W.batchPayload,apply:true,preview_hash:W.preview.preview_hash,output:outputPath('Workspace')});});
  $('#ws-open-editor').onclick=guard(()=>{requireCatalog();if(W.selected.size!==1)throw new Error("Select exactly one timetable to open the editor.");renderOperatingRules({save:W.catalog.save,groups:W.catalog.groups,lines:W.catalog.lines,fingerprint:W.catalog.fingerprint});const id=[...W.selected][0];$('#oprule-schedule').value=id;opruleLoadGroup(W.catalog.groups.find(g=>opruleKey(g)===id));switchView('timetable');$('#oprule-editor').scrollIntoView({behavior:'smooth'});});
  $('#ws-pair').onclick=()=>run('pair');
  $('#ws-audit').onclick=guard(()=>{
    requireCatalog();
    if(!$('#export-select').value){$('#ws-pairs').innerHTML=exportHelp;throw Error("Find a matching export or export a timetable from the game JSON.");}
    const depots=depotValues();
    if(Object.values(depots).some(n=>!Number.isInteger(n)||n<1||n>10000))throw Error("Depot capacity must be 1–10000");
    run('audit',{export:$('#export-select').value,depots,summarize_issues:true});
  });
  function resetWeek(){
    W.auditRevision++;
    $('#ws-week').hidden=true;
    $('#ws-week-body').replaceChildren();$('#ws-audit-result').replaceChildren();W.auditSource=null;
  }
  $('#export-select').addEventListener('change',resetWeek);
  window.invalidateExportAudit=resetWeek;
  $('#save-select').addEventListener('change',resetWeek);
  $('#ws-train').onchange=()=>$('#ws-week-body').replaceChildren();
  $('#ws-load-week').onclick=guard(()=>{
    const source=W.auditSource;
    if(!source||source.export!==$('#export-select').value)throw new Error("File changed; check again");
    run('timeline',{...source,train:$('#ws-train').value});
  });
  function renderWeek(r){
    if(!W.auditSource||r.train!==$('#ws-train').value)return;
    const labels={service:"Operations",depot:"To depot",turn:"Same station / possible turnback",idle:"Idle at depot",unknown:"Different stations or unknown",overlap:"Overlap"};
    const bars=Array.from({length:7},()=>[]),rows=[];
    for(const event of r.events){
      const {start,end,kind,name}=event, title=`${labels[kind]} · ${name} · ${clock(start)} – ${clock(end)}`;
      rows.push([labels[kind],name,clock(start),clock(end)]);
      for(let pos=start;pos<Math.min(end,start+604800);){
        const day=Math.floor(pos/86400), stop=Math.min(end,(day+1)*86400);
        bars[(day%7+7)%7].push(`<span class="run-${kind}" title="${esc(title)}" style="left:${(pos-day*86400)/864}%;width:${(stop-pos)/864}%"></span>`);
        pos=stop;
      }
    }
    $('#ws-week-body').innerHTML=`<p>Based on exported plans. Gaps at one station may include waiting or turning back. Depot idle time is inferred from confirmed depots.</p>
      <div class="run-key">${Object.entries(labels).map(([k,label])=>`<span><i class="run-${k}"></i>${label}</span>`).join('')}</div>
      <div class="run-axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
      ${bars.map((b,i)=>`<div class="run-day"><b>${OPR_DAYS[i][0]}</b><div>${b.join('')}</div></div>`).join('')}
      <details><summary>Segment details · ${rows.length}</summary>${table(["Status","Lines","Start","End"],rows)}</details>`;
    $('#ws-week').scrollIntoView({block:'center'});
  }
  function updateSegments(){
    const a=W.catalog?.lines.find(l=>l.id===$('#ws-line-a').value),b=W.catalog?.lines.find(l=>l.id===$('#ws-line-b').value);const saved=$('#ws-segment').value;
    const edges=l=>(l?.selectors||[]).filter(s=>s.station_id).sort((a,b)=>a.route_index-b.route_index).flatMap((s,i,arr)=>i<arr.length-1?[{ids:[s.station_id,arr[i+1].station_id],name:`${s.station_name} → ${arr[i+1].station_name}`}]:[]);
    const ae=edges(a),be=edges(b),unique=(list,key)=>list.filter(e=>e.ids.join('|')===key).length===1;
    const bs=new Set(be.map(e=>e.ids.join('|')));const options=ae.filter(e=>bs.has(e.ids.join('|'))&&unique(ae,e.ids.join('|'))&&unique(be,e.ids.join('|')));
    $('#ws-segment').innerHTML=options.map(e=>`<option value="${esc(e.ids.join('|'))}">${esc(e.name)}</option>`).join('')||"<option value=\"\">No same-direction shared section found</option>";
    if(options.some(e=>e.ids.join('|')===saved))$('#ws-segment').value=saved;
  }
  ['#ws-line-a','#ws-line-b'].forEach(id=>$(id).onchange=()=>{W.windows=[];updateSegments();renderWindows();});
  function newWindow(){const a=$('#ws-line-a').value,b=$('#ws-line-b').value;if(a===b)throw new Error("Select two different lines.");return {start:parseTime('#ws-window-start'),end:parseTime('#ws-window-end'),intervals:{[a]:+$('#ws-headway-a').value,[b]:+$('#ws-headway-b').value},phases:{[a]:0,[b]:+$('#ws-phase-b').value}};}
  function renderWindows(){resetCorridor();$('#ws-windows').innerHTML=table(["Time window added","Headways for both lines / s"],(W.windows||[]).map(w=>[`${clock(w.start)} – ${clock(w.end)}`,Object.values(w.intervals).join(' / ')]));}
  $('#ws-add-window').onclick=guard(()=>{(W.windows ||= []).push(newWindow());renderWindows();saveProject();});
  $('#ws-clear-windows').onclick=()=>{W.windows=[];renderWindows();saveProject();};
  $('#ws-corridor').onclick=guard(()=>{requireCatalog();const stations=$('#ws-segment').value.split('|');if(stations.length!==2)throw new Error("Select a same-direction shared entry section.");run('corridor',{branches:[{id:$('#ws-line-a').value,stations,entry_travel:+$('#ws-travel-a').value},{id:$('#ws-line-b').value,stations,entry_travel:+$('#ws-travel-b').value}],windows:W.windows?.length?W.windows:[newWindow()]});});
  function download(name,text,type='text/plain'){const url=URL.createObjectURL(new Blob(['\ufeff',text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  $('#ws-download-corridor').onclick=()=>download("Shared-track departure sequence.csv","Lines ID,Shared-track entry time (s),Departure time (s),Gap from previous departure (s)\r\n"+(W.results.corridor?.events||[]).map(e=>[e.line,e.entry_time,e.origin_departure,e.gap].join(',')).join('\r\n'),'text/csv');
  $('#ws-accounting').onclick=()=>!$('#ws-account-file').value?resetRanking():run('accounting',{accounting:$('#ws-account-file').value,kind:$('#ws-kind').value,period:$('#ws-period').value,metric:$('#ws-metric').value,timestamp:$('#ws-account-stamp').value||null});
  ['#ws-account-file','#ws-kind','#ws-period'].forEach(id=>$(id).onchange=()=>$('#ws-account-stamp').innerHTML="<option value=\"\">Latest cycle</option>");
  for(const id of ['ws-account-file','ws-kind','ws-period','ws-account-stamp','ws-metric'])document.getElementById(id).addEventListener('change',resetRanking);
  let filesRevision=0;
  async function files(){
    const revision=++filesRevision;
    const picker=$('#ws-mod-package');
    if(state.requestedMod)picker.value='';
    try{const res=await api('/api/workspace/files');
    if(revision!==filesRevision)return;
    const v=$('#ws-account-file').value;setOptions($('#ws-account-file'),res.accounting);if(res.accounting.some(f=>f.path===v))$('#ws-account-file').value=v;
    const account=res.accounting.find(f=>f.path===$('#ws-account-file').value);
    const fileMark=account&&[account.path,account.modified_ns,account.size].join('|');
    if(!account||fileMark!==W.accountFileMark||v!==$('#ws-account-file').value){
      W.accountFileMark=fileMark;$('#ws-account-stamp').innerHTML="<option value=\"\">Latest cycle</option>";resetRanking();}
    const prior=state.requestedMod||picker.value, packs=res.mod_packages||[];
    picker.innerHTML='<option value="">'+(packs.length?"Select a generated package":"No generated packages yet; generate one first")+'</option>'+
      packs.map(p=>`<option value="${esc(p)}">${esc(p)}</option>`).join('');
    picker.value=packs.includes(prior)?prior:'';
    if(state.requestedMod&&!picker.value)status("Generated package not found. Generate it again or choose a package manually.",true);
    state.requestedMod='';
    $('#ws-tasks').innerHTML=table(["Start time","Tasks","Results","New save / error"],res.history.slice().reverse().map(t=>[new Date(t.started*1000).toLocaleString(),t.operation||t.action,t.ok?"Completed":"Incomplete",t.output||t.error||"Read-only tasks"]));
  }catch(e){status(e.message,true);}}
  $('#ws-tasks-refresh').onclick=files;
  $('#ws-mod-refresh').onclick=files;
  $('#ws-account-refresh').onclick=files;
  $('#ws-mod-install').onclick=guard(async()=>{const packageName=$('#ws-mod-package').value;if(!packageName)throw new Error("Generate and select a mod package first");if(!confirm(`Install ${packageName} to the game's private mods? This will not enable it automatically.`))return;const r=await send('/api/workspace/install-mod',{package:packageName});$('#ws-diag-state').textContent=`${r.path} · ${r.note}`;});
  async function diag(install){const r=await send('/api/workspace/diagnostic',{install});$('#ws-diag-state').textContent=`${r.path||''} ${r.installed||r.path?"Mod files installed":"Not installed"}; In-game activation status is unknown. Follow the steps above.`;}
  $('#ws-diag-status').onclick=guard(()=>diag(false));$('#ws-diag-install').onclick=guard(()=>{if(confirm("Install the read-only diagnostic preview mod? It will not be enabled automatically or overwrite different existing files."))return diag(true);});
  $('#ws-log-parse').onclick=guard(async()=>{if($('#ws-log').value.length>500000)throw new Error("Log too long; paste the most recent 500 KB or less.");const r=await send('/api/workspace/log',{text:$('#ws-log').value});const labels={UNASSIGNED:"Unassigned shifts",ASSIGNED:"Assigned shifts",TIMED_STOP:"Timing stops",SIGNAL_WAIT:"Waiting at signals"};$('#ws-log-result').innerHTML=`<p>${esc(r.scope)} Total ${r.total} items.</p>`+table(["Status","Trains / signals"],r.records.map(e=>[labels[e.event]||e.event,e.detail]));});
  function orderDiff(before,after){
    const lines=new Map((OPR.lines||[]).map(l=>[l.id,l.name]));
    const original=new Map(orderRows(before).map(row=>[row.entry.order_id,row]));
    const changes=[];
    const describe=e=>[
      e.line_name||lines.get(e.line_id)||e.line_id, e.line_id, clock(e.time_seconds), opruleDayText(e.days_mask),
      e.offset_group_index+1,e.repeat_is_max?'∞':e.repeat_count,e.continue_into_next?'✓':'–',
      e.timing_event,e.enter_selector,e.exit_selector,e.timing_selector,e.timing_loop_bias
    ];
    const fields=["Lines",'Line ID',"Time","Operating days","Offset groups","Repeat","Connection","Shift times",'Enter','Exit','Timing','Loop'];
    for(const {location,entry:e} of orderRows(after)){
      const old=original.get(e.order_id), values=describe(e), prior=old?describe(old.entry):[];
      const name=`${location} · ${values[0]} · #${e.order_id??'+'}`;
      if(old&&old.location!==location)changes.push([name,"Position",old.location,location]);
      values.forEach((v,i)=>{if(!old||prior[i]!==v)changes.push([name,fields[i],prior[i]??'–',v]);});
    }
    const keys=['mode','fixed_interval_seconds','manual_duration_seconds','duration_line_id'];
    const labels=["Distribution","Fixed interval (s)","Manual duration (s)","Source line"];
    after.offset_distributions.forEach((g,i)=>{
      const old=before.offset_distributions[i];
      const affected=orderRows(after).filter(({entry})=>entry.offset_group_index===i).map(describeOrder).join(' / ');
      keys.forEach((key,k)=>{if(g[key]!==old[key])changes.push([`groups ${i+1} · ${affected}`,labels[k],old[key]??'–',g[key]??'–']);});
    });
    return changes.length?table(["Orders","Field","Before","After"],changes):"Unchanged";
  }
  window.renderOrderDiff=()=>{
    if(!OPR.draft||!OPR.original)return;
    $('#oprule-diff-body').innerHTML=orderDiff(OPR.original,OPR.draft);
  };
  window.runNetworkTool=run;
  window.workspaceFailure=message=>status(message,true);
  $('#dl-read').onclick=()=>{
    if(!$('#save-select').value)return toast("Select a save first.",true);
    if(!state.taskActive&&!state.sourceChanged)window.deadlockReset?.();
    run('deadlock');
  };
  window.workspaceResult=async (r,context)=>{
    if(['departures','extendLine','fleetNames','stationOwners','serviceCheck'].includes(r.operation)){
      if(context?.save!==$('#save-select').value||state.sourceChanged)return status("Inputs changed. Calculate again.");
      status("Completed.");
      if(['departures','extendLine'].includes(r.operation))window.networkResult(r,context.payload);
      else window.managementResult(r,context.payload);
      if(r.output_save){acceptance(r);await refreshFileLists();await files();}
      return;
    }
    if(r.operation==='deadlock'){
      if(context?.save!==$('#save-select').value||state.sourceChanged)return status("Inputs changed. Calculate again.");
      status("Completed.");
      return window.deadlockResult(r);
    }
    if((r.operation==='accounting'&&context?.accountingRevision!==W.accountingRevision)||
       (r.operation==='corridor'&&context?.corridorRevision!==W.corridorRevision)||
       (['audit','timeline'].includes(r.operation)&&context?.auditRevision!==W.auditRevision))return status("Inputs changed. Calculate again.");
    W.results[r.operation]=r;status("Completed."+(r.scope||''));
    if(r.operation==='catalog'){
      W.catalog=r;resetWeek();invalidate();const c=r.counts;$('#ws-source').textContent=`${r.save} · ${r.game_version?.save_release||"Unknown version"} · ${c.timetables} independent operating timetables / ${c.templates} line templates / ${c.trains} trains (internal objects ${c.objects}）`;
      const depots=r.lines.filter(l=>l.stop_count===1);$('#ws-depots').innerHTML=depots.map(l=>`<label><input type="checkbox" data-ws-depot="${esc(l.id)}">${esc(l.name)} <small>Single-stop candidate; please confirm</small></label>`).join('')||"No single-stop depot candidates.";
      $('#ws-capacities').innerHTML=depots.map(l=>`<div><label><input type="checkbox" data-confirm-depot="${esc(l.id)}">${esc(l.name)}</label><label>Capacity<input type="number" min="1" max="10000" data-ws-capacity="${esc(l.id)}" placeholder="1–10000"></label></div>`).join('');
      const opts=r.lines.filter(l=>l.stop_count>1).map(l=>`<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('');$('#ws-line-a').innerHTML=opts;$('#ws-line-b').innerHTML=opts;$('#ws-line-b').selectedIndex=Math.min(1,$('#ws-line-b').options.length-1);await restoreProject();if(W.catalog===r)offerPlan();await files();
    }else if(r.operation==='pair'){
      $('#ws-pairs').innerHTML=`<p>${esc(r.note)} · ${r.workers_used} worker processes</p>`+r.pairs.map((p,i)=>`<div class="ws-notice">${esc(p.path.split(/[\\/]/).pop())} · ${p.modified?new Date(p.modified*1000).toLocaleString():''} · ${p.matched?"Timetable and train structures are compatible":esc(p.reason)} ${p.matched?`<button data-icon="check" data-ws-use-export="${i}">Use</button>`:''}</div>`).join('');
      if(!W.catalog&&!state.taskActive&&!$('[data-ws-panel="audit"]').hidden)run('catalog');
      if(!r.pairs.some(p=>p.matched))$('#ws-pairs').insertAdjacentHTML('beforeend',exportHelp);
      $$('[data-ws-use-export]').forEach(b=>b.onclick=()=>{const p=r.pairs[+b.dataset.wsUseExport].path;const el=$('#export-select');if(![...el.options].some(o=>o.value===p))el.add(new Option(p.split(/[\\/]/).pop(),p));el.value=p;el.dispatchEvent(new Event('change'));status("Compatible export selected; it will be verified again before writing.");});
    }else if(r.operation==='batch'){
      if(r.preview&&!previewIsCurrent(context)){
        invalidate();status("Parameters or the save changed during preview. Previous results are invalid; preview again.",true);
        $('#ws-batch-result').textContent="Previous preview invalidated; no save written.";return;
      }
      W.previewContext=context;W.batchPayload=r.preview?context.payload:null;
      W.preview=r.preview&&!r.no_changes?r:null;$('#ws-apply').disabled=!W.preview;
      const excluded=r.skipped?.length?table(["Skipped lists","Reason"],r.skipped.map(g=>[g.name,g.reason])):'';
      const skipped=r.unchanged?.length?"<p>Already matches the preset. Skipped "+r.unchanged.length+" order lists · "+r.unchanged.map(g=>esc(g.name)).join(' / ')+'</p>':'';
      $('#ws-batch-result').innerHTML=`<h4>${r.preview?"Change preview · Not written yet":"New save written and readback verified"}</h4>${r.output_save?`<p>${esc(r.output_save)}</p>`:''}`+excluded+skipped+r.changes.map(c=>`<details ${r.changes.length<5?'open':''}><summary>${esc(c.name)} · ${c.empty_sibling?"Shared settings on empty lists · ":''}${c.fields}</summary>${orderDiff(c.before,c.after)}</details>`).join('');
      if(!r.preview){acceptance(r);await send('/api/workspace/state',{key:`workspace:${r.input_save}`,patch:{last_output:{output_save:r.output_save,output_file_sha256:r.output_file_sha256}}});await refreshFileLists();await files();}
    }else if(r.operation==='timeline'){
      if(context.payload.export===$('#export-select').value&&context.payload.fingerprint===W.auditSource?.fingerprint&&context.payload.export_fingerprint===W.auditSource?.export_fingerprint)renderWeek(r);
    }else if(r.operation==='audit'){
      resetWeek();
      if(context.payload.export!==$('#export-select').value||JSON.stringify(context.payload.depots)!==JSON.stringify(depotValues()))
        return status("File changed; check again",true);
      W.auditSource={export:context.payload.export,depots:context.payload.depots,fingerprint:r.fingerprint,export_fingerprint:r.export_fingerprint};
      const names=new Map(W.catalog?.groups.flatMap(g=>g.trains.map(t=>[t.id,t.name]))||[]);
      $('#ws-train').replaceChildren(...r.coverage.map(t=>new Option(`${names.get(t.train)||''} · ${t.train}`,t.train)));
      $('#ws-week').hidden=!r.coverage.length;
      $('#ws-audit-result').innerHTML=`<p>${esc(r.scope)}</p><h4>${r.coverage.length} Trains · ${r.issue_counts?.error??r.issues.filter(i=>i.status==='error').length} timing errors · ${r.issue_counts?.unknown??r.issues.filter(i=>i.status==='unknown').length} items to confirm</h4><p>No readable plan: ${r.without_plan?.length||0} trains; selected depot not visited: ${r.without_depot?.length||0} trains (other depots may still exist).</p>`+table(["Trains","Issues","Time","Time difference (s)"],r.issues.slice(0,500).map(i=>[i.train,i.problem,clock(i.time),i.seconds]))+`<p>Showing up to 500 issues.</p><details><summary>Coverage by day</summary>${table(["Trains","Days included in the plan","Planned segments"],r.coverage.map(c=>[c.train,c.days.map(d=>["Mon","Tue","Wed","Thu","Fri","Sat","Sun"][d]).join('、'),c.runs]))}</details>`+r.depots.map(d=>`<h4>${esc(W.catalog?.lines.find(l=>l.id===d.line)?.name||d.line)} · Planned peak ${d.planned_peak??"Unknown"} / Capacity ${d.capacity} · ${d.over_capacity==null?"Missing depot records":d.over_capacity?"Over capacity":"No planned capacity overruns found"}</h4><p>Weekly occupancy (Monday → Sunday; first 60 intervals): </p><div class="ws-occupancy">${d.intervals.slice(0,60).map(([s,e,tid])=>`<div><small>${esc(tid)}</small><span><i style="left:${s/6048}%;width:${Math.max(.1,(e-s)/6048)}%" title="${esc(clock(s)+' → '+clock(e))}"></i></span></div>`).join('')}</div>${table(["Time","Planned occupancy"],d.timeline.slice(0,200).map(t=>[clock(t.time),t.occupied]))}`).join('');
    }else if(r.operation==='corridor'){
      $('#ws-corridor-result').innerHTML=`<p>${esc(r.scope)} Total ${r.events.length} departures; first 300 shown below.</p>`+table(["Lines","Entry time","Departure time","Previous departure gap / s"],r.events.slice(0,300).map(e=>[W.catalog?.lines.find(l=>l.id===e.line)?.name||e.line,clock(e.entry_time),clock(e.origin_departure),e.gap]));$('#ws-download-corridor').disabled=false;
    }else if(r.operation==='accounting'){
      $('#ws-account-stamp').innerHTML="<option value=\"\">Latest cycle</option>"+r.timestamps.map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('');$('#ws-account-stamp').value=r.timestamp;
      $('#ws-accounting-result').innerHTML=`<p>${esc(r.scope)} Files ${esc(r.source.split(/[\\/]/).pop())} · Statistics date ${esc(r.timestamp)}; Total ${r.rankings.length} items.</p>`+table(["Rank","Objects",$('#ws-metric').selectedOptions[0].textContent+' / '+(r.metric==='full_departure_ratio'?'%':r.metric.startsWith('pax_')?"passenger trips":r.metric==='train_departed_full'?"times":"game time units")],r.rankings.map((x,i)=>[i+1,x.name,x.value==null?"Unknown":r.metric==='full_departure_ratio'?`${(x.value*100).toFixed(2)}%`:Number(x.value.toFixed(2))]));
    }
  };
  async function acceptance(r){
    const revision=state.saveRevision;
    const key=`acceptance:${r.output_file_sha256}`,saved=(await send('/api/workspace/state',{key})).value;
    if(revision!==state.saveRevision)return;
    $('#ws-acceptance').innerHTML=`<h4>Verify current output</h4><p>${esc(r.output_save)}</p><p>✓ Compression round-trip verified · Original save retained</p><label><input id="ws-accept-load" type="checkbox" ${saved.loaded?'checked':''}>I loaded this output save in the game</label><label><input id="ws-accept-run" type="checkbox" ${saved.running?'checked':''}>I checked depot departures, headways and returns</label><p>These are your confirmations, not automatic verification.</p><button id="ws-accept-export" data-icon="exports">Use this output and verify a fresh export</button>`;
    ['#ws-accept-load','#ws-accept-run'].forEach(id=>$(id).onchange=()=>send('/api/workspace/state',{key,patch:{loaded:$('#ws-accept-load').checked,running:$('#ws-accept-run').checked}}).catch(e=>status(e.message,true)));
    $('#ws-accept-export').onclick=()=>{const s=$('#save-select');if(![...s.options].some(o=>o.value===r.output_save))s.add(new Option(r.output_save,r.output_save));s.value=r.output_save;s.dispatchEvent(new Event('change'));run('pair');switchView('workspace','audit');};
  }
  // Draft journal is independent from browser origin; reloads on the same save fingerprint only.
  const draftBar=document.createElement('div');draftBar.className='ws-tools';draftBar.innerHTML="<button id=\"ws-undo\" data-icon=\"undo\">Undo</button><button id=\"ws-redo\" data-icon=\"redo\">Redo</button><span id=\"ws-draft-state\">Drafts stay on this computer; no save writes</span>";$('#oprule-editor')?.prepend(draftBar);
  let journal=Promise.resolve();
  function draftSelection(g){return g?.selection_key||g?.schedule_id;}
  function draftKey(){return OPR.fingerprint&&OPR.selected&&draftSelection(OPR.draft)===OPR.selected?`draft:${OPR.fingerprint}:${OPR.selected}`:null;}
  function persistDraft(){
    const key=draftKey();
    if(!key)return;
    const revision=OPR.revision;
    const patch={draft:clone(OPR.draft),undo:clone(W.undo.slice(-20)),redo:clone(W.redo.slice(-20))};
    // A 128-order draft fits on its own. Trim oldest undo history before
    // sending, allowing for the backend's escaped Unicode JSON size check.
    const size=item=>JSON.stringify(item).replace(/[^\x00-\x7f]/g,'xxxxxx').length;
    let bytes=size(patch);
    while((patch.undo.length||patch.redo.length)&&bytes>720000){
      const oldest=(patch.undo.length>=patch.redo.length?patch.undo:patch.redo).shift();
      bytes-=size(oldest);
    }
    const report=message=>{
      if(key===draftKey()&&revision===OPR.revision)$('#ws-draft-state').textContent=message;
    };
    journal=journal.catch(()=>{}).then(()=>send('/api/workspace/state',{key,patch}))
      .then(()=>report("Draft saved locally (not written to the game)"))
      .catch(e=>report("Could not save draft: "+e.message));
  }
  window.workspaceDraftChanged=()=>{if(W.restoring||!OPR.draft)return;const next=clone(OPR.draft);if(W.draft&&JSON.stringify(next)!==JSON.stringify(W.draft)){W.undo.push(clone(W.draft));W.undo=W.undo.slice(-20);W.redo=[];}W.draft=next;persistDraft();};
  window.workspaceDraftLoad=async()=>{
    const key=draftKey(), revision=OPR.revision;
    W.undo=[];W.redo=[];W.draft=clone(OPR.draft);
    $('#ws-draft-state').textContent="Drafts stay on this computer; no save writes";
    if(!key)return;
    try{
      await journal;
      const {value}=await send('/api/workspace/state',{key});
      if(key!==draftKey()||revision!==OPR.revision||OPR.dirty)return;
      if(draftSelection(value.draft)!==OPR.selected)return;
      OPR.draft=value.draft;W.draft=clone(value.draft);
      W.undo=(value.undo||[]).filter(d=>draftSelection(d)===OPR.selected);
      W.redo=(value.redo||[]).filter(d=>draftSelection(d)===OPR.selected);
      W.restoring=true;
      try{opruleSetDirty(JSON.stringify(OPR.draft)!==JSON.stringify(OPR.original));opruleRenderAll();}
      finally{W.restoring=false;}
      $('#ws-draft-state').textContent="Draft restored for this save and timetable";
    }catch(e){status("Could not restore draft: "+e.message,true);}
  };
  function undo(redo){const source=redo?W.redo:W.undo,target=redo?W.undo:W.redo;if(!source.length)return;target.push(clone(OPR.draft));OPR.draft=source.pop();W.draft=clone(OPR.draft);W.restoring=true;try{opruleSetDirty(JSON.stringify(OPR.draft)!==JSON.stringify(OPR.original));opruleRenderAll();}finally{W.restoring=false;}persistDraft();}
  $('#ws-undo').onclick=()=>undo(false);$('#ws-redo').onclick=()=>undo(true);
  $('#save-select').addEventListener('change',()=>{
    for(const el of $$('#ws-search,#ws-templates,[data-ws-panel="batch"] input,[data-ws-panel="corridor"] input')){
      if(el.type==='checkbox')el.checked=el.defaultChecked;
      else el.value=el.defaultValue;
    }
    $('#ws-days').value='';$('#ws-weekdays').hidden=true;
    $('#ws-account-stamp').innerHTML="<option value=\"\">Latest cycle</option>";
    clearTimeout(projectTimer);invalidate();W.catalog=null;W.selected.clear();W.results={};W.windows=[];renderWindows();resetRanking();$('#ws-segment').replaceChildren();W.undo=[];W.redo=[];W.draft=null;
    $('#ws-download-corridor').disabled=true;
    for(const id of ['#ws-source','#ws-batch-result','#ws-pairs','#ws-depots','#ws-capacities','#ws-line-a','#ws-line-b','#ws-corridor-result','#ws-acceptance','#ws-audit-result'])$(id).textContent='';
    $('#ws-depot-count').textContent='';$('#ws-depot-filter').value='';$('#ws-depot-list').open=false;
    renderCatalog();status("Save changed; reload the line workspace.");});
  window.restoreWorkspaceSelection=async()=>{try{const {value}=await send('/api/workspace/state',{key:'last-selection'});if(W.selectionTouched)return;for(const [id,key] of [['save-select','save'],['export-select','export']]){const el=document.getElementById(id);if(value[key]&&[...el.options].some(o=>o.value===value[key]))el.value=value[key];}refreshOutputNames();}catch(e){status(`Could not restore selection: ${e.message}`,true);}};
  ['#save-select','#export-select'].forEach(id=>$(id).addEventListener('change',()=>{W.selectionTouched=true;send('/api/workspace/state',{key:'last-selection',patch:{save:$('#save-select').value,export:$('#export-select').value}}).catch(e=>status(e.message,true));}));
  // Persistent map pins survive random server ports; legacy browser data is imported once.
  const oldLoad=loadJson,oldSave=saveJson;const persisted={};
  loadJson=function(key,fallback){return Object.hasOwn(persisted,key)?persisted[key]:oldLoad(key,fallback);};
  saveJson=function(key,val){persisted[key]=val;oldSave(key,val);send('/api/workspace/state',{key:'map-preferences',patch:{[key]:val}}).catch(e=>toast(`Could not save map planning data: ${e.message}`,true));};
  window.workspaceMapReady=send('/api/workspace/state',{key:'map-preferences'}).then(({value})=>{Object.assign(persisted,value);for(const key of ['nimby_realnet_pins','nimby_realnet_view'])if(!(key in persisted)){const prior=oldLoad(key,null);if(prior!=null)saveJson(key,prior);}}).catch(e=>status(e.message,true));
})();
