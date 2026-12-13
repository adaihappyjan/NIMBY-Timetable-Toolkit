/* Independent drafts survive switching tools, never switching saves. */
(() => {
  'use strict';
  const esc = escapeHtml, run = window.runNetworkTool;
  const panel = id => $('[data-ws-panel="'+id+'"]');
  const file = () => $('#save-select').value.split(/[\\/]/).pop();
  const options = (items, selected) => items.map(([k,v]) =>
    `<option value="${esc(k)}" ${k===selected?'selected':''}>${esc(v)}</option>`).join('');
  function table(head, rows, markup=false) {
    return `<div class="ws-scroll"><table><thead><tr>${head.map(h=>'<th>'+esc(h)+'</th>').join('')}</tr></thead>
      <tbody>${rows.map(row=>'<tr>'+row.map(v=>'<td>'+(markup?v:esc(v))+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
  }
  function duplicates(groups) {
    const names=Object.entries(groups.name), codes=Object.entries(groups.code);
    return `<details><summary>Repeated names ${names.length} · Repeated codes ${codes.length}</summary>`+
      table(["Field","Duplicate value","Trains ID"],[...names.map(([n,k])=>["Full name",n,k.join(' / ')]),
        ...codes.map(([n,k])=>["Short code",n,k.join(' / ')])])+'</details>';
  }
  const editors = {};
  function editor(op, fleet) {
    const el=panel(op), get=id=>el.querySelector('[data-m="'+id+'"]');
    let rev=0, data=null, root='', page=0, edits=new Map(), chosen=new Set();
    el.innerHTML=`<p>${fleet?"Matched by train ID. Model shows the resource ID or the first unit ID if a model is unavailable. Lines come from schedule assignments.":
      "Suggestions use assigned stops and depot links. Only tags in the selected tree are replaced."}</p>
      <button data-m="load" data-icon="read">Read selected save</button> <span data-m="info"></span>
      <div data-m="form" hidden>
        <div class="ws-fields">
          ${fleet?'':"<label>Primary tag tree<select data-m=\"root\"></select></label>"}
          <label>Search<input data-m="search" type="search" placeholder="Name, system, line or ID"></label>
          <label>Show<select data-m="filter"><option value="all">All</option><option value="changed">Changed</option>
          ${fleet?"<option value=\"dupe\">Existing duplicates</option>":
            "<option value=\"pending\">Unassigned</option><option value=\"manual\">Multiple or no candidates</option><option value=\"yard\">Depot</option>"}
          </select></label>
        </div>
        <div class="ws-tools"><button data-m="all">Select all filtered rows</button><button data-m="clear">Deselect all</button>
        <strong data-m="count"></strong></div>
        <div class="mg-batch">
        ${fleet?`<p>Number in list order. {n} is the sequence number, {name} and {code} keep the original values. Leave blank to preserve a field.</p>
        <div class="ws-fields"><label>Full name template<input data-m="name" placeholder="SkyTrain {n}"></label>
        <label>Code template<input data-m="code" placeholder="EX {n}"></label>
        <label>Starting number<input type="number" min="0" data-m="first" value="1"></label>
        <label>Minimum digits<input type="number" min="1" max="10" data-m="digits" value="3"></label></div>`:
          "<label>Assign owner<select data-m=\"target\"></select></label>"}
        <div class="ws-tools"><button data-m="set">Apply to selection</button>
        ${fleet?'':"<button data-m=\"auto\">Suggest only for unassigned stations with one candidate</button>"}
        <button data-m="undo">Reset selection</button></div></div>
        <div data-m="list"></div>
        <div class="ws-tools"><button data-m="prev">Previous page</button><span data-m="page"></span><button data-m="next">Next page</button>
          <button data-icon="preview" class="primary-button" data-m="preview">Preview all changes</button></div>
        <div data-m="previewBox" aria-live="polite"></div>
      </div>`;
    const invalidate=()=>{rev++; get('previewBox').replaceChildren();};
    const reset=()=>{
      invalidate();data=null;root='';page=0;edits.clear();chosen.clear();
      get('info').replaceChildren();get('form').hidden=true;get('list').replaceChildren();
      get('filter').value='all';get('search').value='';
    };
    const tag=k=>data.tags[k]?.path.join(' / ')||k;
    const within=ids=>ids.filter(k=>data.tags[k]?.root===root);
    const owners=r=>within(r.tags), suggestions=r=>within(r.candidates);
    const unique=r=>suggestions(r).length===1&&r.by_line.every(ids=>within(ids).length===1);
    const targets=()=>Object.entries(data.tags).filter(([,t])=>t.root===root&&t.leaf)
      .map(([k])=>[k,tag(k)]).sort((a,b)=>a[1].localeCompare(b[1]));
    function filtered(){
      const q=get('search').value.trim().toLowerCase(), filter=get('filter').value;
      return data.rows.filter(r=>{
        if(filter==='changed'&&!edits.has(r.id))return false;
        if(filter==='dupe'&&!data.dupes.has(r.id))return false;
        if(filter==='yard'&&!r.depot)return false;
        if(filter==='pending'&&(owners(r).length||edits.has(r.id)))return false;
        if(filter==='manual'&&unique(r))return false;
        return !q||[r.id,r.name,r.code,r.model,...r.lines,...(fleet?r.systems:[...r.candidates,...r.tags].map(tag))]
          .join(' ').toLowerCase().includes(q);
      });
    }
    function count(){
      get('count').textContent=`Selected ${chosen.size} · Changed ${edits.size}`;
      get('preview').disabled=!edits.size;
      get('set').disabled=get('undo').disabled=!chosen.size;
    }
    function render(){
      const rows=filtered(),pages=Math.max(1,Math.ceil(rows.length/30));
      page=Math.max(0,Math.min(page,pages-1));
      const labels=fleet?["Train / model","System / lines","New name","New code"]:["Stations","Service lines","Current owner","Suggested owner","New owner"];
      const choices=fleet?[]:targets();
      get('list').innerHTML=table(labels,rows.slice(page*30,page*30+30).map(r=>{
        const k=r.id, change=edits.get(k);
        const title=`<label class="mg-item"><input data-choose="${k}" type="checkbox" ${chosen.has(k)?'checked':''}>
          <b>${esc(r.name)}${change?' *':''}</b></label><small>${esc(k)}</small>`;
        if(fleet)return [title+`<small>${esc(r.code)} · ${r.cars} cars · ${esc(r.model)}</small>`,
          esc(r.systems.join(' · '))+'<small>'+esc(r.lines.join(' / '))+'</small>',
          ...['name','code'].map(field=>`<input data-id="${k}" data-field="${field}" aria-label="${field} ${k}" value="${esc((change||r)[field])}">`)];
        return [title+(r.depot?"<small>Depot</small>":''),esc(r.lines.join(' / ')||'—'),
          esc(owners(r).map(tag).join(' · ')||'—'),esc(suggestions(r).map(tag).join(' · ')||'—'),
          `<select data-id="${k}" aria-label="${k}">${options([['',"Keep original value"],...choices],change)}</select>`];
      }),true);
      get('page').textContent=`${page+1} / ${pages} · ${rows.length} items`;
      get('prev').disabled=!page;get('next').disabled=page>=pages-1;count();
    }
    function set(r,value){
      if(fleet ? value.name===r.name&&value.code===r.code :
          !value||owners(r).length===1&&owners(r)[0]===value) edits.delete(r.id);
      else edits.set(r.id,value);
    }
    function changeRoot(){
      root=get('root').value;
      get('target').innerHTML=options([['',"Select"],...targets()]);
      chosen.clear();edits.clear();invalidate();page=0;render();
    }
    get('load').onclick=()=>{
      if(!file())return toast("Select a save first.",true);
      if(edits.size&&!confirm("Reloading clears your edits. Continue?"))return;
      reset();run(op,{revision:rev});
    };
    if(!fleet){
      get('root').onchange=()=>{
        if(edits.size&&!confirm("Changing trees will clear changes. Continue?")){get('root').value=root;return;}
        changeRoot();
      };
      get('auto').onclick=()=>{
        invalidate();
        for(const r of filtered()){
          const ids=suggestions(r);
          if(!owners(r).length&&unique(r)&&!edits.has(r.id))set(r,ids[0]);
        }
        render();
      };
    }
    get('list').oninput=e=>{
      const t=e.target,k=t.dataset.id;
      if(t.dataset.choose){
        if(t.checked)chosen.add(t.dataset.choose);else chosen.delete(t.dataset.choose);
        count();return;
      }
      if(!k)return;
      invalidate();
      const r=data.index.get(k);
      if(fleet){
        const prior=edits.get(k)||r;
        set(r,{name:prior.name,code:prior.code,[t.dataset.field]:t.value});
      }else set(r,t.value);
      t.closest('tr').classList.toggle('mg-dirty',edits.has(k));count();
    };
    get('search').oninput=get('filter').onchange=()=>{page=0;render();};
    get('all').onclick=()=>{filtered().forEach(r=>chosen.add(r.id));render();};
    get('clear').onclick=()=>{chosen.clear();render();};
    get('prev').onclick=()=>{page--;render();};
    get('next').onclick=()=>{page++;render();};
    get('undo').onclick=()=>{invalidate();chosen.forEach(k=>edits.delete(k));render();};
    get('set').onclick=()=>{
      if(!fleet&&!get('target').value)return toast("Select an owner.",true);
      if(fleet&&['first','digits'].some(k=>!get(k).value||!get(k).checkValidity()||!Number.isSafeInteger(+get(k).value+chosen.size)))return toast("Check numbering.",true);
      invalidate();
      let i=0;
      for(const r of data.rows){
        if(!chosen.has(r.id))continue;
        if(!fleet){set(r,get('target').value);continue;}
        const n=String(+get('first').value+i++).padStart(+get('digits').value,'0');
        const make=k=>get(k).value.replace(/\{(n|name|code)\}/g,(_,v)=>v==='n'?n:r[v])||r[k];
        set(r,{name:make('name'),code:make('code')});
      }
      render();
    };
    get('preview').onclick=()=>{
      invalidate();run(op,{root,edits:Object.fromEntries(edits),source_fingerprint:data.source_fingerprint,revision:rev});
    };
    function result(r,p){
      if(p.revision!==rev)return;
      if(r.output_save){
        reset();get('info').textContent="Copy saved and verified · "+r.output_save;return;
      }
      if(r.rows){
        data=r;
        data.index=new Map(r.rows.map(x=>[x.id,x]));
        get('info').textContent=file()+' · '+r.rows.length;
        if(fleet){
          data.dupes=new Set([...Object.values(r.duplicates.name),...Object.values(r.duplicates.code)].flat());
          get('info').insertAdjacentHTML('beforeend',duplicates(r.duplicates));render();
        }else{
          const roots=Object.keys(r.tags).filter(k=>r.tags[k].root===k);
          if(!roots.length){get('info').textContent="Create a tag tree first.";return;}
          get('root').innerHTML=options(roots.map(k=>[k,tag(k)]));changeRoot();
        }
        get('form').hidden=false;return;
      }
      const box=get('previewBox');
      box.innerHTML=`<h3>Preview changes · ${r.changes.length}</h3>`+(fleet?duplicates(r.duplicates):'')+
        (r.blocked?"<p class=\"mg-alert\">New duplicate names or codes. Adjust and preview again.</p>":'')+
        (fleet?table(['ID',"System / lines","Model ID","Old name","Old code","New name","New code"],r.changes.map(x=>{
          const row=data.index.get(x.id);
          return [x.id,[row.systems.join(' · '),row.lines.join(' / ')].filter(Boolean).join(' — ')||'—',
            row.model,...x.before,...x.after];
        })):
          table(['ID',"Stations","Old owner","New owner"],r.changes.map(x=>[x.id,x.name,within(x.before).map(tag).join(' / ')||'—',within(x.after).map(tag).join(' / ')])))+
        (r.blocked?'':"<button class=\"primary-button\" data-icon=\"save\">Save and verify a copy</button>");
      window.ToolkitIcons?.mount(box);
      if(!r.blocked)box.querySelector('button').onclick=()=>{
        if(rev!==p.revision||!confirm(`Save a copy with ${r.changes.length} items. Continue?`))return;
        run(op,{...p,apply:true,preview_hash:r.preview_hash,output:outputPath(fleet?'Fleet':'StationTags')});
      };
      box.scrollIntoView({block:'nearest'});
    }
    editors[op]={result,reset};
  }
  editor('fleetNames',true);
  editor('stationOwners',false);
  const service=panel('serviceCheck');
  service.innerHTML=`<div class="ws-fields">
    <label>Check<select id="mg-mode"><option value="yards">Depot paths</option>
    <option value="wait">Terminal waits</option><option value="compare">Compare two saves</option></select></label>
    <label>Original file on Overview<strong id="mg-file"></strong></label>
  </div>
  <div id="mg-yards"><p>Check passenger legs on mirrored routes and both directions between assigned terminals and depot bays.</p>
    <button data-icon="read" id="mg-load">List depots</button>
    <div id="mg-yard-form" hidden><div class="ws-fields"><label>Depot line<select id="mg-yard"></select></label></div>
    <button id="mg-paths" data-icon="preview">Check depot paths</button></div>
  </div>
  <div id="mg-wait" hidden><p>Checks assigned single runs with exact departure and a verified passenger terminal. Times exclude shift offsets and actual delays.</p>
    <div class="ws-fields"><label>Wait threshold (min)<input type="number" min="1" max="1440" value="60" id="mg-threshold"></label>
    <label>Depot travel time (min)<input type="number" min="1" max="240" value="15" id="mg-allowance"></label></div>
    <button id="mg-wait-run" data-icon="preview">Preview depot adjustments</button>
  </div>
  <div id="mg-compare" hidden><p>Select an in-game resave of this project. Compares full IDs and ordered stops.</p>
    <div class="ws-fields"><label>In-game resave<select id="mg-second"></select></label></div>
    <button id="mg-diff" data-icon="preview">Compare stop times</button>
  </div>
  <div id="mg-report" aria-live="polite"></div>`;
  const out=$('#mg-report');
  let revision=0, yardMark='';
  function clearReport(){revision++;out.replaceChildren();}
  function otherSaves(){
    const save=$('#save-select'), second=$('#mg-second'), prior=second.value;
    second.innerHTML=options([['',"Select"],...[...save.options].filter(o=>o.value&&o.value!==save.value)
      .map(o=>[o.value,o.value.split(/[\\/]/).pop()])],prior);
    $('#mg-file').textContent=file()||'—';
    if(prior&&prior!==second.value)clearReport();
  }
  window.serviceOpen=otherSaves;
  $('#mg-mode').onchange=()=>{
    clearReport();otherSaves();
    for(const k of ['wait','compare','yards'])$('#mg-'+k).hidden=$('#mg-mode').value!==k;
  };
  service.oninput=clearReport;
  function check(mode,params={}){
    if(!file())return toast("Select a save first.",true);
    clearReport();run('serviceCheck',{mode,revision,...params});
  }
  $('#mg-load').onclick=()=>check('yards');
  $('#mg-paths').onclick=()=>check('paths',{source_fingerprint:yardMark,yard:$('#mg-yard').value});
  $('#mg-wait-run').onclick=()=>check('wait',{threshold:+$('#mg-threshold').value,allowance:+$('#mg-allowance').value});
  $('#mg-diff').onclick=()=>$('#mg-second').value?check('compare',{second_save:$('#mg-second').value}):toast("Choose a different resave.",true);
  const pad=n=>String(n).padStart(2,'0');
  const clock=n=>n==null?'—':(n<0?'−':'')+[Math.floor(Math.abs(n)/3600),Math.floor(Math.abs(n)/60)%60,Math.floor(Math.abs(n)%60)].map(pad).join(':')+(n%1?'.5':'');
  const days=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
  const week=n=>n==null?'—':days[Math.floor(n/86400)]+' '+clock(n%86400);
  const delta=n=>(n>0?'+':'')+n;
  function waitResult(r) {
    out.innerHTML=`<h3>Potential long waits ${r.warnings.length} / ${r.checked}</h3>
      <p>Additionally ${r.deadlines} orders use arrival deadlines, ${r.skipped} unverified. Each weekly occurrence is listed separately.</p>
      <p>Estimated terminal arrival plus ${r.allowance/60} minutes. Use one run with an arrival deadline. Verify the actual journey to the depot before editing orders. Preview only.</p>`+
      (r.warnings.length?"<p>The estimate assumes immediate departure and the depot travel time above. Routing and delays can extend platform occupancy. A dash means the proposed deadline would be no earlier.</p>"+
        table(["Schedule / order","Line / terminal","Estimated arrival","Old depot departure","Estimated wait change","Suggested arrival deadline","Depot"],
        r.warnings.map(w=>[w.schedule+' · '+w.group+' #'+w.order,w.line+' · '+w.station,week(w.arrival),week(w.current),
          clock(w.gap)+' → '+(w.suggested==null?'—':clock(0)),week(w.suggested),w.depot])):'');
  }
  function comparison(r) {
    const lines=[...r.lines].map(l=>({...l,different:l.changed||l.minimum_changed}))
      .sort((a,b)=>Number(!a.different)-Number(!b.different)||Math.abs(b.cycle[1]-b.cycle[0])-Math.abs(a.cycle[1]-a.cycle[0]));
    out.innerHTML=`<h3>Timing changes ${lines.filter(l=>l.different).length} / ${lines.length}</h3>
      <p>${esc(r.source_name)} → ${esc(r.second_name)}</p>
      <div class="ws-fields"><label>Lines<select id="mg-line">${options(lines.map(l=>[l.id,(l.different?'Δ ':'')+l.name+' · '+l.id]))}</select></label></div>
      <div id="mg-times"></div>`;
    const reason={missing:"Different object",sequence:"Different stop order",timing:"Incomplete cycle"};
    if(r.skipped.length)out.insertAdjacentHTML('beforeend',`<details><summary>Skip ${r.skipped.length} lines</summary>`+
      table(['ID',"Lines","Reason"],r.skipped.map(([k,name,why])=>[k,name,reason[why]]))+'</details>');
    const select=$('#mg-line');
    select.oninput=e=>e.stopPropagation();
    select.onchange=()=>{
      const l=lines.find(x=>x.id===select.value);
      const format=pair=>clock(pair[0])+' → '+clock(pair[1])+' ('+delta(pair[1]-pair[0])+' s)';
      $('#mg-times').innerHTML=`<p>Full cycle <strong>${format(l.cycle)}</strong> · Minimum cycle ${format(l.minimum)}<br>
        Cycle margin ${format(l.margin)} · ${l.changed} changes</p>
        <p>Original save → Game save. The first run closes the cycle. Turnarounds on mirrored routes are marked ↩, Dwell includes turnaround time.</p>`+
        table(["stop records","Stations","Arrival station","Departure","Dwell (s)","Dwell change","Incoming run (s)","Run change","Dwell margin (s)"],l.stops.map(s=>{
          const a=s.before,b=s.after;
          return [s.index,(s.terminal?'↩ ':'')+s.name,clock(a[0])+' → '+clock(b[0]),clock(a[1])+' → '+clock(b[1]),
            a[2]+' → '+b[2],delta(b[2]-a[2]),a[3]+' → '+b[3],delta(b[3]-a[3]),
            (a[4]??'—')+' → '+(b[4]??'—')];
        }));
    };
    select.onchange();
  }
  function pathResult(r){
    const total=r.positions*r.endpoints.length, connected=r.endpoints.reduce((n,e)=>n+e.reached,0);
    const refs=ids=>ids.map(i=>'#'+(i+1)).join(' ');
    const signal=id=>'#'+Number((BigInt(id)>>16n)&0xffffffffn)+' · '+id;
    const hazards=rows=>table(["Signals","Type","Tracks ID","Inbound paths","Outbound paths"],rows.map(c=>[
      c.signals.map(signal).join(' / ')||'—',c.opposing?"Opposing moves":"Crossing overlap",c.opposing?c.track:c.track+' / '+c.other,refs(c.inbound),refs(c.outbound)]));
    const major=r.conflicts.filter(c=>c.signals.length), other=r.conflicts.filter(c=>!c.signals.length);
    out.innerHTML=`<h3>${esc(r.yard)} · ${r.positions} bays · Fleet ${r.fleet}</h3>
      <h4>Path reachability</h4>
      <p>Passenger legs ${r.legs-r.missing.length} / ${r.legs} · Bay connections ${connected} / ${total}</p>
      ${r.limited?"<p class=\"mg-alert\">Some searches reached the limit. Verify missing paths.</p>":''}
      ${r.skipped.length?"<p>Unchecked · "+r.skipped.map(esc).join(' / ')+'</p>':''}
      ${r.missing.length?table(["Unconfirmed line","Origin","Destination"],r.missing.map(x=>[x.line,x.start,x.end])):''}
      <h4>Potential conflicts · stop signals inside overlaps ${r.posts}</h4>
      <p>Checks built track, turnouts and known one-way constraints. Looks for opposite moves and crossing conflicts within ${r.radius} m of the depot. Reservations and simultaneous arrivals are not simulated. Test in game.</p>
      ${major.length?"<p class=\"mg-alert\">Check whether trains waiting here could block opposing moves. Consider separate entrances and exits or moving waiting points outside the conflict area.</p>"+hazards(major):''}
      <details open><summary>Paths · terminals and tracks</summary>
      ${table(["Path","Lines","Passenger terminal","Terminal track","Direction","Reachable bays","Unconfirmed bays"],r.endpoints.map((e,i)=>[
        '#'+(i+1),e.line,e.terminal,e.front,e.outbound?"Outbound":"Inbound",e.reached,e.missing.join(', ')||'—']))}</details>
      ${other.length?`<details><summary>Other shared or crossing sections · ${other.length}</summary>${hazards(other)}</details>`:''}
      <button id="mg-dl" data-icon="deadlock">Inspect waiting trains in this save</button>`;
    $('#mg-dl').onclick=()=>window.openWorkspaceTool('deadlock');
    window.ToolkitIcons?.mount(out);
  }
  window.managementResult=(r,p)=>{
    if(editors[r.operation])return editors[r.operation].result(r,p);
    if(revision!==p.revision)return;
    if(r.mode==='yards'){
      yardMark=r.source_fingerprint;
      $('#mg-yard-form').hidden=!r.yards.length;
      $('#mg-yard').innerHTML=options(r.yards);
      if(!r.yards.length)out.textContent="No depot lines found.";
    }
    if(r.mode==='paths')pathResult(r);
    if(r.mode==='wait')waitResult(r);
    if(r.mode==='compare')comparison(r);
  };
  window.resetManagement=()=>{
    Object.values(editors).forEach(e=>e.reset());
    clearReport();otherSaves();yardMark='';$('#mg-yard-form').hidden=true;
  };
  $('#save-select').addEventListener('change',window.resetManagement);
})();
